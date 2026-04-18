import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import 'dotenv/config';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;

// ---------- Config (disk-persisted) ----------
const CONFIG_PATH = path.join(__dirname, 'config.json');
const KEYS_STATE_PATH = path.join(__dirname, 'keys-state.json');
const TEAM_COLORS_PATH = path.join(__dirname, 'team-colors.json');

const DEFAULT_CONFIG = {
  intervals: {
    preMatchFar: 300,
    preMatchNear: 60,
    earlyHalf: 60,
    midHalf: 45,
    lateFirstHalf: 30,
    lateSecondHalf: 30,
    halftime: 300,
    extraTime: 45
  },
  minimalAnimation: false,
  manualMode: false
};

function loadJSON(p, fallback) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; }
}
function saveJSON(p, data) {
  fs.writeFileSync(p, JSON.stringify(data, null, 2));
}

let config = { ...DEFAULT_CONFIG, ...loadJSON(CONFIG_PATH, {}) };
config.intervals = { ...DEFAULT_CONFIG.intervals, ...(config.intervals || {}) };
saveJSON(CONFIG_PATH, config);

const TEAM_COLORS = loadJSON(TEAM_COLORS_PATH, { _default: { primary: '#2563eb', secondary: '#1e293b' } });

// ---------- API Keys ----------
const rawKeys = (process.env.API_FOOTBALL_KEYS || '').split(',').map(s => s.trim()).filter(Boolean);
const todayISO = () => new Date().toISOString().slice(0, 10);

let keysState = loadJSON(KEYS_STATE_PATH, { date: todayISO(), keys: {} });
if (keysState.date !== todayISO()) keysState = { date: todayISO(), keys: {} };

// ensure every configured key has a state entry
rawKeys.forEach((k, i) => {
  if (!keysState.keys[k]) keysState.keys[k] = { index: i, used: 0, limit: 100, remaining: null, disabled: false };
  else keysState.keys[k].index = i;
});
saveJSON(KEYS_STATE_PATH, keysState);

function dailyResetIfNeeded() {
  if (keysState.date !== todayISO()) {
    keysState.date = todayISO();
    for (const k of Object.keys(keysState.keys)) {
      keysState.keys[k].used = 0;
      keysState.keys[k].remaining = null;
      keysState.keys[k].disabled = false;
    }
    saveJSON(KEYS_STATE_PATH, keysState);
  }
}

function pickActiveKey() {
  dailyResetIfNeeded();
  for (const k of rawKeys) {
    const s = keysState.keys[k];
    if (!s.disabled && (s.remaining === null || s.remaining > 2) && s.used < s.limit) return k;
  }
  return null;
}

// ---------- Match state ----------
let state = {
  fixtureId: null,
  running: false,
  home: { name: '—', score: 0, colors: TEAM_COLORS._default, short: '—', logo: null },
  away: { name: '—', score: 0, colors: TEAM_COLORS._default, short: '—', logo: null },
  minute: 0,
  status: 'NS',
  kickoffTs: null,
  lastUpdate: null,
  lastError: null,
  events: []
};

let pollTimer = null;

function resolveTeam(name, logo) {
  const colors = TEAM_COLORS[name] || TEAM_COLORS._default;
  const short = (colors.short) || (name || '—').slice(0, 3).toUpperCase();
  return { name: name || '—', colors: { primary: colors.primary, secondary: colors.secondary }, short, logo: logo || null };
}

// ---------- SSE ----------
const sseClients = new Set();
function sseBroadcast(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of sseClients) {
    try { res.write(payload); } catch { /* client gone */ }
  }
}

function publicState() {
  return {
    fixtureId: state.fixtureId,
    running: state.running,
    home: { name: state.home.name, short: state.home.short, score: state.home.score, colors: state.home.colors, logo: state.home.logo },
    away: { name: state.away.name, short: state.away.short, score: state.away.score, colors: state.away.colors, logo: state.away.logo },
    minute: state.minute,
    status: state.status,
    kickoffTs: state.kickoffTs,
    lastUpdate: state.lastUpdate,
    lastError: state.lastError,
    minimalAnimation: config.minimalAnimation,
    manualMode: config.manualMode,
    events: state.events
  };
}

