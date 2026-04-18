const $ = (s) => document.querySelector(s);

const INTERVAL_BANDS = [
  { key: 'preMatchFar',    label: 'Maç öncesi (uzak)',    desc: 'Kickoff\'a 5+ dk'  },
  { key: 'preMatchNear',   label: 'Maç öncesi (yakın)',   desc: 'Kickoff\'a ≤5 dk'  },
  { key: 'earlyHalf',      label: 'Devre başı',           desc: '1H/2H · dk 0–30'   },
  { key: 'midHalf',        label: 'Orta band',            desc: '1H/2H · dk 45–75'  },
  { key: 'lateFirstHalf',  label: 'İlk yarı sonu',        desc: 'dk 30–45 (gol yoğun)' },
  { key: 'lateSecondHalf', label: 'İkinci yarı sonu',     desc: 'dk 75–95 (gol yoğun)' },
  { key: 'halftime',       label: 'Devre arası',          desc: 'HT'                },
  { key: 'extraTime',      label: 'Uzatma/Penaltı',       desc: 'ET / P'            }
];

// --- Overlay URL ---
$('#overlayUrl').value = `${location.origin}/overlay`;
$('#copyBtn').addEventListener('click', async () => {
  await navigator.clipboard.writeText($('#overlayUrl').value);
  $('#copyBtn').textContent = 'Kopyalandı ✓';
  setTimeout(() => ($('#copyBtn').textContent = 'Kopyala'), 1500);
});

// --- State rendering ---
function renderState(s) {
  $('#homeShort').textContent = s.home.short;
  $('#homeName').textContent = s.home.name;
  $('#awayShort').textContent = s.away.short;
  $('#awayName').textContent = s.away.name;
  $('#homeScore').textContent = s.home.score;
  $('#awayScore').textContent = s.away.score;

  const statusMap = { NS: 'Başlamadı', '1H': '1. Yarı', HT: 'Devre Arası', '2H': '2. Yarı', ET: 'Uzatma', BT: 'Uzatma Arası', P: 'Penaltılar', FT: 'Maç Sonu', LIVE: 'Canlı', AET: 'Uzatmadan Sonra', PEN: 'Penaltı Sonrası' };
  $('#statusChip').textContent = statusMap[s.status] || s.status;
  $('#statusChip').className = 'chip' + (['1H','2H','ET','LIVE','P','BT'].includes(s.status) ? ' live' : '');
  $('#minuteChip').textContent = s.minute ? `${s.minute}'` : '—';
  $('#lastUpdate').textContent = s.lastUpdate ? `Son güncelleme: ${new Date(s.lastUpdate).toLocaleTimeString('tr-TR')}` : 'Son güncelleme: —';

  const err = $('#errorBox');
  if (s.lastError) { err.textContent = s.lastError; err.classList.remove('hidden'); }
  else err.classList.add('hidden');

  if (s.fixtureId) $('#fixtureId').value = s.fixtureId;
  $('#minimalAnim').checked = !!s.minimalAnimation;
}

// --- Keys panel ---
async function loadKeys() {
  const r = await fetch('/api/keys'); const d = await r.json();
  const host = $('#keysList'); host.innerHTML = '';
  if (!d.keys.length) { host.innerHTML = '<div class="empty-keys">API_FOOTBALL_KEYS .env\'de tanımlı değil. Railway Variables\'a ekle, virgülle ayır.</div>'; return; }
  for (const k of d.keys) {
    const pct = Math.min(100, Math.round(((k.used || 0) / (k.limit || 100)) * 100));
    const el = document.createElement('div');
    el.className = 'key' + (k.active ? ' active' : '') + (k.disabled ? ' disabled' : '');
    el.innerHTML = `
      <div class="key-top">
        <div><strong>Key #${k.index}</strong> ${k.active ? '<span class="chip live" style="margin-left:8px">AKTİF</span>' : ''} ${k.disabled ? '<span class="chip" style="margin-left:8px">KOTA DOLU</span>' : ''}</div>
        <div class="mono">${k.masked} · ${k.used}/${k.limit}${k.remaining !== null ? ` (kalan ${k.remaining})` : ''}</div>
      </div>
      <div class="bar"><span style="width:${pct}%"></span></div>`;
    host.appendChild(el);
  }
}

