const $ = (s) => document.querySelector(s);

let last = { home: 0, away: 0, running: false, minimal: false, status: null };
const LIVE_STATUSES = new Set(['1H', '2H', 'ET', 'BT', 'P', 'LIVE']);

// yerel sayaç
let clock = { status: 'NS', baseMinute: 0, syncedAt: 0, running: false };
function renderClock() {
  const el = $('#minute');
  if (clock.status === 'HT') { el.textContent = 'HT'; return; }
  if (clock.status === 'FT' || clock.status === 'AET' || clock.status === 'PEN') { el.textContent = 'FT'; return; }
  if (!clock.running) { el.textContent = '—'; return; }
  const elapsed = Math.floor((Date.now() - clock.syncedAt) / 1000);
  const totalSec = clock.baseMinute * 60 + elapsed;
  const mm = Math.floor(totalSec / 60);
  el.textContent = `${mm}'`;
}
setInterval(renderClock, 5000);

// ------ radial burst (gol anında ışın çizgileri) ------
function spawnBurst(team, color) {
  const layer = $('#burstLayer');
  const baseAngle = team === 'home' ? 180 : 0; // sol/sağ yön
  const spread = 120; // ±60°
  for (let i = 0; i < 10; i++) {
    const ray = document.createElement('div');
    ray.className = 'burst-ray';
    const angle = baseAngle + (Math.random() - 0.5) * spread;
    ray.style.setProperty('--ray-color', color);
    ray.style.setProperty('--tf', `translateX(-50%) rotate(${angle}deg)`);
    ray.style.transform = `translateX(-50%) rotate(${angle}deg)`;
    layer.appendChild(ray);
    setTimeout(() => ray.remove(), 700);
  }
}

// ------ skor confetti ------
function spawnConfetti(target, color) {
  const host = target === 'home' ? $('#homeConfetti') : $('#awayConfetti');
  if (!host) return;
  for (let i = 0; i < 8; i++) {
    const p = document.createElement('span');
    p.className = 'confetti-piece';
    const dx = (Math.random() - 0.5) * 70;
    const dy = 45 + Math.random() * 35;
    const rot = (Math.random() - 0.5) * 720;
    p.style.setProperty('--c', color);
    p.style.setProperty('--dx', `${dx}px`);
    p.style.setProperty('--dy', `${dy}px`);
    p.style.setProperty('--rot', `${rot}deg`);
    p.style.animationDelay = `${Math.random() * 100}ms`;
    host.appendChild(p);
    setTimeout(() => p.remove(), 1100);
  }
}

// ------ scoreboard glow swell (gol) ------
function triggerGlowSwell(color) {
  const sb = $('#scoreboard');
  sb.style.setProperty('--swell-color', color);
  sb.classList.remove('glow-swell'); void sb.offsetWidth; sb.classList.add('glow-swell');
  setTimeout(() => sb.classList.remove('glow-swell'), 650);
}

// ------ slot-machine skor flip ------
function flipDigit(el, newVal, color) {
  if (el.dataset.v == String(newVal)) return;
  el.style.setProperty('--flip-color', color);
  el.classList.remove('slot'); void el.offsetWidth; el.classList.add('slot');
  // yarıda (yüksek noktada) metni değiştir
  setTimeout(() => { el.textContent = newVal; el.dataset.v = String(newVal); }, 190);
}

// ------ maç anı banner ------
const MOMENT_MAP = {
  kickoff:   { text: '1. YARI BAŞLADI', sub: 'Kickoff',       color: '#22c55e' },
  ht:        { text: 'DEVRE ARASI',     sub: 'Halftime',      color: '#f59e0b' },
  start2h:   { text: '2. YARI BAŞLADI', sub: 'Second Half',   color: '#22c55e' },
  ft:        { text: 'MAÇ SONU',        sub: 'Full Time',     color: '#e5e7eb' },
  et:        { text: 'UZATMA',          sub: 'Extra Time',    color: '#f97316' },
  pen:       { text: 'PENALTI ATIŞLARI', sub: 'Penalties',    color: '#ef4444' }
};
function showMoment(key) {
  const m = MOMENT_MAP[key]; if (!m) return;
  const el = $('#momentBanner');
  $('#momentText').textContent = m.text;
  $('#momentSub').textContent = m.sub;
  el.style.setProperty('--moment-color', m.color);
  el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
  setTimeout(() => el.classList.remove('on'), 2700);
}
function detectMoment(prevStatus, newStatus) {
  if (prevStatus === newStatus) return null;
  if ((prevStatus === null || prevStatus === 'NS' || prevStatus === 'TBD' || prevStatus === 'PST') && newStatus === '1H') return 'kickoff';
  if (prevStatus === '1H' && newStatus === 'HT') return 'ht';
  if (prevStatus === 'HT' && newStatus === '2H') return 'start2h';
  if ((prevStatus === '2H' || prevStatus === 'ET' || prevStatus === 'BT' || prevStatus === 'P') && (newStatus === 'FT' || newStatus === 'AET' || newStatus === 'PEN')) return 'ft';
  if ((prevStatus === '2H' || prevStatus === 'FT') && newStatus === 'ET') return 'et';
  if (newStatus === 'P' && prevStatus !== 'P') return 'pen';
  return null;
}

