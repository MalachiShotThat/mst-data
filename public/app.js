/* =========================================================
   MST Data — Live Tracker / Receiver PWA
   Vanilla JS. No build step. No dependencies.
   ========================================================= */
'use strict';

/* ---------------------------------------------------------
   0. Helpers
   --------------------------------------------------------- */

const API = '/api';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const pad = (n, w = 2) => String(Math.floor(Math.abs(Number(n) || 0))).padStart(w, '0');
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const uid = (p = 'id') => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

const vibrate = (ms = 15) => {
  try { navigator.vibrate?.(ms); } catch { /* unsupported */ }
};

const FPS_OPTIONS = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60];

const SPORTS = [
  'Football', 'Basketball', 'Baseball', 'Softball', 'Soccer',
  'Volleyball', 'Hockey', 'Lacrosse', 'Wrestling', 'Track & Field', 'Other',
];

const DEFAULT_CAMERAS = ['Nikon Z6 II', 'B-Cam / Phone'];

const SUBJECT_TAGS = ['COACH / SIDELINE', 'CROWD', 'SPIRIT', 'OTHER'];

const PERIOD_SEQUENCES = {
  football: ['Q1', 'Q2', 'Q3', 'Q4', 'OT'],
  basketball: ['Q1', 'Q2', 'Q3', 'Q4', 'OT'],
  lacrosse: ['Q1', 'Q2', 'Q3', 'Q4', 'OT'],
  hockey: ['P1', 'P2', 'P3', 'OT'],
  soccer: ['H1', 'H2', 'ET1', 'ET2', 'PK'],
  baseball: ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'S9', 'OT'],
  softball: ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'OT'],
  volleyball: ['S1', 'S2', 'S3', 'S4', 'S5'],
  wrestling: ['P1', 'P2', 'P3'],
};

const DOWNS = ['1ST', '2ND', '3RD', '4TH'];

const POLL_MS = 1500;
const POLL_MS_HIDDEN = 5000;

/* ---------------------------------------------------------
   1. Storage
   --------------------------------------------------------- */

const LS = {
  settings: 'mst.settings.v1',
  queue: 'mst.queue.v1',
  gameId: 'mst.gameId.v1',
};

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* quota */ }
}

const DEFAULT_SETTINGS = {
  camera_name: 'Nikon Z6 II',
  capture_mode: 'PHOTO',
  timecode_fps: 59.94,
  drop_frame: 1,
  camera_offset_ms: 0,
  sound: false,
  wake_lock: false,
  custom_cameras: [],
};

let settings = Object.assign({}, DEFAULT_SETTINGS, loadJson(LS.settings, {}));

function saveSettings() { saveJson(LS.settings, settings); }

/* ---------------------------------------------------------
   2. API client + offline queue
   --------------------------------------------------------- */

let queue = loadJson(LS.queue, []);

function persistQueue() {
  saveJson(LS.queue, queue);
  renderQueueState();
}

function enqueue(item) {
  queue.push({ ...item, qid: uid('q'), at: Date.now() });
  persistQueue();
}

async function flushQueue() {
  if (!queue.length || !navigator.onLine) return;
  const pending = queue.slice();
  for (const item of pending) {
    try {
      const res = await fetch(API + item.path, {
        method: item.method,
        headers: item.body !== undefined ? { 'content-type': 'application/json' } : {},
        body: item.body !== undefined ? JSON.stringify(item.body) : undefined,
      });
      if (!res.ok && res.status < 500) {
        // Permanent rejection — drop it rather than block the queue forever.
        queue = queue.filter((q) => q.qid !== item.qid);
        persistQueue();
        continue;
      }
      if (!res.ok) break;
      queue = queue.filter((q) => q.qid !== item.qid);
      persistQueue();
    } catch {
      break; // still offline
    }
  }
  if (!queue.length) toast('Queue synced');
}