// --- Config (polling intervals) ---
async function loadConfig() {
  const r = await fetch('/api/config'); const c = await r.json();
  const body = $('#intervalsBody'); body.innerHTML = '';
  for (const band of INTERVAL_BANDS) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td><strong>${band.label}</strong></td><td class="muted">${band.desc}</td><td><input type="number" min="5" max="3600" step="1" data-key="${band.key}" value="${c.intervals[band.key]}"></td>`;
    body.appendChild(tr);
  }
  $('#minimalAnim').checked = !!c.minimalAnimation;
  $('#manualMode').checked = !!c.manualMode;
}

$('#saveConfig').addEventListener('click', async () => {
  const intervals = {};
  document.querySelectorAll('#intervalsBody input').forEach(i => intervals[i.dataset.key] = parseInt(i.value, 10));
  const minimalAnimation = $('#minimalAnim').checked;
  const manualMode = $('#manualMode').checked;
  const r = await fetch('/api/config', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ intervals, minimalAnimation, manualMode }) });
  if (r.ok) { $('#saveConfig').textContent = 'Kaydedildi ✓'; setTimeout(() => ($('#saveConfig').textContent = 'Kaydet'), 1500); }
});

// manuel mod toggle'ı anında kaydet
$('#manualMode').addEventListener('change', async (e) => {
  await fetch('/api/config', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ manualMode: e.target.checked }) });
});

$('#resetConfig').addEventListener('click', async () => {
  if (!confirm('Polling aralıkları varsayılana dönecek.')) return;
  await fetch('/api/config/reset', { method: 'POST' });
  loadConfig();
});

// --- Fixtures dropdown ---
const STATUS_TR = { NS: 'Başlamadı', '1H': '1.Y', HT: 'D.A.', '2H': '2.Y', ET: 'Uzatma', P: 'Pen', FT: 'Bitti', LIVE: 'Canlı', PST: 'Ertelendi', CANC: 'İptal' };
$('#fixtureDate').value = new Date().toISOString().slice(0, 10);

async function loadFixtures() {
  const date = $('#fixtureDate').value;
  $('#fixturesInfo').textContent = 'Yükleniyor…';
  $('#fixturesList').innerHTML = '';
  try {
    const r = await fetch(`/api/fixtures-today?date=${date}`);
    const d = await r.json();
    if (!r.ok) { $('#fixturesInfo').textContent = 'Hata: ' + (d.error || r.status); return; }
    $('#fixturesInfo').textContent = `${d.count} maç bulundu`;
    const host = $('#fixturesList');
    if (!d.fixtures.length) { host.innerHTML = '<div class="empty-keys">Bu tarihte öne çıkan maç yok.</div>'; return; }
    for (const f of d.fixtures) {
      const t = new Date(f.kickoff * 1000).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
      const st = STATUS_TR[f.status] || f.status;
      const live = ['1H','2H','ET','LIVE','P','BT','HT'].includes(f.status);
      const score = (f.score.home !== null && f.score.away !== null) ? `${f.score.home}-${f.score.away}` : '';
      const el = document.createElement('button');
      el.className = 'fixture-item' + (live ? ' live' : '');
      el.innerHTML = `
        <span class="fx-time">${t}</span>
        <span class="fx-status ${live ? 'on' : ''}">${st}${f.minute ? ' ' + f.minute + "'" : ''}</span>
        <span class="fx-league">${f.league}</span>
        <span class="fx-match"><strong>${f.home}</strong> vs <strong>${f.away}</strong></span>
        <span class="fx-score">${score}</span>
      `;
      el.addEventListener('click', () => {
        $('#fixtureId').value = f.id;
        fetch('/api/start', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fixtureId: String(f.id) }) });
      });
      host.appendChild(el);
    }
  } catch (e) {
    $('#fixturesInfo').textContent = 'Hata: ' + e.message;
  }
}
$('#loadFixtures').addEventListener('click', loadFixtures);

// --- Start/stop ---
$('#startBtn').addEventListener('click', async () => {
  const fixtureId = $('#fixtureId').value.trim();
  if (!/^\d+$/.test(fixtureId)) return alert('Fixture ID sayı olmalı');
  const r = await fetch('/api/start', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fixtureId }) });
  if (!r.ok) alert((await r.json()).error || 'Hata');
});
$('#stopBtn').addEventListener('click', () => fetch('/api/stop', { method: 'POST' }));

// --- Manuel skor ---
document.querySelectorAll('.manual button[data-team]').forEach(b => {
  b.addEventListener('click', () => {
    fetch('/api/manual-goal', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ team: b.dataset.team, delta: parseInt(b.dataset.delta, 10) }) });
  });
});
$('#resetScore').addEventListener('click', () => fetch('/api/reset-score', { method: 'POST' }));

// --- Maç olayları ---
const EVENT_META = {
  goal:    { icon: '⚽', label: 'Gol' },
  penalty: { icon: '🎯', label: 'Penaltı' },
  yellow:  { icon: '🟨', label: 'Sarı' },
  red:     { icon: '🟥', label: 'Kırmızı' },
  sub:     { icon: '🔄', label: 'Değişiklik' },
  injury:  { icon: '⏱',  label: 'Uzatma' },
  other:   { icon: '❗', label: 'Olay' }
};

function renderEvents(events) {
  const host = $('#eventsList');
  host.innerHTML = '';
  if (!events || !events.length) { host.innerHTML = '<div class="event-empty">Henüz olay yok.</div>'; return; }
  for (const ev of [...events].reverse()) {
    const meta = EVENT_META[ev.type] || EVENT_META.other;
    const el = document.createElement('div');
    el.className = 'event-item';
    el.innerHTML = `
      <span class="ev-min">${ev.minute}'</span>
      <span class="ev-icon">${meta.icon}</span>
      <span class="ev-text"><strong>${meta.label}</strong>${ev.text ? ' · ' + escapeHTML(ev.text) : ''}</span>
      <button class="ev-del" data-id="${ev.id}">Sil</button>
    `;
    host.appendChild(el);
  }
  host.querySelectorAll('.ev-del').forEach(b => b.addEventListener('click', () => {
    fetch(`/api/event/${b.dataset.id}`, { method: 'DELETE' });
  }));
}
function escapeHTML(s) { return s.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

$('#addEvent').addEventListener('click', async () => {
  const minute = parseInt($('#evMinute').value, 10);
  const type = $('#evType').value;
  const text = $('#evText').value.trim();
  if (Number.isNaN(minute)) return alert('Dakika gir');
  const r = await fetch('/api/event', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ minute, type, text }) });
  if (!r.ok) return alert((await r.json()).error || 'Hata');
  $('#evText').value = '';
  $('#evMinute').focus();
});
$('#clearEvents').addEventListener('click', async () => {
  if (!confirm('Tüm olayları silmek istediğine emin misin?')) return;
  await fetch('/api/events/clear', { method: 'POST' });
});

// --- SSE ---
const es = new EventSource('/api/events');
es.addEventListener('state', e => { const s = JSON.parse(e.data); renderState(s); renderEvents(s.events || []); loadKeys(); });
es.addEventListener('goal',  () => loadKeys());

// --- Init ---
loadConfig();
loadKeys();
setInterval(loadKeys, 15000);