// ------ state uygula ------
function applyState(s) {
  $('#homeName').textContent = s.home.name || '—';
  $('#awayName').textContent = s.away.name || '—';

  const hl = $('#homeLogo'), al = $('#awayLogo');
  if (s.home.logo) hl.src = s.home.logo; else hl.removeAttribute('src');
  if (s.away.logo) al.src = s.away.logo; else al.removeAttribute('src');

  const hc = s.home.colors?.primary || '#2563eb';
  const ac = s.away.colors?.primary || '#ef4444';
  $('#homeAccent').style.setProperty('--c', hc);
  $('#awayAccent').style.setProperty('--c', ac);
  const sb = $('#scoreboard');
  sb.style.setProperty('--home-accent', hc);
  sb.style.setProperty('--away-accent', ac);

  const live = LIVE_STATUSES.has(s.status);
  $('#liveDot').classList.toggle('on', live);
  sb.classList.toggle('live', live);
  $('#liveBadge').classList.toggle('visible', live || s.status === 'HT');

  // status transition → moment banner
  const mKey = detectMoment(last.status, s.status);
  if (mKey) showMoment(mKey);

  // clock sync
  const wasLive = clock.running;
  clock.status = s.status;
  clock.running = live;
  if (clock.running) { clock.baseMinute = s.minute || 0; clock.syncedAt = Date.now(); }
  else if (wasLive) { clock.baseMinute = 0; }
  renderClock();

  // skor slot flip + confetti
  const homeEl = $('#homeScore'), awayEl = $('#awayScore');
  const newHome = s.home.score ?? 0;
  const newAway = s.away.score ?? 0;

  if (newHome !== last.home) {
    flipDigit(homeEl, newHome, hc);
    if (newHome > last.home) spawnConfetti('home', hc);
  } else {
    homeEl.textContent = newHome; homeEl.dataset.v = String(newHome);
  }
  if (newAway !== last.away) {
    flipDigit(awayEl, newAway, ac);
    if (newAway > last.away) spawnConfetti('away', ac);
  } else {
    awayEl.textContent = newAway; awayEl.dataset.v = String(newAway);
  }

  last = { home: newHome, away: newAway, running: s.running, minimal: !!s.minimalAnimation, status: s.status };
}

// ------ gol animasyonu ------
let goalTimer = null;
function playGoal(data) {
  if (last.minimal) return;
  const layer = $('#goalLayer');
  const color = data.colors?.primary || (data.team === 'home' ? '#0ea5e9' : '#dc2626');
  layer.style.setProperty('--team', color);
  $('#goalTeam').textContent = data.short || data.name || '';
  layer.classList.remove('on'); void layer.offsetWidth; layer.classList.add('on');
  if (goalTimer) clearTimeout(goalTimer);
  goalTimer = setTimeout(() => layer.classList.remove('on'), 3300);

  const sb = $('#scoreboard');
  sb.classList.remove('shake'); void sb.offsetWidth; sb.classList.add('shake');
  triggerGlowSwell(color);
  spawnBurst(data.team, color);
  spawnConfetti(data.team, color);
}