async function api(path, { method = 'GET', body } = {}) {
  const init = { method, headers: {} };
  if (body !== undefined) {
    init.headers['content-type'] = 'application/json';
    init.body = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(API + path, init);
  } catch (err) {
    if (method === 'GET') throw err;
    enqueue({ path, method, body });
    return { ok: true, queued: true };
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

/* ---------------------------------------------------------
   3. Timecode engine (TimecodePlus)
   --------------------------------------------------------- */

const isDropFrameRate = (fps) => Math.abs(fps - 29.97) < 0.01 || Math.abs(fps - 59.94) < 0.01;

function framesFromMsOfDay(ms, fps) {
  const d = new Date(ms);
  const msOfDay = ((d.getHours() * 60 + d.getMinutes()) * 60 + d.getSeconds()) * 1000 + d.getMilliseconds();
  return Math.floor((msOfDay / 1000) * fps);
}

function framesToTc(totalFrames, fps, dropFrame) {
  const nominal = Math.round(fps);
  let f = Math.max(0, Math.round(totalFrames));

  if (dropFrame && isDropFrameRate(fps)) {
    const drop = Math.round(fps * 0.066666); // 2 @29.97, 4 @59.94
    const framesPer10Min = nominal * 600;
    const framesPerMin = nominal * 60;
    const tenMinBlocks = Math.floor(f / framesPer10Min);
    const remainder = f % framesPer10Min;
    if (remainder > drop) {
      f += drop * 9 * tenMinBlocks + drop * Math.floor((remainder - drop) / framesPerMin);
    } else {
      f += drop * 9 * tenMinBlocks;
    }
  }

  const fr = f % nominal;
  const s = Math.floor(f / nominal) % 60;
  const mi = Math.floor(f / (nominal * 60)) % 60;
  const h = Math.floor(f / (nominal * 3600)) % 24;
  const sep = dropFrame && isDropFrameRate(fps) ? ';' : ':';
  return `${pad(h)}:${pad(mi)}:${pad(s)}${sep}${pad(fr)}`;
}

function tcToFrames(tc, fps, dropFrame) {
  const parts = String(tc).replace(/[;.]/g, ':').split(':').map((n) => Number(n) || 0);
  const [h = 0, m = 0, s = 0, f = 0] = parts;
  const nominal = Math.round(fps);
  let total = (h * 3600 + m * 60 + s) * nominal + f;
  if (dropFrame && isDropFrameRate(fps)) {
    const drop = Math.round(fps * 0.066666);
    const totalMinutes = h * 60 + m;
    total -= drop * (totalMinutes - Math.floor(totalMinutes / 10));
  }
  return total;
}

function tcString(epochMs, fps = settings.timecode_fps, dropFrame = settings.drop_frame) {
  return framesToTc(framesFromMsOfDay(epochMs, fps), fps, !!dropFrame);
}

function addFramesToTc(tc, frames, fps, dropFrame) {
  return framesToTc(tcToFrames(tc, fps, dropFrame) + frames, fps, dropFrame);
}

function wallClock(epochMs) {
  const d = new Date(epochMs);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/* ---------------------------------------------------------
   4. App state
   --------------------------------------------------------- */

const S = {
  view: 'games',
  game: null,
  events: [],
  rosters: [],
  rating: 3,
  subject: 'PLAYER',
  team: 'A',
  jersey: 0,
  lastEpoch: 0,
  lastEvent: null,
  receiverFilter: 'all',
  live: false,
  pollTimer: null,
  newRowIds: new Set(),
  reportFilters: {},
  reportEvents: [],
  wakeLockSentinel: null,
};

const VIEW_TITLES = {
  tracker: 'Live Tracker',
  receiver: 'Live Receiver',
  games: 'My games',
  newgame: 'New game',
  report: 'Global report',
  rosters: 'Rosters',
  cameras: 'Cameras & Sync',
  exports: 'Exports',
};

/* ---------------------------------------------------------
   5. Small UI utilities
   --------------------------------------------------------- */

let toastTimer = null;
function toast(message) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

function openModal(html) {
  $('#modal-card').innerHTML = html;
  $('#modal').classList.add('open');
  $('#modal').setAttribute('aria-hidden', 'false');
}

function closeModal() {
  $('#modal').classList.remove('open');
  $('#modal').setAttribute('aria-hidden', 'true');
  $('#modal-card').innerHTML = '';
}

function confirmModal({ title, body, confirmLabel = 'Confirm', danger = false, onConfirm }) {
  openModal(`
    <h2>${esc(title)}</h2>
    <p>${body}</p>
    <div class="modal-actions">
      <button class="btn ghost" data-action="modal-cancel">Cancel</button>
      <button class="btn ${danger ? 'red' : 'amber'}" id="modal-confirm">${esc(confirmLabel)}</button>
    </div>
  `);
  $('#modal-confirm').onclick = async () => {
    closeModal();
    try { await onConfirm(); } catch (e) { toast(e.message || 'Action failed'); }
  };
}

function askDeleteGame(id) {
  if (!id) return;
  confirmModal({
    title: 'Delete game?',
    body: 'This permanently deletes the game and every event attached to it. This cannot be undone.',
    confirmLabel: 'Delete',
    danger: true,
    onConfirm: async () => {
      await api(`/games/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (S.game?.id === id) {
        S.game = null;
        S.events = [];
        saveJson(LS.gameId, null);
      }
      toast('Game deleted');
      render();
    },
  });
}

function download(filename, content, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function slug(text) {
  return String(text || 'export')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48) || 'export';
}

/* ---------------------------------------------------------
   6. Domain / view routing
   --------------------------------------------------------- */

function resolveInitialView() {
  const params = new URLSearchParams(location.search);
  const explicit = params.get('view');
  if (explicit && VIEW_TITLES[explicit]) return explicit;
  if (location.hostname.startsWith('livedata.')) return 'receiver';
  return 'games';
}

function go(view, opts = {}) {
  if (!VIEW_TITLES[view]) view = 'games';
  S.view = view;
  if (opts.replace !== false) {
    const url = new URL(location.href);
    url.searchParams.set('view', view);
    if (S.game && (view === 'tracker' || view === 'receiver')) url.searchParams.set('game', S.game.id);
    else url.searchParams.delete('game');
    history.replaceState({}, '', url);
  }
  render();
  window.scrollTo({ top: 0 });
}

/* ---------------------------------------------------------
   7. Data loading
   --------------------------------------------------------- */

async function loadRosters() {
  try {
    const data = await api('/rosters');
    S.rosters = data.rosters || [];
  } catch {
    S.rosters = [];
  }
}

async function loadGame(id) {
  const data = await api(`/games/${encodeURIComponent(id)}/full`);
  S.game = data.game;
  S.events = data.events || [];
  S.lastEpoch = S.events.reduce((m, e) => Math.max(m, Number(e.epoch_ms) || 0), 0);
  S.lastEvent = S.events.length ? S.events[S.events.length - 1] : null;
  saveJson(LS.gameId, S.game.id);
  syncSettingsFromGame();
}

function syncSettingsFromGame() {
  if (!S.game) return;
  settings.camera_name = S.game.camera_name || settings.camera_name;
  settings.capture_mode = S.game.capture_mode || settings.capture_mode;
  settings.timecode_fps = Number(S.game.timecode_fps) || settings.timecode_fps;
  settings.drop_frame = Number(S.game.drop_frame) ? 1 : 0;
  settings.camera_offset_ms = Number(S.game.camera_offset_ms) || 0;
  saveSettings();
}

async function restoreGame() {
  const params = new URLSearchParams(location.search);
  const fromUrl = params.get('game');
  const stored = loadJson(LS.gameId, null);
  const id = fromUrl || stored;
  if (!id) return;
  try {
    await loadGame(id);
  } catch {
    S.game = null;
    S.events = [];
  }
}

function rosterById(id) {
  return S.rosters.find((r) => r.id === id) || null;
}

function activeRoster() {
  if (!S.game) return null;
  return rosterById(S.team === 'A' ? S.game.roster_a_id : S.game.roster_b_id);
}

function playerForJersey(jersey) {
  const roster = activeRoster();
  if (!roster || !Array.isArray(roster.players)) return null;
  const key = String(jersey);
  return roster.players.find((p) => String(p.jersey) === key) || null;
}

function scoreValue(sport) {
  const s = String(sport || '').toLowerCase();
  if (s.includes('football')) return 6;
  if (s.includes('basketball')) return 2;
  if (s.includes('soccer') || s.includes('hockey') || s.includes('lacrosse')) return 1;
  return 1;
}

function periodSequence(sport) {
  const s = String(sport || '').toLowerCase();
  for (const key of Object.keys(PERIOD_SEQUENCES)) {
    if (s.includes(key)) return PERIOD_SEQUENCES[key];
  }
  return PERIOD_SEQUENCES.football;
}

const isFootball = (sport) => String(sport || '').toLowerCase().includes('football');

/* ---------------------------------------------------------
   8. Rendering — shell
   --------------------------------------------------------- */

function render() {
  const title = $('#page-title');
  if (title) title.textContent = VIEW_TITLES[S.view] || 'MST Data';

  const newBtn = $('#hdr-new');
  if (newBtn) newBtn.hidden = S.view !== 'games';

  $$('#drawer-nav .nav-row').forEach((row) => {
    row.classList.toggle('active', row.dataset.nav === S.view);
  });

  const view = $('#view');
  if (!view) return;

  switch (S.view) {
    case 'tracker': view.innerHTML = trackerView(); break;
    case 'receiver': view.innerHTML = receiverView(); break;
    case 'newgame': view.innerHTML = newGameView(); break;
    case 'report': view.innerHTML = reportView(); break;
    case 'rosters': view.innerHTML = rostersView(); break;
    case 'cameras': view.innerHTML = camerasView(); break;
    case 'exports': view.innerHTML = exportsView(); break;
    default: view.innerHTML = gamesView(); break;
  }

  afterRender();
}

function afterRender() {
  if (S.view === 'games') refreshGames();
  if (S.view === 'report') refreshReport();
  if (S.view === 'tracker') updateJerseyUi();
  if (S.view === 'receiver') {
    startPolling();
    renderReceiverFeed();
  } else {
    stopPolling();
  }
}

/* ---------------------------------------------------------
   9. View — My games
   --------------------------------------------------------- */

function gamesView() {
  return `
    <div id="games-list">
      <div class="empty">Loading games…</div>
    </div>
  `;
}

async function refreshGames() {
  const host = $('#games-list');
  if (!host) return;
  try {
    const data = await api('/games');
    const games = data.games || [];
    const active = games.filter((g) => g.status === 'active');
    const past = games.filter((g) => g.status !== 'active');

    if (!games.length) {
      host.innerHTML = `
        <div class="empty">
          No games yet.<br />Tap <b>+ New</b> to set one up.
        </div>`;
      return;
    }

    const card = (g) => `
      <div class="game-card" data-action="open-game" data-id="${esc(g.id)}">
        <div class="gc-top">
          <div class="gc-title">${esc(g.team_a_name)} vs ${esc(g.team_b_name)}</div>
          <div class="gc-badge ${g.status === 'active' ? 'live' : ''}">${Number(g.event_count) || 0} tags</div>
        </div>
        <div class="gc-mid">${esc(formatDate(g.start_datetime))} · ${esc(formatTime(g.start_datetime))} · ${esc(g.sport)}</div>
        <div class="gc-bot">
          <span>${esc(g.location || 'No location')} · ${g.status === 'active' ? 'Active' : 'Report ready'}</span>
          ${g.status === 'active' ? '<i class="dot live"></i>' : ''}
        </div>
      </div>`;

    host.innerHTML = `
      ${active.length ? `<div class="section-label">Active</div>${active.map(card).join('')}` : ''}
      ${past.length ? `<div class="section-label">Past</div>${past.map(card).join('')}` : ''}
    `;
  } catch (err) {
    host.innerHTML = `<div class="empty">Could not load games.<br />${esc(err.message)}</div>`;
  }
}

function formatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

function formatTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

/* ---------------------------------------------------------
   10. View — New game
   --------------------------------------------------------- */

function newGameView() {
  const now = new Date();
  now.setSeconds(0, 0);
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

  const rosterOptions = (selected) =>
    `<option value="">— none —</option>` +
    S.rosters
      .map((r) => `<option value="${esc(r.id)}" ${r.id === selected ? 'selected' : ''}>${esc(r.team_name)} (${esc(r.sport)})</option>`)
      .join('');

  return `
    <form id="newgame-form" autocomplete="off">
      <div class="field">
        <label for="ng-sport">Sport</label>
        <select id="ng-sport" name="sport">
          ${SPORTS.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}
        </select>
      </div>

      <div class="field-row">
        <div class="field">
          <label for="ng-a">Team A</label>
          <input id="ng-a" name="team_a_name" placeholder="Team A" required />
        </div>
        <div class="field">
          <label for="ng-b">Team B</label>
          <input id="ng-b" name="team_b_name" placeholder="Team B" required />
        </div>
      </div>

      <div class="field">
        <label for="ng-start">Start date &amp; time</label>
        <input id="ng-start" name="start_datetime" type="datetime-local" value="${local}" />
      </div>

      <div class="field">
        <label for="ng-loc">Location</label>
        <input id="ng-loc" name="location" placeholder="Stadium / arena" />
      </div>

      <div class="field">
        <label for="ng-ra">Roster — Team A</label>
        <select id="ng-ra" name="roster_a_id">${rosterOptions('')}</select>
      </div>

      <div class="field">
        <label for="ng-rb">Roster — Team B</label>
        <select id="ng-rb" name="roster_b_id">${rosterOptions('')}</select>
      </div>

      <div class="field">
        <label for="ng-cam">Camera</label>
        <input id="ng-cam" name="camera_name" value="${esc(settings.camera_name)}" />
      </div>

      <button class="btn amber block" type="submit" style="margin-top:6px">Create game</button>
      <button class="btn ghost block" type="button" data-action="build-roster" style="margin-top:8px">
        Bulk paste a new roster…
      </button>
    </form>
  `;
}

async function submitNewGame(form) {
  const fd = new FormData(form);
  const startRaw = String(fd.get('start_datetime') || '');
  const startIso = startRaw ? new Date(startRaw).toISOString() : new Date().toISOString();

  const body = {
    sport: String(fd.get('sport') || 'Football'),
    team_a_name: String(fd.get('team_a_name') || 'Team A').trim() || 'Team A',
    team_b_name: String(fd.get('team_b_name') || 'Team B').trim() || 'Team B',
    location: String(fd.get('location') || '').trim(),
    start_datetime: startIso,
    roster_a_id: String(fd.get('roster_a_id') || '') || null,
    roster_b_id: String(fd.get('roster_b_id') || '') || null,
    camera_name: String(fd.get('camera_name') || settings.camera_name),
    capture_mode: settings.capture_mode,
    timecode_fps: settings.timecode_fps,
    drop_frame: settings.drop_frame,
    camera_offset_ms: settings.camera_offset_ms,
  };

  const data = await api('/games', { method: 'POST', body });
  if (data.queued) {
    toast('Offline — game queued');
    return;
  }
  S.game = data.game;
  S.events = [];
  S.lastEpoch = 0;
  S.lastEvent = null;
  saveJson(LS.gameId, S.game.id);
  syncSettingsFromGame();
  toast('Game created');
  go('tracker');
}

/* ---------------------------------------------------------
   11. View — Live Tracker
   --------------------------------------------------------- */

function trackerView() {
  if (!S.game) {
    return `
      <div class="empty">
        No active game selected.<br /><br />
        <button class="btn amber sm" data-action="new-game">Create a game</button>
        <button class="btn ghost sm" data-action="nav" data-nav="games" style="margin-left:6px">My games</button>
      </div>`;
  }

  const g = S.game;
  const football = isFootball(g.sport);

  return `
    <div class="tracker">
      <div class="tk-top">
        <button class="pill set" data-action="open-sheet">SET</button>
        <div class="scoreline">
          <button class="team-chip ${S.team === 'A' ? 'active' : ''}" data-action="set-team" data-team="A">A</button>
          <span class="score">${Number(g.score_a) || 0}</span>
          <span class="vs">vs.</span>
          <button class="team-chip ${S.team === 'B' ? 'active' : ''}" data-action="set-team" data-team="B">B</button>
          <span class="score">${Number(g.score_b) || 0}</span>
        </div>
        <button class="pill down" data-action="cycle-down" ${football ? '' : 'hidden'}>${esc(g.down_state || '1ST')} <i>▾</i></button>
        <button class="pill period" data-action="cycle-period">${esc(g.period || 'Q1')}</button>
      </div>

      <div class="tc-line">
        <span class="tc js-tc">${tcString(Date.now())}</span>
        <span class="badge">${esc(settings.capture_mode)} · ${esc(shortCam(settings.camera_name))}</span>
      </div>

      <button class="sheet-trigger" data-action="open-sheet">•••</button>

      <div class="action-row">
        <button class="act act-score" data-action="log" data-type="SCORE">SCORE</button>
        <button class="act act-big" data-action="log" data-type="BIG PLAY">BIG PLAY</button>
        <button class="act act-int" data-action="log" data-type="INT / PICK" ${football ? '' : 'hidden'}>INT / PICK</button>
      </div>

      <div class="hero-row">
        <button class="hero hero-shot" data-action="log" data-type="HERO SHOT">HERO SHOT<span>PHOTO / BURST</span></button>
        <button class="hero reel" data-action="log" data-type="REEL CLIP">REEL CLIP<span>VIDEO / HIGHLIGHT</span></button>
      </div>

      <div class="rating-bar">
        ${[1, 2, 3, 4, 5]
          .map((n) => `<button data-action="set-rating" data-rating="${n}" class="${S.rating === n ? 'on' : ''}">${n}</button>`)
          .join('')}
      </div>

      <div class="subject-pills">
        ${SUBJECT_TAGS.map(
          (t) => `<button data-action="set-subject" data-subject="${esc(t)}" class="${S.subject === t ? 'on' : ''}">${esc(t)}</button>`
        ).join('')}
      </div>

      <div class="ruler">
        <div class="ruler-labels"><span>0</span><span>25</span><span>50</span><span>75</span><span>99</span></div>
        <div class="ruler-bubble" id="jersey-bubble" style="left:${Math.min(94, Math.max(6, (S.jersey / 99) * 100))}%">#${pad(S.jersey)}</div>
        <div class="ruler-ticks"></div>
        <input id="jersey-range" type="range" min="0" max="99" step="1" value="${S.jersey}" />
      </div>
      <div class="jersey-name" id="jersey-name">${esc(playerForJersey(S.jersey)?.name || 'No roster match')}</div>

      <div class="bottom-split">
        <button data-action="log" data-type="MARK TIMESTAMP">MARK TIMESTAMP</button>
        <button class="good" data-action="log" data-type="GOOD TAKE">GOOD TAKE</button>
      </div>

      <div class="status-line" id="status-line">${lastLine()}</div>
      <button class="undo" data-action="undo">
        <svg viewBox="0 0 24 24"><path d="M9 14 4 9l5-5"/><path d="M4 9h9a7 7 0 0 1 0 14h-3"/></svg>
        UNDO
      </button>
    </div>
  `;
}

function shortCam(name) {
  const s = String(name || '');
  if (/nikon z6/i.test(s)) return 'Z6 II';
  return s.length > 12 ? s.slice(0, 12) : s;
}

function lastLine() {
  const e = S.lastEvent;
  if (!e) return 'Last: —';
  const bits = [`Last: ${e.wall_time_display || ''}`];
  if (e.jersey_number) bits.push(`#${e.jersey_number}`);
  bits.push(e.action_type);
  return esc(bits.join(' · '));
}

function updateJerseyUi() {
  const range = $('#jersey-range');
  if (!range) return;
  const val = Number(range.value);
  const pct = (val / 99) * 100;

  const bubble = $('#jersey-bubble');
  if (bubble) {
    bubble.textContent = `#${pad(val)}`;
    bubble.style.left = `${Math.min(94, Math.max(6, pct))}%`;
  }

  const name = $('#jersey-name');
  if (name) name.textContent = playerForJersey(val)?.name || 'No roster match';
}

/* ---------------------------------------------------------
   12. Logging events
   --------------------------------------------------------- */

async function logEvent(actionType) {
  if (!S.game) { toast('No active game'); return; }

  vibrate(15);
  flashTarget();

  const now = Date.now();
  const epoch = now + Number(settings.camera_offset_ms || 0);
  const isVideo = actionType === 'REEL CLIP' || settings.capture_mode === 'VIDEO';
  const player = playerForJersey(S.jersey);

  const body = {
    id: uid('e'),
    game_id: S.game.id,
    sport: S.game.sport,
    team: S.team,
    jersey_number: S.jersey > 0 ? String(S.jersey) : null,
    player_name: player?.name || null,
    subject_tag: S.subject,
    action_type: actionType,
    rating: S.rating,
    camera_name: settings.camera_name,
    capture_mode: isVideo ? 'VIDEO' : 'PHOTO',
    points_delta: actionType === 'SCORE' ? scoreValue(S.game.sport) : 0,
    period: S.game.period,
    down_state: isFootball(S.game.sport) ? S.game.down_state : null,
    event_iso: new Date(now).toISOString().slice(0, 19) + 'Z',
    wall_time_display: wallClock(now),
    timecode_hmsf: tcString(epoch),
    duration_frames: isVideo ? Math.round(settings.timecode_fps * 5) : 0,
    epoch_ms: epoch,
    note: '',
  };

  // Optimistic local insert
  const optimistic = { ...body };
  S.events.push(optimistic);
  S.lastEvent = optimistic;
  S.lastEpoch = Math.max(S.lastEpoch, epoch);
  if (body.points_delta) {
    if (S.team === 'A') S.game.score_a = (Number(S.game.score_a) || 0) + body.points_delta;
    else S.game.score_b = (Number(S.game.score_b) || 0) + body.points_delta;
  }
  render();

  try {
    const data = await api('/events', { method: 'POST', body });
    if (data.queued) { toast('Queued offline'); return; }
    if (data.game) {
      S.game = { ...S.game, ...data.game };
      render();
    }
  } catch (err) {
    toast(err.message || 'Save failed');
  }
}

function flashTarget() {
  const el = document.activeElement;
  if (el && el.classList) {
    el.classList.remove('flash');
    void el.offsetWidth;
    el.classList.add('flash');
  }
}

async function undoLast() {
  const target = S.lastEvent;
  if (!target) { toast('Nothing to undo'); return; }
  vibrate(20);

  S.events = S.events.filter((e) => e.id !== target.id);
  if (target.points_delta) {
    if (target.team === 'A') S.game.score_a = Math.max(0, (Number(S.game.score_a) || 0) - target.points_delta);
    if (target.team === 'B') S.game.score_b = Math.max(0, (Number(S.game.score_b) || 0) - target.points_delta);
  }
  S.lastEvent = S.events.length ? S.events[S.events.length - 1] : null;
  render();

  try {
    const data = await api(`/events/${encodeURIComponent(target.id)}`, { method: 'DELETE' });
    if (data.game) { S.game = { ...S.game, ...data.game }; render(); }
    toast('Undone');
  } catch (err) {
    toast(err.message || 'Undo failed');
  }
}

/* ---------------------------------------------------------
   13. Game mutations
   --------------------------------------------------------- */

async function patchGame(patch, { silent = false } = {}) {
  if (!S.game) return;
  S.game = { ...S.game, ...patch };
  render();
  try {
    const data = await api(`/games/${encodeURIComponent(S.game.id)}`, { method: 'PATCH', body: patch });
    if (data.game) { S.game = { ...S.game, ...data.game }; render(); }
  } catch (err) {
    if (!silent) toast(err.message || 'Update failed');
  }
}

function cyclePeriod(dir = 1) {
  if (!S.game) return;
  const seq = periodSequence(S.game.sport);
  const idx = seq.indexOf(S.game.period);
  const next = seq[clamp((idx < 0 ? 0 : idx) + dir, 0, seq.length - 1)];
  vibrate(12);
  patchGame({ period: next });
}

function cycleDown(dir = 1) {
  if (!S.game) return;
  const idx = DOWNS.indexOf(S.game.down_state || '1ST');
  const next = DOWNS[clamp((idx < 0 ? 0 : idx) + dir, 0, DOWNS.length - 1)];
  vibrate(12);
  patchGame({ down_state: next });
}

async function endGame() {
  if (!S.game) return;
  await patchGame({ status: 'completed' }, { silent: true });
  toast('Game completed');
  go('exports');
}

/* ---------------------------------------------------------
   14. Bottom sheet
   --------------------------------------------------------- */

function openSheet() {
  if (!S.game) { toast('Select a game first'); return; }
  $('#sheet-body').innerHTML = sheetHtml();
  $('#sheet').classList.add('open');
  $('#sheet').setAttribute('aria-hidden', 'false');
  $('#sheet-scrim').classList.add('show');
}

function closeSheet() {
  $('#sheet').classList.remove('open');
  $('#sheet').setAttribute('aria-hidden', 'true');
  $('#sheet-scrim').classList.remove('show');
}

function sheetHtml() {
  const cams = [...DEFAULT_CAMERAS, ...(settings.custom_cameras || [])];
  const fps = Number(settings.timecode_fps);

  return `
    <div class="sheet-group">
      <h3>Capture &amp; camera</h3>
      <div class="seg" style="margin-bottom:8px">
        <button data-action="set-mode" data-mode="PHOTO" class="${settings.capture_mode === 'PHOTO' ? 'on' : ''}">PHOTO</button>
        <button data-action="set-mode" data-mode="VIDEO" class="${settings.capture_mode === 'VIDEO' ? 'on' : ''}">VIDEO</button>
      </div>
      <div class="seg">
        ${cams
          .map(
            (c) => `<button data-action="set-camera" data-camera="${esc(c)}" class="${settings.camera_name === c ? 'on' : ''}">${esc(c)}</button>`
          )
          .join('')}
      </div>
      <div style="display:flex;gap:6px;margin-top:8px">
        <input id="custom-cam" placeholder="Custom camera name" style="flex:1;min-height:40px;border-radius:9px;border:1px solid var(--line);background:var(--surface-2);padding:0 10px;font-size:13px;outline:none" />
        <button class="btn sm" data-action="add-camera">Add</button>
      </div>
    </div>

    <div class="sheet-group">
      <h3>Timecode &amp; sync</h3>
      <button class="btn block" data-action="auto-sync">AUTO SYNC TO DEVICE DATE/TIME</button>
      <div style="display:flex;gap:6px;margin-top:8px">
        <input id="manual-tc" placeholder="HH:MM:SS" value="${wallClock(Date.now() + Number(settings.camera_offset_ms || 0))}"
          style="flex:1;min-height:40px;border-radius:9px;border:1px solid var(--line);background:var(--surface-2);padding:0 10px;font-family:var(--mono);font-size:14px;outline:none" />
        <button class="btn sm" data-action="apply-manual-tc">Set</button>
      </div>
      <div class="nudge-row">
        <button data-action="nudge" data-ms="-1000">-1s</button>
        <button data-action="nudge" data-frames="-1">-1f</button>
        <button data-action="nudge" data-frames="1">+1f</button>
        <button data-action="nudge" data-ms="1000">+1s</button>
      </div>
      <div class="seg" style="grid-template-columns:repeat(4,1fr);margin-top:8px">
        ${FPS_OPTIONS.map(
          (f) => `<button data-action="set-fps" data-fps="${f}" class="${Math.abs(fps - f) < 0.01 ? 'on' : ''}">${f}</button>`
        ).join('')}
      </div>
      <div class="seg" style="margin-top:6px">
        <button data-action="set-df" data-df="1" class="${settings.drop_frame ? 'on' : ''}">DF</button>
        <button data-action="set-df" data-df="0" class="${!settings.drop_frame ? 'on' : ''}">NDF</button>
      </div>
    </div>

    <div class="sheet-group">
      <h3>Period</h3>
      <div class="seg">
        <button data-action="period-step" data-dir="-1">P −</button>
        <button data-action="period-step" data-dir="1">P +</button>
      </div>
    </div>

    <div class="sheet-group">
      <h3>Exports &amp; integrations</h3>
      <div class="grid2">
        <button data-action="export" data-kind="edl">RESOLVE EDL / CSV</button>
        <button data-action="export" data-kind="fcpxml">FCPXML</button>
        <button data-action="export" data-kind="tsv">PHOTO MECHANIC</button>
        <button data-action="export" data-kind="pdf">PDF SHOT SHEET</button>
      </div>
    </div>

    <div class="sheet-group">
      <h3>B-roll</h3>
      <button class="btn block" data-action="log" data-type="B-ROLL">SIDELINE / PORTRAIT</button>
    </div>

    <div class="sheet-group">
      <h3>Quick score</h3>
      <div class="seg">
        <button data-action="quick-score" data-team="A">SCORE A +</button>
        <button data-action="quick-score" data-team="B">SCORE B +</button>
      </div>
    </div>

    <div class="sheet-group">
      <button class="btn red block" data-action="end-game">END GAME</button>
    </div>
  `;
}

function nudgeTimecode({ ms = 0, frames = 0 }) {
  const fps = Number(settings.timecode_fps) || 59.94;
  const delta = Number(ms) + (Number(frames) * 1000) / fps;
  settings.camera_offset_ms = Math.round(Number(settings.camera_offset_ms || 0) + delta);
  saveSettings();
  if (S.game) patchGame({ camera_offset_ms: settings.camera_offset_ms }, { silent: true });
  refreshSheet();
  updateClocks();
}

function applyManualTc(value) {
  const m = String(value).match(/^(\d{1,2}):(\d{2}):(\d{2})$/);
  if (!m) { toast('Use HH:MM:SS'); return; }
  const target = (Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) * 1000;
  const now = new Date();
  const nowMs = ((now.getHours() * 60 + now.getMinutes()) * 60 + now.getSeconds()) * 1000 + now.getMilliseconds();
  let offset = target - nowMs;
  if (offset > 12 * 3600 * 1000) offset -= 24 * 3600 * 1000;
  if (offset < -12 * 3600 * 1000) offset += 24 * 3600 * 1000;
  settings.camera_offset_ms = Math.round(offset);
  saveSettings();
  if (S.game) patchGame({ camera_offset_ms: settings.camera_offset_ms }, { silent: true });
  refreshSheet();
  updateClocks();
  toast('Timecode synced');
}

function refreshSheet() {
  if ($('#sheet').classList.contains('open')) $('#sheet-body').innerHTML = sheetHtml();
}

/* ---------------------------------------------------------
   15. Live Receiver
   --------------------------------------------------------- */

function receiverView() {
  if (!S.game) {
    return `
      <div class="empty">
        No game selected for the receiver board.<br /><br />
        <button class="btn amber sm" data-action="nav" data-nav="games">Choose a game</button>
      </div>`;
  }

  const g = S.game;
  return `
    <div class="receiver">
      <div class="rc-bar">
        <button class="rc-icon" data-action="nav" data-nav="games" aria-label="My games">
          <svg viewBox="0 0 24 24"><rect x="3" y="3" width="13" height="13" rx="2"/><path d="M8 8h13v13H8z"/></svg>
        </button>
        <div class="rc-match">${esc(g.team_a_name)} vs ${esc(g.team_b_name)}</div>

        <div class="rc-scoreline">
          <span class="team-chip active">A</span>
          <span class="score">${Number(g.score_a) || 0}</span>
          <span class="vs">vs.</span>
          <span class="team-chip">B</span>
          <span class="score">${Number(g.score_b) || 0}</span>
        </div>

        <span class="rc-chip">${esc(g.period || '')}</span>
        ${isFootball(g.sport) && g.down_state ? `<span class="rc-chip">${esc(g.down_state)}</span>` : ''}
        <span class="rc-chip">${esc(settings.capture_mode)} · ${esc(shortCam(settings.camera_name))}</span>

        <span class="rc-spacer"></span>
        <span class="rc-tc js-tc">${tcString(Date.now())}</span>
        <span class="live-dot ${S.live ? '' : 'reconnecting'}" id="live-dot"><i></i>${S.live ? 'LIVE' : 'RECONNECTING'}</span>
      </div>

      <div class="rc-layout">
        <div class="rc-panel">
          <div class="rc-panel-head">
            <span class="rc-panel-title">Live play-by-play feed</span>
            <span class="rc-panel-sub" id="rc-updated">Last updated: just now</span>
          </div>
          <div class="rc-feed" id="rc-feed"></div>
        </div>

        <div class="rc-side">
          <div class="rc-panel">
            <div class="rc-side-label">Filters</div>
            <div class="filter-pills">
              <button data-action="rc-filter" data-filter="all" class="${S.receiverFilter === 'all' ? 'on' : ''}">All</button>
              <button data-action="rc-filter" data-filter="hero" class="${S.receiverFilter === 'hero' ? 'on' : ''}">Hero Shots</button>
              <button data-action="rc-filter" data-filter="reel" class="${S.receiverFilter === 'reel' ? 'on' : ''}">Reel Clips</button>
              <button data-action="rc-filter" data-filter="star" class="${S.receiverFilter === 'star' ? 'on' : ''}">4–5★</button>
            </div>

            <div class="rc-divider"></div>
            <div class="rc-side-label">Stats</div>
            <div class="counters" id="rc-counters"></div>

            <div class="rc-divider"></div>
            <div class="rc-side-label">Audio</div>
            <div class="audio-row">
              <span>Chime on 5★</span>
              <button class="switch ${settings.sound ? 'on' : ''}" data-action="toggle-sound" aria-label="Toggle chime"><i></i></button>
            </div>

            <div class="rc-divider"></div>
            <div class="rc-side-label">Exports</div>
            <div class="export-stack">
              <button data-action="export" data-kind="edl">RESOLVE EDL / CSV</button>
              <button data-action="export" data-kind="fcpxml">FCPXML</button>
              <button data-action="export" data-kind="tsv">PHOTO MECHANIC</button>
              <button data-action="export" data-kind="pdf">PDF SHOT SHEET</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

function actionClass(ev) {
  const a = String(ev.action_type || '').toUpperCase();
  if (a.includes('HERO') || a.includes('BIG PLAY')) return 'a-hero';
  if (a.includes('REEL') || a.includes('GOOD TAKE')) return 'a-reel';
  if (a.includes('SCORE')) return 'a-score';
  if (a.includes('INT') || a.includes('PICK')) return 'a-int';
  if (a.includes('CHECK') || a.includes('BLUR')) return 'a-int';
  if (ev.subject_tag && ev.subject_tag !== 'PLAYER') return 'a-subject';
  return 'a-neutral';
}

function filteredEvents() {
  const list = [...S.events].sort((a, b) => b.epoch_ms - a.epoch_ms);
  switch (S.receiverFilter) {
    case 'hero': return list.filter((e) => String(e.action_type).includes('HERO'));
    case 'reel': return list.filter((e) => String(e.action_type).includes('REEL'));
    case 'star': return list.filter((e) => Number(e.rating) >= 4);
    default: return list;
  }
}

function renderReceiverFeed() {
  const feed = $('#rc-feed');
  if (!feed) return;

  const list = filteredEvents();
  if (!list.length) {
    feed.innerHTML = `<div class="empty">Waiting for the first tag…</div>`;
  } else {
    feed.innerHTML = list
      .map((e) => {
        const subject = e.jersey_number ? `#${e.jersey_number}` : (e.subject_tag || 'PLAYER');
        return `
        <div class="feed-row ${actionClass(e)} ${S.newRowIds.has(e.id) ? 'new' : ''}">
          <span class="feed-tc">${esc(e.timecode_hmsf || '')}</span>
          <span class="feed-sep">·</span>
          <span class="feed-jersey">${esc(subject)}</span>
          <span class="feed-sep">·</span>
          <span class="feed-action">${esc(e.action_type)}</span>
          <span class="feed-sep">·</span>
          <span class="feed-star">${Number(e.rating) || 0}★</span>
          <button class="feed-copy" data-action="copy-tc" data-tc="${esc(e.timecode_hmsf || '')}">
            <svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/></svg>
            Copy TC
          </button>
        </div>`;
      })
      .join('');
  }

  const updated = $('#rc-updated');
  if (updated) {
    updated.textContent = `Last updated: ${new Date().toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' })}`;
  }

  const counters = $('#rc-counters');
  if (counters) {
    const all = S.events;
    counters.innerHTML = `
      <div class="counter"><b>${all.length}</b><span>Total</span></div>
      <div class="counter"><b>${all.filter((e) => String(e.action_type).includes('HERO')).length}</b><span>Hero</span></div>
      <div class="counter"><b>${all.filter((e) => String(e.action_type).includes('REEL')).length}</b><span>Reel</span></div>
    `;
  }
}

function setLive(isLive) {
  S.live = isLive;
  const dot = $('#live-dot');
  if (!dot) return;
  dot.classList.toggle('reconnecting', !isLive);
  dot.innerHTML = `<i></i>${isLive ? 'LIVE' : 'RECONNECTING'}`;
}

function startPolling() {
  stopPolling();
  if (!S.game) return;
  S.pollTimer = setInterval(pollOnce, document.hidden ? POLL_MS_HIDDEN : POLL_MS);
  pollOnce();
}

function stopPolling() {
  if (S.pollTimer) clearInterval(S.pollTimer);
  S.pollTimer = null;
}

async function pollOnce() {
  if (!S.game || S.view !== 'receiver') return;
  try {
    const data = await api(`/games/${encodeURIComponent(S.game.id)}/events?after=${S.lastEpoch}`);
    setLive(true);

    if (data.game) {
      const prevScore = `${S.game.score_a}-${S.game.score_b}`;
      S.game = { ...S.game, ...data.game };
      if (`${S.game.score_a}-${S.game.score_b}` !== prevScore) {
        const bar = $('.rc-score');
        if (bar) bar.textContent = `${Number(S.game.score_a) || 0} – ${Number(S.game.score_b) || 0}`;
      }
    }

    const incoming = data.events || [];
    if (incoming.length) {
      for (const ev of incoming) {
        if (!S.events.some((e) => e.id === ev.id)) S.events.push(ev);
        S.newRowIds.add(ev.id);
        S.lastEpoch = Math.max(S.lastEpoch, Number(ev.epoch_ms) || 0);
        if (settings.sound && (String(ev.action_type).includes('HERO') || Number(ev.rating) >= 5)) chime();
      }
      renderReceiverFeed();
      setTimeout(() => {
        S.newRowIds.clear();
        $$('.feed-row.new').forEach((el) => el.classList.remove('new'));
      }, 1600);
    }
  } catch {
    setLive(false);
  }
}

let audioCtx = null;
function chime() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.12, audioCtx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.35);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.36);
  } catch { /* audio blocked */ }
}