// ---------- Polling ----------
function nextIntervalSeconds() {
  const s = state.status;
  const m = state.minute || 0;
  const I = config.intervals;

  if (s === 'FT' || s === 'AET' || s === 'PEN' || s === 'CANC' || s === 'ABD' || s === 'AWD' || s === 'WO') return null;
  if (s === 'NS' || s === 'TBD' || s === 'PST') {
    if (state.kickoffTs) {
      const mins = (state.kickoffTs * 1000 - Date.now()) / 60000;
      return mins > 5 ? I.preMatchFar : I.preMatchNear;
    }
    return I.preMatchFar;
  }
  if (s === 'HT') return I.halftime;
  if (s === 'ET' || s === 'BT' || s === 'P') return I.extraTime;
  // 1H / 2H / LIVE
  if (m <= 30) return I.earlyHalf;
  if ((m >= 30 && m <= 45) || (m >= 75 && m <= 95)) return (m <= 45) ? I.lateFirstHalf : I.lateSecondHalf;
  return I.midHalf;
}

async function pollOnce() {
  if (!state.fixtureId || !state.running) return;
  const key = pickActiveKey();
  if (!key) {
    state.lastError = 'Tüm API keyler kota dolu veya tanımsız. Manuel moda geçin.';
    sseBroadcast('state', publicState());
    return;
  }
  try {
    const url = `https://v3.football.api-sports.io/fixtures?id=${state.fixtureId}`;
    const res = await fetch(url, { headers: { 'x-apisports-key': key } });

    const remaining = parseInt(res.headers.get('x-ratelimit-requests-remaining') ?? '', 10);
    const limit = parseInt(res.headers.get('x-ratelimit-requests-limit') ?? '', 10);
    const ks = keysState.keys[key];
    ks.used = (ks.used || 0) + 1;
    if (!Number.isNaN(limit) && limit > 0) ks.limit = limit;
    if (!Number.isNaN(remaining)) ks.remaining = remaining;
    if (res.status === 429 || (ks.remaining !== null && ks.remaining <= 0)) ks.disabled = true;
    saveJSON(KEYS_STATE_PATH, keysState);

    if (!res.ok) throw new Error(`API ${res.status}`);
    const body = await res.json();
    const fx = body.response?.[0];
    if (!fx) throw new Error('Fixture not found');

    const prevHome = state.home.score;
    const prevAway = state.away.score;

    const homeTeam = resolveTeam(fx.teams?.home?.name, fx.teams?.home?.logo);
    const awayTeam = resolveTeam(fx.teams?.away?.name, fx.teams?.away?.logo);
    state.home = { ...homeTeam, score: fx.goals?.home ?? 0 };
    state.away = { ...awayTeam, score: fx.goals?.away ?? 0 };
    state.minute = fx.fixture?.status?.elapsed ?? 0;
    state.status = fx.fixture?.status?.short ?? 'NS';
    state.kickoffTs = fx.fixture?.timestamp ?? null;
    state.lastUpdate = Date.now();
    state.lastError = null;

    sseBroadcast('state', publicState());

    if (state.home.score > prevHome) sseBroadcast('goal', { team: 'home', score: [state.home.score, state.away.score], colors: state.home.colors, name: state.home.name, short: state.home.short });
    if (state.away.score > prevAway) sseBroadcast('goal', { team: 'away', score: [state.home.score, state.away.score], colors: state.away.colors, name: state.away.name, short: state.away.short });
  } catch (err) {
    state.lastError = err.message;
    sseBroadcast('state', publicState());
  } finally {
    scheduleNextPoll();
  }
}

function scheduleNextPoll() {
  if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
  if (!state.running) return;
  if (config.manualMode) return; // manuel modda recurring polling yok
  const sec = nextIntervalSeconds();
  if (sec === null) { state.running = false; sseBroadcast('state', publicState()); return; }
  pollTimer = setTimeout(pollOnce, sec * 1000);
}

// ---------- Express ----------
const app = express();
app.use(express.json());
app.use('/static', express.static(path.join(__dirname, 'public')));

app.get('/', (_req, res) => res.redirect('/admin'));
app.get('/admin', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));
app.get('/overlay', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'overlay.html')));