// ------ event ticker ------
const EVENT_META = {
  goal:    { icon: '⚽', label: 'Gol',          color: '#22d3ee', tintStrong: 'rgba(34,211,238,0.30)', tintSoft: 'rgba(34,211,238,0.12)' },
  penalty: { icon: '🎯', label: 'Penaltı',      color: '#f59e0b', tintStrong: 'rgba(245,158,11,0.30)', tintSoft: 'rgba(245,158,11,0.12)' },
  yellow:  { icon: '🟨', label: 'Sarı Kart',    color: '#fde047', tintStrong: 'rgba(253,224,71,0.32)', tintSoft: 'rgba(253,224,71,0.14)' },
  red:     { icon: '🟥', label: 'Kırmızı Kart', color: '#ef4444', tintStrong: 'rgba(239,68,68,0.34)',  tintSoft: 'rgba(239,68,68,0.14)' },
  sub:     { icon: '🔄', label: 'Değişiklik',   color: '#a78bfa', tintStrong: 'rgba(167,139,250,0.28)', tintSoft: 'rgba(167,139,250,0.10)' },
  injury:  { icon: '⏱',  label: 'Uzatma',       color: '#f97316', tintStrong: 'rgba(249,115,22,0.30)', tintSoft: 'rgba(249,115,22,0.12)' },
  other:   { icon: '❗', label: 'Olay',         color: '#ffffff', tintStrong: 'rgba(255,255,255,0.18)', tintSoft: 'rgba(255,255,255,0.06)' }
};
let currentEventId = null;
let eventHideTimer = null;
const EVENT_DURATION_MS = 15000;

function renderEventContent(ev) {
  const meta = EVENT_META[ev.type] || EVENT_META.other;
  $('#evMin').textContent = `${ev.minute}'`;
  $('#evIcon').textContent = meta.icon;
  $('#evLabel').textContent = meta.label;
  $('#evText').textContent = ev.text || '';
  const strip = $('#eventStrip');
  strip.style.setProperty('--ev-color', meta.color);
  strip.style.setProperty('--ev-tint-strong', meta.tintStrong);
  strip.style.setProperty('--ev-tint-soft', meta.tintSoft);
}

function runProgress() {
  const bar = $('#eventProgress');
  // 1) transition'ı kaldır, 2) dolu hale getir, 3) reflow, 4) transition'ı ekle, 5) 0'a indir
  bar.style.transition = 'none';
  bar.style.transform = 'scaleX(1)';
  void bar.offsetWidth;
  bar.style.transition = `transform ${EVENT_DURATION_MS}ms linear`;
  bar.style.transform = 'scaleX(0)';
}

function hideEvent() {
  $('#eventStrip').classList.remove('visible');
  currentEventId = null;
  if (eventHideTimer) { clearTimeout(eventHideTimer); eventHideTimer = null; }
}

function showEvent(ev) {
  if (!ev) return hideEvent();
  const strip = $('#eventStrip');
  const content = $('#eventContent');
  const firstShow = !strip.classList.contains('visible');

  const apply = () => {
    renderEventContent(ev);
    strip.classList.add('visible');
    content.classList.remove('slide-out', 'slide-in'); void content.offsetWidth; content.classList.add('slide-in');
    strip.classList.remove('flash'); void strip.offsetWidth; strip.classList.add('flash');
    runProgress();
    if (eventHideTimer) clearTimeout(eventHideTimer);
    eventHideTimer = setTimeout(() => hideEvent(), EVENT_DURATION_MS);
    currentEventId = ev.id;
  };

  if (firstShow || currentEventId === null) {
    apply();
  } else if (ev.id !== currentEventId) {
    // eski içerik yukarı kaçar, ardından yeni alttan gelir
    content.classList.remove('slide-in');
    content.classList.add('slide-out');
    setTimeout(apply, 280);
  } else {
    // aynı event — progress'i yenileme
    renderEventContent(ev);
  }
}

function applyEvents(events) {
  if (!events || !events.length) return hideEvent();
  showEvent(events[events.length - 1]);
}

// ------ SSE ------
function connect() {
  const es = new EventSource('/api/events');
  es.addEventListener('state', e => {
    const s = JSON.parse(e.data);
    applyState(s);
    applyEvents(s.events || []);
  });
  es.addEventListener('goal',  e => playGoal(JSON.parse(e.data)));
  es.addEventListener('event', e => showEvent(JSON.parse(e.data)));
}
connect();

// ------ demo modları ------
const demo = new URLSearchParams(location.search).get('demo');
if (demo === '1' || demo === 'goal') {
  setTimeout(() => playGoal({ team: 'home', short: 'TRA', colors: { primary: '#7B0E1A' } }), 800);
}
if (demo === 'kickoff') setTimeout(() => showMoment('kickoff'), 600);
if (demo === 'ht')      setTimeout(() => showMoment('ht'), 600);
if (demo === 'ft')      setTimeout(() => showMoment('ft'), 600);
if (demo === 'et')      setTimeout(() => showMoment('et'), 600);
if (demo === 'pen')     setTimeout(() => showMoment('pen'), 600);