/* ---------------------------------------------------------
   16. View — Global report
   --------------------------------------------------------- */

function reportView() {
  return `
    <div class="field-row">
      <div class="field">
        <label>Sport</label>
        <select id="rf-sport">
          <option value="">All sports</option>
          ${SPORTS.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}
        </select>
      </div>
      <div class="field">
        <label>Action</label>
        <select id="rf-action">
          <option value="">All actions</option>
          ${['HERO SHOT', 'REEL CLIP', 'SCORE', 'BIG PLAY', 'INT / PICK', 'GOOD TAKE', 'MARK TIMESTAMP', 'B-ROLL']
            .map((a) => `<option value="${esc(a)}">${esc(a)}</option>`)
            .join('')}
        </select>
      </div>
    </div>
    <div class="field-row">
      <div class="field">
        <label>Subject</label>
        <select id="rf-subject">
          <option value="">All subjects</option>
          ${['PLAYER', ...SUBJECT_TAGS].map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}
        </select>
      </div>
      <div class="field">
        <label>Min rating</label>
        <select id="rf-rating">
          <option value="">Any</option>
          ${[1, 2, 3, 4, 5].map((n) => `<option value="${n}">${n} ★+</option>`).join('')}
        </select>
      </div>
    </div>
    <div class="field-row">
      <div class="field">
        <label>Camera</label>
        <input id="rf-camera" placeholder="Any camera" />
      </div>
      <div class="field">
        <label>Mode</label>
        <select id="rf-mode">
          <option value="">Any</option>
          <option value="PHOTO">PHOTO</option>
          <option value="VIDEO">VIDEO</option>
        </select>
      </div>
    </div>

    <div class="grid2" style="margin-bottom:12px">
      <button data-action="report-apply">Apply filters</button>
      <button data-action="export" data-kind="master">MASTER CSV</button>
    </div>

    <div id="report-body"><div class="empty">Loading…</div></div>

    <div class="section-label">Danger zone</div>
    <button class="btn red block" data-action="reset-all">WIPE ALL GAMES &amp; EVENTS</button>
  `;
}