app.get('/api/state', (_req, res) => res.json(publicState()));

// Bugünün/belirli tarihin öne çıkan maçları — admin dropdown için
// { leagueNameIncludes, countryEquals? } — country boşsa dünya/kıta
const FEATURED_LEAGUES = [
  { name: 'Süper Lig',          country: 'Turkey' },
  { name: 'Super Lig',          country: 'Turkey' },
  { name: 'Premier League',     country: 'England' },
  { name: 'La Liga',            country: 'Spain' },
  { name: 'LaLiga',             country: 'Spain' },
  { name: 'Serie A',            country: 'Italy' },
  { name: 'Bundesliga',         country: 'Germany' },
  { name: 'Ligue 1',            country: 'France' },
  { name: 'Eredivisie',         country: 'Netherlands' },
  { name: 'Primeira Liga',      country: 'Portugal' },
  { name: 'UEFA Champions League' },
  { name: 'UEFA Europa League' },
  { name: 'UEFA Europa Conference League' },
  { name: 'Euro Championship' },
  { name: 'UEFA Nations League' },
  { name: 'World Cup - Qualification Europe' },
  { name: 'World Cup - Qualification Intercontinental Play-offs' },
  { name: 'World Cup',          country: 'World' },
  { name: 'Friendlies',         country: 'World' }
];
function isFeaturedLeague(fx) {
  const ln = fx.league?.name || '';
  const cn = fx.league?.country || '';
  return FEATURED_LEAGUES.some(L =>
    ln.includes(L.name) && (!L.country || cn === L.country)
  );
}
app.get('/api/fixtures-today', async (req, res) => {
  const date = (req.query.date || new Date().toISOString().slice(0, 10)).toString();
  const key = pickActiveKey();
  if (!key) return res.status(503).json({ error: 'Aktif API key yok' });
  try {
    const r = await fetch(`https://v3.football.api-sports.io/fixtures?date=${date}`, { headers: { 'x-apisports-key': key } });
    const ks = keysState.keys[key];
    ks.used = (ks.used || 0) + 1;
    const remaining = parseInt(r.headers.get('x-ratelimit-requests-remaining') ?? '', 10);
    if (!Number.isNaN(remaining)) ks.remaining = remaining;
    saveJSON(KEYS_STATE_PATH, keysState);

    const b = await r.json();
    const rows = (b.response || [])
      .filter(isFeaturedLeague)
      .filter(f => !/U\d|Women/i.test(f.league?.name || '') && !/Women|\sW$/i.test(f.teams?.home?.name || '') && !/Women|\sW$/i.test(f.teams?.away?.name || ''))
      .sort((a, b) => a.fixture.timestamp - b.fixture.timestamp)
      .map(f => ({
        id: f.fixture.id,
        kickoff: f.fixture.timestamp,
        status: f.fixture.status.short,
        minute: f.fixture.status.elapsed,
        league: f.league.name,
        country: f.league.country,
        home: f.teams.home.name,
        away: f.teams.away.name,
        score: { home: f.goals.home, away: f.goals.away }
      }));
    res.json({ date, count: rows.length, fixtures: rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/keys', (_req, res) => {
  dailyResetIfNeeded();
  const active = pickActiveKey();
  res.json({
    date: keysState.date,
    keys: rawKeys.map((k, i) => ({
      index: i + 1,
      masked: k ? `${k.slice(0, 4)}…${k.slice(-4)}` : '',
      used: keysState.keys[k]?.used ?? 0,
      limit: keysState.keys[k]?.limit ?? 100,
      remaining: keysState.keys[k]?.remaining ?? null,
      disabled: keysState.keys[k]?.disabled ?? false,
      active: k === active
    }))
  });
});

app.get('/api/config', (_req, res) => res.json(config));
app.post('/api/config', (req, res) => {
  const incoming = req.body?.intervals || {};
  for (const k of Object.keys(DEFAULT_CONFIG.intervals)) {
    const v = parseInt(incoming[k], 10);
    if (!Number.isNaN(v) && v >= 5 && v <= 3600) config.intervals[k] = v;
  }
  if (typeof req.body?.minimalAnimation === 'boolean') config.minimalAnimation = req.body.minimalAnimation;
  const prevManual = config.manualMode;
  if (typeof req.body?.manualMode === 'boolean') config.manualMode = req.body.manualMode;
  saveJSON(CONFIG_PATH, config);
  // manuel modu kapattıysak ve fixture çalışıyorsa polling'i tekrar başlat
  if (prevManual && !config.manualMode && state.running) pollOnce();
  // manuel moda geçtiysek zamanlayıcıyı durdur
  if (!prevManual && config.manualMode && pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
  sseBroadcast('state', publicState());
  res.json(config);
});
app.post('/api/config/reset', (_req, res) => {
  config = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
  saveJSON(CONFIG_PATH, config);
  res.json(config);
});

app.post('/api/start', async (req, res) => {
  const fixtureId = String(req.body?.fixtureId || '').trim();
  if (!/^\d+$/.test(fixtureId)) return res.status(400).json({ error: 'fixtureId sayı olmalı' });
  state.fixtureId = fixtureId;
  state.running = true;
  state.lastError = null;
  res.json(publicState());
  pollOnce();
});

app.post('/api/stop', (_req, res) => {
  state.running = false;
  if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
  sseBroadcast('state', publicState());
  res.json(publicState());
});

app.post('/api/manual-goal', (req, res) => {
  const team = req.body?.team;
  const delta = parseInt(req.body?.delta, 10);
  if (team !== 'home' && team !== 'away') return res.status(400).json({ error: 'team home|away' });
  if (delta !== 1 && delta !== -1) return res.status(400).json({ error: 'delta +1 | -1' });

  const target = state[team];
  const newScore = Math.max(0, target.score + delta);
  const wasGoal = delta === 1;
  target.score = newScore;
  state.lastUpdate = Date.now();
  sseBroadcast('state', publicState());
  if (wasGoal) sseBroadcast('goal', { team, score: [state.home.score, state.away.score], colors: target.colors, name: target.name, short: target.short });
  res.json(publicState());
});

// ---- Maç olayları (manuel ticker) ----
const VALID_EVENT_TYPES = ['goal', 'penalty', 'yellow', 'red', 'sub', 'injury', 'other'];
app.post('/api/event', (req, res) => {
  const minute = parseInt(req.body?.minute, 10);
  const type = String(req.body?.type || '').toLowerCase();
  const text = String(req.body?.text || '').trim().slice(0, 120);
  if (Number.isNaN(minute) || minute < 0 || minute > 150) return res.status(400).json({ error: 'Dakika 0–150 arası olmalı' });
  if (!VALID_EVENT_TYPES.includes(type)) return res.status(400).json({ error: 'Geçersiz tür' });
  const ev = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), minute, type, text, ts: Date.now() };
  state.events.push(ev);
  // son ekleneni SSE'ye ayrıca "event" kanalıyla gönder (overlay slide-in için)
  sseBroadcast('event', ev);
  sseBroadcast('state', publicState());
  res.json(ev);
});
app.delete('/api/event/:id', (req, res) => {
  const id = req.params.id;
  const before = state.events.length;
  state.events = state.events.filter(e => e.id !== id);
  sseBroadcast('state', publicState());
  res.json({ removed: before - state.events.length });
});
app.post('/api/events/clear', (_req, res) => {
  state.events = [];
  sseBroadcast('state', publicState());
  res.json({ ok: true });
});

app.post('/api/reset-score', (_req, res) => {
  state.home.score = 0;
  state.away.score = 0;
  state.lastUpdate = Date.now();
  sseBroadcast('state', publicState());
  res.json(publicState());
});

app.get('/api/events', (req, res) => {
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  res.flushHeaders?.();
  res.write(`event: state\ndata: ${JSON.stringify(publicState())}\n\n`);
  sseClients.add(res);
  const hb = setInterval(() => { try { res.write(': hb\n\n'); } catch {} }, 20000);
  req.on('close', () => { clearInterval(hb); sseClients.delete(res); });
});

app.listen(PORT, () => {
  console.log(`DIZCI SKOR çalışıyor: http://localhost:${PORT}/admin`);
  console.log(`Overlay: http://localhost:${PORT}/overlay`);
  console.log(`API keys yüklendi: ${rawKeys.length}`);
});