async function refreshReport() {
  const host = $('#report-body');
  if (!host) return;

  const params = new URLSearchParams();
  const sport = $('#rf-sport')?.value;
  const action = $('#rf-action')?.value;
  const subject = $('#rf-subject')?.value;
  const rating = $('#rf-rating')?.value;
  const camera = $('#rf-camera')?.value?.trim();
  const mode = $('#rf-mode')?.value;

  if (sport) params.set('sport', sport);
  if (action) params.set('action_type', action);
  if (subject) params.set('subject_tag', subject);
  if (rating) params.set('min_rating', rating);
  if (camera) params.set('camera_name', camera);
  if (mode) params.set('capture_mode', mode);

  try {
    const data = await api(`/global-report?${params.toString()}`);
    S.reportEvents = data.events || [];
    const stats = data.stats || {};

    if (!S.reportEvents.length) {
      host.innerHTML = `<div class="empty">No events match these filters.</div>`;
      return;
    }

    host.innerHTML = `
      <div class="counters" style="margin-bottom:10px">
        <div class="counter"><b>${stats.total || 0}</b><span>Total</span></div>
        <div class="counter"><b>${stats.hero_shots || 0}</b><span>Hero</span></div>
        <div class="counter"><b>${stats.reel_clips || 0}</b><span>Reel</span></div>
      </div>
      <div class="table-wrap">
        <table class="data">
          <thead>
            <tr><th>TC</th><th>Wall</th><th>Game</th><th>Action</th><th>#</th><th>Player</th><th>★</th><th>Cam</th></tr>
          </thead>
          <tbody>
            ${S.reportEvents
              .slice(0, 500)
              .map(
                (e) => `<tr>
                  <td class="num">${esc(e.timecode_hmsf || '')}</td>
                  <td class="num">${esc(e.wall_time_display || '')}</td>
                  <td>${esc(e.game_title || '')}</td>
                  <td>${esc(e.action_type || '')}</td>
                  <td class="num">${esc(e.jersey_number || '')}</td>
                  <td>${esc(e.player_name || '')}</td>
                  <td class="num">${Number(e.rating) || 0}</td>
                  <td>${esc(e.camera_name || '')}</td>
                </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
      <div class="status-line" style="margin-top:8px">Showing ${Math.min(500, S.reportEvents.length)} of ${S.reportEvents.length}</div>
    `;
  } catch (err) {
    host.innerHTML = `<div class="empty">${esc(err.message)}</div>`;
  }
}

/* ---------------------------------------------------------
   17. View — Rosters
   --------------------------------------------------------- */

function rostersView() {
  return `
    <div id="roster-list">
      ${
        S.rosters.length
          ? S.rosters
              .map(
                (r) => `
        <div class="game-card">
          <div class="gc-top">
            <div class="gc-title">${esc(r.team_name)}</div>
            <div class="gc-badge">${(r.players || []).length} players</div>
          </div>
          <div class="gc-mid">${esc(r.sport)}</div>
          <div class="gc-bot">
            <span>${esc((r.players || []).slice(0, 4).map((p) => `#${p.jersey} ${p.name}`).join(' · ') || 'Empty roster')}</span>
          </div>
          <button class="gc-del" data-action="delete-roster" data-id="${esc(r.id)}">Delete</button>
        </div>`
              )
              .join('')
          : `<div class="empty">No rosters saved yet.</div>`
      }
    </div>
    <div class="section-label">New roster</div>
    <div class="field">
      <label>Team name</label>
      <input id="rs-name" placeholder="TCU Horned Frogs" />
    </div>
    <div class="field">
      <label>Sport</label>
      <select id="rs-sport">${SPORTS.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}</select>
    </div>
    <div class="field">
      <label>Players — one per line: jersey, name, position</label>
      <textarea id="rs-players" placeholder="15, Max Duggan, QB&#10;22, Kendre Miller, RB&#10;4, Quentin Johnston, WR"></textarea>
    </div>
    <button class="btn amber block" data-action="save-roster">Save roster</button>
  `;
}

function parseRosterText(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split(/\s*[,;\t]\s*/);
      return {
        jersey: (parts[0] || '').replace(/^#/, '').trim(),
        name: (parts[1] || '').trim(),
        position: (parts[2] || '').trim(),
      };
    })
    .filter((p) => p.jersey || p.name);
}

async function saveRosterFromForm() {
  const team_name = $('#rs-name')?.value?.trim();
  const sport = $('#rs-sport')?.value || 'Football';
  const players = parseRosterText($('#rs-players')?.value);

  if (!team_name) { toast('Team name required'); return; }
  if (!players.length) { toast('Add at least one player'); return; }

  try {
    await api('/rosters', { method: 'POST', body: { team_name, sport, players } });
    await loadRosters();
    toast('Roster saved');
    render();
  } catch (err) {
    toast(err.message || 'Save failed');
  }
}

/* ---------------------------------------------------------
   18. View — Cameras & Sync
   --------------------------------------------------------- */

function camerasView() {
  const cams = [...DEFAULT_CAMERAS, ...(settings.custom_cameras || [])];
  return `
    <div class="card" style="margin-bottom:12px">
      <div class="section-label" style="margin-top:0">Active camera</div>
      <div class="seg">
        ${cams
          .map(
            (c) => `<button data-action="set-camera" data-camera="${esc(c)}" class="${settings.camera_name === c ? 'on' : ''}">${esc(c)}</button>`
          )
          .join('')}
      </div>
      <div style="display:flex;gap:6px;margin-top:10px">
        <input id="custom-cam" placeholder="Custom camera" style="flex:1;min-height:42px;border-radius:9px;border:1px solid var(--line);background:var(--surface);padding:0 10px;font-size:13px;outline:none" />
        <button class="btn sm" data-action="add-camera">Add</button>
      </div>
    </div>

    <div class="card" style="margin-bottom:12px">
      <div class="section-label" style="margin-top:0">Capture mode</div>
      <div class="seg">
        <button data-action="set-mode" data-mode="PHOTO" class="${settings.capture_mode === 'PHOTO' ? 'on' : ''}">PHOTO</button>
        <button data-action="set-mode" data-mode="VIDEO" class="${settings.capture_mode === 'VIDEO' ? 'on' : ''}">VIDEO</button>
      </div>
    </div>

    <div class="card" style="margin-bottom:12px">
      <div class="section-label" style="margin-top:0">Timecode</div>
      <div class="tc-line" style="margin-bottom:10px">
        <span class="tc js-tc">${tcString(Date.now())}</span>
        <span class="badge">${settings.timecode_fps}${settings.drop_frame ? ' DF' : ' NDF'}</span>
      </div>
      <button class="btn block" data-action="auto-sync">AUTO SYNC TO DEVICE DATE/TIME</button>
      <div class="nudge-row">
        <button data-action="nudge" data-ms="-1000">-1s</button>
        <button data-action="nudge" data-frames="-1">-1f</button>
        <button data-action="nudge" data-frames="1">+1f</button>
        <button data-action="nudge" data-ms="1000">+1s</button>
      </div>
      <div class="status-line" style="margin-top:8px">Offset ${Number(settings.camera_offset_ms) || 0} ms</div>
      <div class="seg" style="grid-template-columns:repeat(4,1fr);margin-top:8px">
        ${FPS_OPTIONS.map(
          (f) => `<button data-action="set-fps" data-fps="${f}" class="${Math.abs(Number(settings.timecode_fps) - f) < 0.01 ? 'on' : ''}">${f}</button>`
        ).join('')}
      </div>
      <div class="seg" style="margin-top:6px">
        <button data-action="set-df" data-df="1" class="${settings.drop_frame ? 'on' : ''}">DROP FRAME</button>
        <button data-action="set-df" data-df="0" class="${!settings.drop_frame ? 'on' : ''}">NON-DROP</button>
      </div>
    </div>

    <div class="card">
      <div class="section-label" style="margin-top:0">Device</div>
      <div class="seg">
        <button data-action="toggle-wake" class="${settings.wake_lock ? 'on' : ''}">${settings.wake_lock ? 'WAKE LOCK ON' : 'WAKE LOCK OFF'}</button>
      </div>
      <div class="status-line" style="margin-top:10px">${navigator.onLine ? 'Online' : 'Offline — events queue locally'}</div>
    </div>
  `;
}

/* ---------------------------------------------------------
   19. View — Exports
   --------------------------------------------------------- */

function exportsView() {
  const g = S.game;
  return `
    <div class="card" style="margin-bottom:12px">
      <div class="gc-title">${g ? esc(g.team_a_name) + ' vs ' + esc(g.team_b_name) : 'No game selected'}</div>
      <div class="gc-mid" style="margin-top:4px">
        ${g ? `${esc(g.sport)} · ${esc(formatDate(g.start_datetime))} · ${S.events.length} events` : 'Open a game to export its markers.'}
      </div>
    </div>

    <div class="section-label">This game</div>
    <div class="grid2">
      <button data-action="export" data-kind="edl">RESOLVE EDL</button>
      <button data-action="export" data-kind="csv">RESOLVE CSV</button>
      <button data-action="export" data-kind="fcpxml">FCPXML</button>
      <button data-action="export" data-kind="tsv">PHOTO MECHANIC</button>
      <button data-action="export" data-kind="pdf">PDF SHOT SHEET</button>
      <button data-action="export" data-kind="json">RAW JSON</button>
    </div>

    <div class="section-label">Everything</div>
    <div class="grid2">
      <button data-action="export" data-kind="master">MASTER CSV</button>
      <button data-action="nav" data-nav="report">GLOBAL REPORT</button>
    </div>

    <div class="section-label">Legend</div>
    <div class="card">
      <div class="gc-mid" style="line-height:1.9">
        <span style="color:#a9e7bb">● Green</span> — REEL CLIP / GOOD TAKE<br />
        <span style="color:#f0c778">● Yellow</span> — HERO SHOT / BIG PLAY<br />
        <span style="color:#9dc0ff">● Blue</span> — SCORE / INT / PICK<br />
        <span style="color:#ffb3b3">● Red</span> — CHECK / BLUR<br />
        <span style="color:#e0c1ff">● Purple</span> — COACH / CROWD / SPIRIT
      </div>
    </div>
  `;
}

/* ---------------------------------------------------------
   20. Export builders
   --------------------------------------------------------- */

function resolveColor(ev) {
  const a = String(ev.action_type || '').toUpperCase();
  if (a.includes('REEL') || a.includes('GOOD TAKE')) return 'ResolveColorGreen';
  if (a.includes('HERO') || a.includes('BIG PLAY')) return 'ResolveColorYellow';
  if (a.includes('SCORE') || a.includes('INT') || a.includes('PICK')) return 'ResolveColorBlue';
  if (a.includes('CHECK') || a.includes('BLUR')) return 'ResolveColorRed';
  if (ev.subject_tag && ev.subject_tag !== 'PLAYER') return 'ResolveColorPurple';
  return 'ResolveColorCyan';
}

function gameFps() {
  return Number(S.game?.timecode_fps) || Number(settings.timecode_fps) || 59.94;
}
function gameDf() {
  return S.game ? !!Number(S.game.drop_frame) : !!settings.drop_frame;
}

function sortedEvents() {
  return [...S.events].sort((a, b) => Number(a.epoch_ms) - Number(b.epoch_ms));
}

function buildEdl() {
  const fps = gameFps();
  const df = gameDf();
  const g = S.game || {};
  const lines = [
    `TITLE: ${g.title || 'MST Data'}`,
    `FCM: ${df ? 'DROP FRAME' : 'NON-DROP FRAME'}`,
    '',
  ];

  sortedEvents().forEach((ev, i) => {
    const durFrames = Number(ev.duration_frames) || Math.round(fps);
    const srcIn = String(ev.timecode_hmsf || '00:00:00:00').replace(';', ':');
    const srcOut = addFramesToTc(srcIn, durFrames, fps, df).replace(';', ':');
    const recIn = addFramesToTc('01:00:00:00', i * durFrames, fps, df).replace(';', ':');
    const recOut = addFramesToTc(recIn, durFrames, fps, df).replace(';', ':');
    const label = `${ev.action_type}${ev.jersey_number ? ' #' + ev.jersey_number : ''}`;

    lines.push(
      `${String(i + 1).padStart(3, '0')}  AX       V     C        ${srcIn} ${srcOut} ${recIn} ${recOut}`
    );
    lines.push(`* FROM CLIP NAME: ${label}`);
    lines.push(`|C:${resolveColor(ev)} |M:${label} |D:${durFrames}`);
    lines.push('');
  });

  return lines.join('\n');
}

function buildResolveCsv() {
  const rows = [['Marker Name', 'In', 'Out', 'Duration', 'Color', 'Notes']];
  const fps = gameFps();
  const df = gameDf();

  sortedEvents().forEach((ev) => {
    const durFrames = Number(ev.duration_frames) || Math.round(fps);
    const inTc = String(ev.timecode_hmsf || '00:00:00:00');
    const outTc = addFramesToTc(inTc, durFrames, fps, df);
    rows.push([
      `${ev.action_type}${ev.jersey_number ? ' #' + ev.jersey_number : ''}`,
      inTc,
      outTc,
      String(durFrames),
      resolveColor(ev).replace('ResolveColor', ''),
      [ev.player_name, ev.subject_tag, `${ev.rating}★`, ev.camera_name, ev.wall_time_display]
        .filter(Boolean)
        .join(' | '),
    ]);
  });

  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
}

function csvCell(v) {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function frameDurationRational(fps) {
  if (Math.abs(fps - 23.976) < 0.01) return '1001/24000s';
  if (Math.abs(fps - 29.97) < 0.01) return '1001/30000s';
  if (Math.abs(fps - 59.94) < 0.01) return '1001/60000s';
  return `1/${Math.round(fps)}s`;
}

function fpsNumDen(fps) {
  if (Math.abs(fps - 23.976) < 0.01) return [1001, 24000];
  if (Math.abs(fps - 29.97) < 0.01) return [1001, 30000];
  if (Math.abs(fps - 59.94) < 0.01) return [1001, 60000];
  return [1, Math.round(fps)];
}

function buildFcpxml() {
  const fps = gameFps();
  const df = gameDf();
  const g = S.game || {};
  const [num, den] = fpsNumDen(fps);
  const frameDur = frameDurationRational(fps);
  const events = sortedEvents();

  const totalFrames = events.length
    ? tcToFrames(events[events.length - 1].timecode_hmsf || '00:00:00:00', fps, df) + Math.round(fps * 10)
    : Math.round(fps * 60);

  const markers = events
    .map((ev) => {
      const f = tcToFrames(ev.timecode_hmsf || '00:00:00:00', fps, df);
      const dur = Number(ev.duration_frames) || 1;
      const label = xmlEsc(`${ev.action_type}${ev.jersey_number ? ' #' + ev.jersey_number : ''}${ev.player_name ? ' — ' + ev.player_name : ''}`);
      return `            <marker start="${f * num}/${den}s" duration="${dur * num}/${den}s" value="${label}"/>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE fcpxml>
<fcpxml version="1.10">
  <resources>
    <format id="r1" name="FFVideoFormat_${Math.round(fps)}p" frameDuration="${frameDur}" width="1920" height="1080" colorSpace="1-1-1 (Rec. 709)"/>
    <asset id="r2" name="${xmlEsc(g.title || 'MST Data')}" start="0s" duration="${totalFrames * num}/${den}s" hasVideo="1" format="r1" videoSources="1"/>
  </resources>
  <library>
    <event name="${xmlEsc(g.title || 'MST Data')}">
      <project name="${xmlEsc(g.title || 'MST Data')} — Markers">
        <sequence format="r1" duration="${totalFrames * num}/${den}s" tcStart="0s" tcFormat="${df ? 'DF' : 'NDF'}">
          <spine>
            <asset-clip ref="r2" offset="0s" duration="${totalFrames * num}/${den}s" name="${xmlEsc(g.title || 'MST Data')}" tcFormat="${df ? 'DF' : 'NDF'}">
${markers}
            </asset-clip>
          </spine>
        </sequence>
      </project>
    </event>
  </library>
</fcpxml>
`;
}

function xmlEsc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildTsv() {
  const head = ['Date', 'Wall Time', 'Jersey #', 'Player Name', 'Subject Tag', 'Action', 'Rating', 'Camera', 'Mode'];
  const rows = [head];
  sortedEvents().forEach((ev) => {
    rows.push([
      (ev.event_iso || '').slice(0, 10),
      ev.wall_time_display || '',
      ev.jersey_number || '',
      ev.player_name || '',
      ev.subject_tag || '',
      ev.action_type || '',
      String(ev.rating ?? ''),
      ev.camera_name || '',
      ev.capture_mode || '',
    ]);
  });
  return rows.map((r) => r.map((c) => String(c ?? '').replace(/\t/g, ' ')).join('\t')).join('\r\n');
}

async function buildMasterCsv() {
  const data = await api('/global-report');
  const head = [
    'Game ID', 'Game', 'Sport', 'Date', 'Wall Time', 'Timecode', 'Team', 'Jersey #',
    'Player Name', 'Subject Tag', 'Action', 'Rating', 'Camera', 'Mode', 'Points', 'Period', 'Down', 'Note',
  ];
  const rows = [head];
  (data.events || []).forEach((e) => {
    rows.push([
      e.game_id, e.game_title || '', e.sport, (e.event_iso || '').slice(0, 10), e.wall_time_display,
      e.timecode_hmsf, e.team, e.jersey_number || '', e.player_name || '', e.subject_tag,
      e.action_type, e.rating, e.camera_name, e.capture_mode, e.points_delta, e.period,
      e.down_state || '', e.note || '',
    ]);
  });
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
}

function buildPrintSheet() {
  const g = S.game || {};
  const events = sortedEvents();
  const rows = events
    .map(
      (e) => `<tr>
        <td>${esc(e.timecode_hmsf || '')}</td>
        <td>${esc(e.wall_time_display || '')}</td>
        <td>${esc(e.action_type || '')}</td>
        <td>${esc(e.jersey_number || '')}</td>
        <td>${esc(e.player_name || '')}</td>
        <td>${esc(e.subject_tag || '')}</td>
        <td>${Number(e.rating) || 0}</td>
        <td>${esc(e.camera_name || '')}</td>
        <td>${esc(e.capture_mode || '')}</td>
      </tr>`
    )
    .join('');

  return `
    <h1>${esc(g.title || 'MST Data')}</h1>
    <div class="pmeta">
      ${esc(g.sport || '')} · ${esc(formatDate(g.start_datetime))} ${esc(formatTime(g.start_datetime))}
      · ${esc(g.location || '')}<br />
      ${esc(g.team_a_name || '')} ${Number(g.score_a) || 0} — ${Number(g.score_b) || 0} ${esc(g.team_b_name || '')}
      · ${events.length} events · ${esc(String(gameFps()))} fps ${gameDf() ? 'DF' : 'NDF'}
    </div>
    <table>
      <thead>
        <tr><th>TC</th><th>Wall</th><th>Action</th><th>#</th><th>Player</th><th>Subject</th><th>★</th><th>Camera</th><th>Mode</th></tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
  `;
}

async function runExport(kind) {
  if (!S.game && kind !== 'master') { toast('Open a game first'); return; }
  const base = slug(S.game?.title || 'mst-data');

  try {
    switch (kind) {
      case 'edl':
        download(`${base}.edl`, buildEdl(), 'text/plain;charset=utf-8');
        break;
      case 'csv':
        download(`${base}-markers.csv`, buildResolveCsv(), 'text/csv;charset=utf-8');
        break;
      case 'fcpxml':
        download(`${base}.fcpxml`, buildFcpxml(), 'application/xml;charset=utf-8');
        break;
      case 'tsv':
        download(`${base}-photomechanic.tsv`, buildTsv(), 'text/tab-separated-values;charset=utf-8');
        break;
      case 'json':
        download(`${base}.json`, JSON.stringify({ game: S.game, events: sortedEvents() }, null, 2), 'application/json');
        break;
      case 'master': {
        const csv = await buildMasterCsv();
        download(`mst-master-${new Date().toISOString().slice(0, 10)}.csv`, csv, 'text/csv;charset=utf-8');
        break;
      }
      case 'pdf':
        $('#print').innerHTML = buildPrintSheet();
        setTimeout(() => window.print(), 60);
        break;
      default:
        toast('Unknown export');
        return;
    }
    toast('Export ready');
  } catch (err) {
    toast(err.message || 'Export failed');
  }
}

/* ---------------------------------------------------------
   21. Wake lock
   --------------------------------------------------------- */

async function toggleWakeLock(force) {
  const want = force !== undefined ? force : !settings.wake_lock;
  settings.wake_lock = want;
  saveSettings();

  try {
    if (want && 'wakeLock' in navigator) {
      S.wakeLockSentinel = await navigator.wakeLock.request('screen');
      S.wakeLockSentinel.addEventListener('release', () => { S.wakeLockSentinel = null; });
      toast('Screen wake lock on');
    } else if (S.wakeLockSentinel) {
      await S.wakeLockSentinel.release();
      S.wakeLockSentinel = null;
      toast('Screen wake lock off');
    }
  } catch {
    toast('Wake lock unavailable');
  }
  if (S.view === 'cameras') render();
}

/* ---------------------------------------------------------
   22. Clock ticker
   --------------------------------------------------------- */

function updateClocks() {
  const tc = tcString(Date.now());
  $$('.js-tc').forEach((el) => { el.textContent = tc; });
}

/* ---------------------------------------------------------
   23. Global event wiring
   --------------------------------------------------------- */

function openDrawer() {
  $('#drawer').classList.add('open');
  $('#drawer').setAttribute('aria-hidden', 'false');
  $('#scrim').classList.add('show');
}

function closeDrawer() {
  $('#drawer').classList.remove('open');
  $('#drawer').setAttribute('aria-hidden', 'true');
  $('#scrim').classList.remove('show');
}

function renderQueueState() {
  const el = $('#queue-state');
  if (el) el.textContent = queue.length ? `${queue.length} queued` : 'Queue empty';
  const sync = $('#sync-state');
  if (sync) {
    sync.textContent = navigator.onLine ? 'Online' : 'Offline';
    sync.classList.toggle('offline', !navigator.onLine);
  }
}

let pressTimer = null;
let longPressed = false;
let cardPressTimer = null;
let cardLongPressed = false;

function bindGlobal() {
  document.addEventListener('click', onClick, true);

  document.addEventListener('pointerdown', (e) => {
    // Long-press the period pill to step back.
    const periodBtn = e.target.closest('[data-action="cycle-period"]');
    if (periodBtn) {
      longPressed = false;
      pressTimer = setTimeout(() => {
        longPressed = true;
        cyclePeriod(-1);
      }, 550);
    }

    // Long-press a game card to reveal delete (keeps the archive chrome-free).
    const card = e.target.closest('[data-action="open-game"]');
    if (card) {
      cardLongPressed = false;
      cardPressTimer = setTimeout(() => {
        cardLongPressed = true;
        vibrate(25);
        askDeleteGame(card.dataset.id);
      }, 600);
    }
  });

  ['pointerup', 'pointercancel', 'pointerleave'].forEach((evt) =>
    document.addEventListener(evt, () => {
      if (pressTimer) clearTimeout(pressTimer);
      if (cardPressTimer) clearTimeout(cardPressTimer);
      pressTimer = null;
      cardPressTimer = null;
    })
  );

  document.addEventListener('input', (e) => {
    if (e.target.id === 'jersey-range') {
      S.jersey = Number(e.target.value);
      updateJerseyUi();
    }
    if (e.target.id === 'drawer-filter') {
      const q = e.target.value.toLowerCase();
      $$('#drawer-nav .nav-row').forEach((row) => {
        row.hidden = q && !row.textContent.toLowerCase().includes(q);
      });
    }
  });

  document.addEventListener('submit', (e) => {
    if (e.target.id === 'newgame-form') {
      e.preventDefault();
      submitNewGame(e.target).catch((err) => toast(err.message || 'Create failed'));
    }
  });

  window.addEventListener('online', () => { renderQueueState(); flushQueue(); });
  window.addEventListener('offline', renderQueueState);

  document.addEventListener('visibilitychange', () => {
    if (S.view === 'receiver') startPolling();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeSheet(); closeDrawer(); closeModal(); }
  });
}

async function onClick(e) {
  const navRow = e.target.closest('[data-nav]');
  if (navRow && navRow.dataset.nav) {
    closeDrawer();
    if (navRow.dataset.nav === 'tracker' && !S.game) { go('games'); return; }
    go(navRow.dataset.nav);
    return;
  }

  const el = e.target.closest('[data-action]');
  if (!el) return;
  const action = el.dataset.action;

  switch (action) {
    case 'open-drawer': openDrawer(); break;
    case 'close-drawer': closeDrawer(); break;
    case 'open-sheet': openSheet(); break;
    case 'close-sheet': closeSheet(); break;
    case 'new-game': go('newgame'); break;

    case 'open-game': {
      if (cardLongPressed) { cardLongPressed = false; break; }
      const id = el.dataset.id;
      try {
        await loadGame(id);
        go(S.view === 'receiver' ? 'receiver' : 'tracker');
      } catch (err) {
        toast(err.message || 'Could not open game');
      }
      break;
    }

    case 'delete-game':
      askDeleteGame(el.dataset.id);
      break;

    case 'set-team': S.team = el.dataset.team; render(); break;
    case 'set-rating': S.rating = Number(el.dataset.rating); vibrate(8); render(); break;
    case 'set-subject': {
      const tag = el.dataset.subject;
      S.subject = S.subject === tag ? 'PLAYER' : tag;
      vibrate(8);
      render();
      break;
    }

    case 'cycle-period':
      if (longPressed) { longPressed = false; break; }
      cyclePeriod(1);
      break;

    case 'cycle-down': cycleDown(1); break;
    case 'period-step': cyclePeriod(Number(el.dataset.dir)); refreshSheet(); break;

    case 'log':
      closeSheet();
      await logEvent(el.dataset.type);
      break;

    case 'undo': await undoLast(); break;

    case 'quick-score': {
      const team = el.dataset.team;
      const prev = S.team;
      S.team = team;
      closeSheet();
      await logEvent('SCORE');
      S.team = prev;
      break;
    }

    case 'set-mode':
      settings.capture_mode = el.dataset.mode;
      saveSettings();
      if (S.game) patchGame({ capture_mode: settings.capture_mode }, { silent: true });
      refreshSheet();
      render();
      break;

    case 'set-camera':
      settings.camera_name = el.dataset.camera;
      saveSettings();
      if (S.game) patchGame({ camera_name: settings.camera_name }, { silent: true });
      refreshSheet();
      render();
      break;

    case 'add-camera': {
      const input = $('#custom-cam');
      const name = input?.value?.trim();
      if (!name) { toast('Enter a camera name'); break; }
      settings.custom_cameras = Array.from(new Set([...(settings.custom_cameras || []), name]));
      settings.camera_name = name;
      saveSettings();
      if (S.game) patchGame({ camera_name: name }, { silent: true });
      toast('Camera added');
      refreshSheet();
      render();
      break;
    }

    case 'auto-sync':
      settings.camera_offset_ms = 0;
      saveSettings();
      if (S.game) patchGame({ camera_offset_ms: 0 }, { silent: true });
      updateClocks();
      refreshSheet();
      toast('Synced to device clock');
      break;

    case 'apply-manual-tc':
      applyManualTc($('#manual-tc')?.value);
      break;

    case 'nudge':
      nudgeTimecode({ ms: Number(el.dataset.ms || 0), frames: Number(el.dataset.frames || 0) });
      break;

    case 'set-fps': {
      settings.timecode_fps = Number(el.dataset.fps);
      if (!isDropFrameRate(settings.timecode_fps)) settings.drop_frame = 0;
      saveSettings();
      if (S.game) patchGame({ timecode_fps: settings.timecode_fps, drop_frame: settings.drop_frame }, { silent: true });
      updateClocks();
      refreshSheet();
      render();
      break;
    }

    case 'set-df':
      settings.drop_frame = Number(el.dataset.df);
      saveSettings();
      if (S.game) patchGame({ drop_frame: settings.drop_frame }, { silent: true });
      updateClocks();
      refreshSheet();
      render();
      break;

    case 'toggle-wake': await toggleWakeLock(); break;
    case 'toggle-sound':
      settings.sound = !settings.sound;
      saveSettings();
      render();
      break;

    case 'export': await runExport(el.dataset.kind); break;

    case 'end-game':
      closeSheet();
      confirmModal({
        title: 'End this game?',
        body: 'The game is marked completed and moves to Past. You can still export everything afterwards.',
        confirmLabel: 'End game',
        danger: true,
        onConfirm: endGame,
      });
      break;

    case 'rc-filter':
      S.receiverFilter = el.dataset.filter;
      render();
      break;

    case 'copy-tc': {
      const tc = el.dataset.tc || '';
      try {
        await navigator.clipboard.writeText(tc);
        toast(`Copied ${tc}`);
      } catch {
        toast(tc);
      }
      break;
    }

    case 'report-apply': await refreshReport(); break;

    case 'reset-all': {
      confirmModal({
        title: 'Step 1 of 2 — wipe everything?',
        body: 'Every game and every event will be permanently deleted. Rosters are kept.',
        confirmLabel: 'Continue',
        danger: true,
        onConfirm: () =>
          confirmModal({
            title: 'Step 2 of 2 — final confirmation',
            body: 'This is irreversible. All games and events will be gone.',
            confirmLabel: 'Wipe all data',
            danger: true,
            onConfirm: async () => {
              const data = await api('/global-report/reset?confirm=WIPE_ALL_DATA', { method: 'DELETE' });
              S.game = null;
              S.events = [];
              saveJson(LS.gameId, null);
              toast(`Deleted ${data.deleted_games} games, ${data.deleted_events} events`);
              go('games');
            },
          }),
      });
      break;
    }

    case 'save-roster': await saveRosterFromForm(); break;

    case 'delete-roster': {
      const id = el.dataset.id;
      confirmModal({
        title: 'Delete roster?',
        body: 'Games already using this roster keep their logged events.',
        confirmLabel: 'Delete',
        danger: true,
        onConfirm: async () => {
          await api(`/rosters/${encodeURIComponent(id)}`, { method: 'DELETE' });
          await loadRosters();
          toast('Roster deleted');
          render();
        },
      });
      break;
    }

    case 'build-roster':
      go('rosters');
      break;

    case 'modal-cancel': closeModal(); break;

    default: break;
  }
}

/* ---------------------------------------------------------
   24. Boot
   --------------------------------------------------------- */

async function boot() {
  S.view = resolveInitialView();

  bindGlobal();
  renderQueueState();

  await loadRosters();
  await restoreGame();

  render();
  updateClocks();
  setInterval(updateClocks, 1000 / 24);

  flushQueue();
  setInterval(flushQueue, 12000);

  if (settings.wake_lock) toggleWakeLock(true);

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    });
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
