/* =========================================================
   MST Live — Live Tracker / Receiver PWA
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

const DOWNS = ['1ST', '2ND', '3RD', '4TH'];

const POLL_MS = 1500;
const POLL_MS_HIDDEN = 5000;

/* ---------------------------------------------------------
   1. Sport configuration
   --------------------------------------------------------- */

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

const SPORT_ACTIONS = {
  football: [
    { label: 'TOUCHDOWN', type: 'TOUCHDOWN', points: 6, cls: 'blue' },
    { label: 'FIELD GOAL', type: 'FIELD GOAL', points: 3, cls: 'amber' },
    { label: 'INT / PICK', type: 'INT / PICK', points: 0, cls: 'red' },
  ],
  basketball: [
    { label: '2 PT', type: '2 PT', points: 2, cls: 'blue' },
    { label: '3 PT', type: '3 PT', points: 3, cls: 'amber' },
    { label: 'FREE THROW', type: 'FREE THROW', points: 1, cls: 'red' },
  ],
  baseball: [
    { label: 'HIT', type: 'HIT', points: 0, cls: 'blue' },
    { label: 'HOME RUN', type: 'HOME RUN', points: 1, cls: 'amber' },
    { label: 'STRIKE', type: 'STRIKE', points: 0, cls: 'red' },
  ],
  softball: [
    { label: 'HIT', type: 'HIT', points: 0, cls: 'blue' },
    { label: 'HOME RUN', type: 'HOME RUN', points: 1, cls: 'amber' },
    { label: 'STRIKE', type: 'STRIKE', points: 0, cls: 'red' },
  ],
  soccer: [
    { label: 'GOAL', type: 'GOAL', points: 1, cls: 'blue' },
    { label: 'SHOT', type: 'SHOT', points: 0, cls: 'amber' },
    { label: 'SAVE', type: 'SAVE', points: 0, cls: 'red' },
  ],
  hockey: [
    { label: 'GOAL', type: 'GOAL', points: 1, cls: 'blue' },
    { label: 'SHOT', type: 'SHOT', points: 0, cls: 'amber' },
    { label: 'SAVE', type: 'SAVE', points: 0, cls: 'red' },
  ],
  lacrosse: [
    { label: 'GOAL', type: 'GOAL', points: 1, cls: 'blue' },
    { label: 'ASSIST', type: 'ASSIST', points: 0, cls: 'amber' },
    { label: 'SAVE', type: 'SAVE', points: 0, cls: 'red' },
  ],
  volleyball: [
    { label: 'SPIKE', type: 'SPIKE', points: 0, cls: 'blue' },
    { label: 'ACE', type: 'ACE', points: 1, cls: 'amber' },
    { label: 'BLOCK', type: 'BLOCK', points: 0, cls: 'red' },
  ],
  wrestling: [
    { label: 'TAKEDOWN', type: 'TAKEDOWN', points: 2, cls: 'blue' },
    { label: 'ESCAPE', type: 'ESCAPE', points: 1, cls: 'amber' },
    { label: 'PIN', type: 'PIN', points: 0, cls: 'red' },
  ],
  'track & field': [
    { label: 'MARK', type: 'MARK', points: 0, cls: 'blue' },
    { label: 'PERSONAL BEST', type: 'PERSONAL BEST', points: 0, cls: 'amber' },
    { label: 'FOUL', type: 'FOUL', points: 0, cls: 'red' },
  ],
  other: [
    { label: 'SCORE', type: 'SCORE', points: 1, cls: 'blue' },
    { label: 'BIG PLAY', type: 'BIG PLAY', points: 0, cls: 'amber' },
    { label: 'TURNOVER', type: 'TURNOVER', points: 0, cls: 'red' },
  ],
};

const COMMON_ACTIONS = ['HERO SHOT', 'REEL CLIP', 'BIG PLAY', 'GOOD TAKE', 'B-ROLL', 'CHECK / BLUR'];

function sportKey(sport) {
  const s = String(sport || '').toLowerCase();
  for (const key of Object.keys(SPORT_ACTIONS)) {
    if (s.includes(key)) return key;
  }
  return 'other';
}

function actionsFor(sport) {
  return SPORT_ACTIONS[sportKey(sport)] || SPORT_ACTIONS.other;
}

function periodSequence(sport) {
  return PERIOD_SEQUENCES[sportKey(sport)] || PERIOD_SEQUENCES.football;
}

function actionOptionsFor(sport) {
  const set = actionsFor(sport).map((a) => a.type);
  return Array.from(new Set([...set, ...COMMON_ACTIONS]));
}

function allActionOptions() {
  const set = new Set(COMMON_ACTIONS);
  Object.values(SPORT_ACTIONS).forEach((list) => list.forEach((a) => set.add(a.type)));
  return Array.from(set).sort();
}

const isFootball = (sport) => sportKey(sport) === 'football';

/* ---------------------------------------------------------
   2. Storage
   --------------------------------------------------------- */

const LS = {
  settings: 'mst.settings.v2',
  queue: 'mst.queue.v1',
  gameId: 'mst.gameId.v1',
  flip: 'mst.flip.v1',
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
  cameras: [...DEFAULT_CAMERAS],
  capture_mode: 'PHOTO',
  timecode_fps: 59.94,
  drop_frame: 1,
  camera_offset_ms: 0,
  flash: true,
  wake_lock: true,
};

let settings = Object.assign({}, DEFAULT_SETTINGS, loadJson(LS.settings, {}));
if (!Array.isArray(settings.cameras) || !settings.cameras.length) settings.cameras = [...DEFAULT_CAMERAS];

function saveSettings() { saveJson(LS.settings, settings); }

/* ---------------------------------------------------------
   3. API client + offline queue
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
        queue = queue.filter((q) => q.qid !== item.qid);
        persistQueue();
        continue;
      }
      if (!res.ok) break;
      queue = queue.filter((q) => q.qid !== item.qid);
      persistQueue();
    } catch {
      break;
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
   4. Timecode engine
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
    const drop = Math.round(fps * 0.066666);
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

function tcAnchorMs() {
  if (!S.game || S.game.status !== 'completed') return null;
  const last = S.events.reduce((m, e) => Math.max(m, Number(e.epoch_ms) || 0), 0);
  if (last) return last;
  const u = Date.parse(S.game.updated_at || '');
  return Number.isFinite(u) ? u : null;
}

function currentTc() {
  const anchor = tcAnchorMs();
  if (anchor !== null) return tcString(anchor);
  return tcString(Date.now() + Number(settings.camera_offset_ms || 0));
}

const isFinal = () => !!S.game && S.game.status === 'completed';

/* ---------------------------------------------------------
   5. App state
   --------------------------------------------------------- */

const S = {
  view: 'home',
  game: null,
  events: [],
  rosters: [],
  rating: 3,
  subject: 'PLAYER',
  team: 'A',
  jersey: 0,
  flip: loadJson(LS.flip, false),
  lastEpoch: 0,
  lastEvent: null,
  receiverFilter: 'all',
  live: false,
  pollTimer: null,
  newRowIds: new Set(),
  reportEvents: [],
  wakeLockSentinel: null,
  practice: false,
  practiceSport: 'Football',
};

const NAV_STACK = ['home'];

const VIEW_TITLES = {
  home: 'MST Live',
  tracker: 'Live Tracker',
  receiver: 'Live Receiver',
  games: 'My games',
  newgame: 'New game',
  report: 'Global report',
  rosters: 'Rosters',
  cameras: 'Cameras & Settings',
  exports: 'Exports',
};

const KP = { team: 'A', value: '' };

const isPractice = () => S.practice;

/* ---------------------------------------------------------
   6. Small UI utilities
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

let flashTimer = null;
function flashScreen(color = '#d99b26') {
  const el = $('#flash');
  if (!el) return;
  el.style.background = color;
  el.classList.add('on');
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => el.classList.remove('on'), 380);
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
    body: 'This permanently removes the game and every event attached to it from the database, freeing that storage. It cannot be undone.',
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
      if (S.view === 'tracker' || S.view === 'receiver') go('home');
      else render();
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
   7. Routing + back stack
   --------------------------------------------------------- */

function resolveInitialView() {
  const params = new URLSearchParams(location.search);
  const explicit = params.get('view');
  if (explicit && VIEW_TITLES[explicit]) return explicit;
  if (location.hostname.startsWith('livedata.')) return 'receiver';
  return 'home';
}

function go(view, { push = true } = {}) {
  if (!VIEW_TITLES[view]) view = 'home';
  S.view = view;
  if (push && NAV_STACK[NAV_STACK.length - 1] !== view) NAV_STACK.push(view);

  const url = new URL(location.href);
  url.searchParams.set('view', view);
  if (S.game && !isPractice() && (view === 'tracker' || view === 'receiver')) url.searchParams.set('game', S.game.id);
  else url.searchParams.delete('game');
  history.replaceState({}, '', url);

  render();
  window.scrollTo({ top: 0 });
}

function back() {
  if (NAV_STACK.length > 1) NAV_STACK.pop();
  const view = NAV_STACK[NAV_STACK.length - 1] || 'home';
  S.view = view;
  const url = new URL(location.href);
  url.searchParams.set('view', view);
  history.replaceState({}, '', url);
  render();
  window.scrollTo({ top: 0 });
}

/* ---------------------------------------------------------
   8. Practice mode
   --------------------------------------------------------- */

function practiceGame(sport) {
  const now = new Date().toISOString();
  return {
    id: 'practice',
    sport,
    title: 'Practice',
    location: 'Practice board',
    start_datetime: now,
    team_a_name: 'TEAM A',
    team_b_name: 'TEAM B',
    score_a: 0,
    score_b: 0,
    period: periodSequence(sport)[0],
    down_state: isFootball(sport) ? '1ST' : null,
    camera_name: settings.camera_name,
    capture_mode: settings.capture_mode,
    status: 'active',
    camera_offset_ms: Number(settings.camera_offset_ms) || 0,
    timecode_fps: settings.timecode_fps,
    drop_frame: settings.drop_frame,
    roster_a_id: null,
    roster_b_id: null,
    created_at: now,
    updated_at: now,
  };
}

function enterPractice(sport) {
  S.practice = true;
  S.practiceSport = sport || 'Football';
  S.game = practiceGame(S.practiceSport);
  S.events = [];
  S.lastEvent = null;
  S.lastEpoch = 0;
  S.team = 'A';
  S.jersey = 0;
  S.rating = 3;
  S.subject = 'PLAYER';
  vibrate(20);
  go('tracker');
  toast('Practice — nothing is saved');
}

async function exitPractice() {
  S.practice = false;
  S.game = null;
  S.events = [];
  S.lastEvent = null;
  S.lastEpoch = 0;
  const id = loadJson(LS.gameId, null);
  if (id) {
    try { await loadGame(id); } catch { /* ignore */ }
  }
  go('home');
  toast('Practice ended');
}

function openPracticePicker() {
  openModal(`
    <h2>Practice board</h2>
    <p>Nothing is saved and no data is sent to the server. Pick a sport to warm up.</p>
    <div class="kp-periods" style="gap:8px">
      ${SPORTS.map((s) => `<button data-action="practice-start" data-sport="${esc(s)}">${esc(s)}</button>`).join('')}
    </div>
    <button class="btn ghost block" data-action="modal-cancel" style="margin-top:16px">Cancel</button>
  `);
}

/* ---------------------------------------------------------
   9. Data loading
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
  const id = params.get('game') || loadJson(LS.gameId, null);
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

function orderedTeams() {
  const g = S.game || {};
  const a = { key: 'A', name: g.team_a_name || 'Team A', score: Number(g.score_a) || 0 };
  const b = { key: 'B', name: g.team_b_name || 'Team B', score: Number(g.score_b) || 0 };
  return S.flip ? [b, a] : [a, b];
}

/* ---------------------------------------------------------
   10. Rendering shell
   --------------------------------------------------------- */

function render() {
  const title = $('#page-title');
  if (title) title.textContent = VIEW_TITLES[S.view] || 'MST Live';

  const newBtn = $('#hdr-new');
  if (newBtn) newBtn.hidden = !(S.view === 'games' || S.view === 'home');

  const left = $('#hdr-left');
  if (left) {
    if (NAV_STACK.length > 1) {
      left.innerHTML = '<span class="back-chev">‹</span>';
      left.setAttribute('aria-label', 'Back');
    } else {
      left.innerHTML = '<span class="burger"><span></span><span></span><span></span></span>';
      left.setAttribute('aria-label', 'Menu');
    }
  }

  $$('#drawer-nav .nav-row').forEach((row) => {
    row.classList.toggle('active', row.dataset.nav === S.view);
  });

  const view = $('#view');
  if (!view) return;

  switch (S.view) {
    case 'home': view.innerHTML = homeView(); break;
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
  if (S.view === 'home') refreshHome();
  if (S.view === 'games') refreshGames();
  if (S.view === 'report') refreshReport();
  if (S.view === 'tracker') updateJerseyUi();
  if (S.view === 'receiver') {
    startPolling();
    renderReceiverFeed();
  } else {
    stopPolling();
  }
  updateClocks();
}

/* ---------------------------------------------------------
   11. View — Home
   --------------------------------------------------------- */

function homeView() {
  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

  return `
    <div class="home">
      <div class="home-hero">
        <div class="home-brand">MST Live</div>
        <div class="home-sub">${esc(today)}</div>
      </div>

      <div id="home-resume"></div>

      <div class="home-grid">
        <button class="home-tile amber" data-action="new-game">
          <span class="home-tile-ico">＋</span>
          <span class="home-tile-label">New game</span>
          <span class="home-tile-sub">Set up a shoot</span>
        </button>
        <button class="home-tile green" data-action="practice">
          <span class="home-tile-ico">◎</span>
          <span class="home-tile-label">Practice</span>
          <span class="home-tile-sub">Nothing saved</span>
        </button>
        <button class="home-tile blue" data-action="nav" data-nav="receiver">
          <span class="home-tile-ico">▣</span>
          <span class="home-tile-label">Receiver</span>
          <span class="home-tile-sub">Live board</span>
        </button>
        <button class="home-tile" data-action="nav" data-nav="report">
          <span class="home-tile-ico">▤</span>
          <span class="home-tile-label">Report</span>
          <span class="home-tile-sub">All games</span>
        </button>
      </div>

      <div class="section-label">Recent</div>
      <div id="home-recent"><div class="empty">Loading…</div></div>
    </div>
  `;
}

async function refreshHome() {
  const resume = $('#home-resume');
  const recent = $('#home-recent');
  if (!resume || !recent) return;

  if (S.game && S.game.status === 'active' && !isPractice()) {
    const g = S.game;
    resume.innerHTML = `
      <button class="resume-card" data-action="resume-game">
        <div class="resume-top">
          <span class="live-dot"><i></i>LIVE</span>
          <span class="resume-period">${esc(g.period || '')}${isFootball(g.sport) && g.down_state ? ' · ' + esc(g.down_state) : ''}</span>
        </div>
        <div class="resume-title">${esc(g.team_a_name)} vs ${esc(g.team_b_name)}</div>
        <div class="resume-score">${Number(g.score_a) || 0} <span>–</span> ${Number(g.score_b) || 0}</div>
        <div class="resume-cta">Tap to resume →</div>
      </button>`;
  } else {
    resume.innerHTML = '';
  }

  try {
    const data = await api('/games');
    const games = (data.games || []).slice(0, 3);
    recent.innerHTML = games.length
      ? games.map(gameCardHtml).join('')
      : `<div class="empty">No games yet.<br />Tap <b>New game</b> to set one up.</div>`;
  } catch (err) {
    recent.innerHTML = `<div class="empty">Could not load games.<br />${esc(err.message)}</div>`;
  }
}

/* ---------------------------------------------------------
   12. View — My games
   --------------------------------------------------------- */

function gameCardHtml(g) {
  return `
    <div class="game-card" data-action="open-game" data-id="${esc(g.id)}">
      <div class="gc-top">
        <div class="gc-title">${esc(g.team_a_name)} vs ${esc(g.team_b_name)}</div>
        <div class="gc-badge ${g.status === 'active' ? 'live' : ''}">${Number(g.event_count) || 0} tags</div>
      </div>
      <div class="gc-mid">${esc(formatDate(g.start_datetime))} · ${esc(formatTime(g.start_datetime))} · ${esc(g.sport)}</div>
      <div class="gc-bot">
        <span>${esc(g.location || 'No location')} · ${g.status === 'active' ? 'Active' : 'Final'}</span>
        ${g.status === 'active' ? '<i class="dot live"></i>' : ''}
      </div>
      <button class="gc-del" data-action="delete-game" data-id="${esc(g.id)}" aria-label="Delete game">
        <svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/><path d="M10 11v6M14 11v6"/></svg>
      </button>
    </div>`;
}

function gamesView() {
  return `<div id="games-list"><div class="empty">Loading games…</div></div>`;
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
      host.innerHTML = `<div class="empty">No games yet.<br />Tap <b>+ New</b> to set one up.</div>`;
      return;
    }

    host.innerHTML = `
      ${active.length ? `<div class="section-label">Active</div>${active.map(gameCardHtml).join('')}` : ''}
      ${past.length ? `<div class="section-label">Past</div>${past.map(gameCardHtml).join('')}` : ''}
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
   13. View — New game
   --------------------------------------------------------- */

function newGameView() {
  const now = new Date();
  now.setSeconds(0, 0);
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

  const rosterOptions = () =>
    `<option value="">— none —</option>` +
    S.rosters.map((r) => `<option value="${esc(r.id)}">${esc(r.team_name)} (${esc(r.sport)})</option>`).join('');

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
        <select id="ng-ra" name="roster_a_id">${rosterOptions()}</select>
      </div>

      <div class="field">
        <label for="ng-rb">Roster — Team B</label>
        <select id="ng-rb" name="roster_b_id">${rosterOptions()}</select>
      </div>

      <div class="field">
        <label for="ng-cam">Camera</label>
        <select id="ng-cam" name="camera_name">
          ${settings.cameras.map((c) => `<option value="${esc(c)}" ${c === settings.camera_name ? 'selected' : ''}>${esc(c)}</option>`).join('')}
        </select>
      </div>

      <button class="btn amber block" type="submit" style="margin-top:6px">Create game</button>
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
  if (data.queued) { toast('Offline — game queued'); return; }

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
   14. View — Live Tracker
   --------------------------------------------------------- */

function trackerView() {
  if (!S.game) {
    return `
      <div class="empty">
        No active game selected.<br /><br />
        <button class="btn amber sm" data-action="new-game">Create a game</button>
        <button class="btn ghost sm" data-action="practice" style="margin-left:6px">Practice</button>
      </div>`;
  }

  const g = S.game;
  const final = isFinal();
  const acts = actionsFor(g.sport);
  const teams = orderedTeams();

  return `
    <div class="tracker">
      ${isPractice() ? `
        <div class="practice-banner">
          <span>PRACTICE · ${esc(g.sport)} · nothing saved</span>
          <button data-action="exit-practice">EXIT</button>
        </div>` : ''}

      <div class="tk-top">
        <button class="pill set" data-action="open-keypad">SET</button>

        <div class="scoreline">
          <button class="team-name ${S.team === teams[0].key ? 'active' : ''}" data-action="set-team" data-team="${teams[0].key}">${esc(teams[0].name)}</button>
          <span class="score" id="score-${teams[0].key}">${teams[0].score}</span>
          <button class="swap-btn" data-action="swap-sides" aria-label="Switch sides">⇄</button>
          <span class="score" id="score-${teams[1].key}">${teams[1].score}</span>
          <button class="team-name ${S.team === teams[1].key ? 'active' : ''}" data-action="set-team" data-team="${teams[1].key}">${esc(teams[1].name)}</button>
        </div>

        <button class="pill period" id="period-pill" data-action="cycle-period">${esc(g.period || 'Q1')}</button>
      </div>

      <div class="tc-line">
        <span class="tc js-tc ${final ? 'frozen' : ''}">${currentTc()}</span>
        <div class="mode-toggle">
          <button data-action="set-mode" data-mode="PHOTO" class="${settings.capture_mode === 'PHOTO' ? 'on' : ''}" aria-label="Photo">
            <svg viewBox="0 0 24 24"><path d="M3 8.5A2.5 2.5 0 0 1 5.5 6h1.8l1.2-2h6l1.2 2h1.8A2.5 2.5 0 0 1 21 8.5v9A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5v-9Z"/><circle cx="12" cy="13" r="3.2"/></svg>
          </button>
          <button data-action="set-mode" data-mode="VIDEO" class="${settings.capture_mode === 'VIDEO' ? 'on' : ''}" aria-label="Video">
            <svg viewBox="0 0 24 24"><rect x="3" y="6" width="12" height="12" rx="2"/><path d="M15 10l6-3v10l-6-3z"/></svg>
          </button>
        </div>
        <span class="badge">${final ? 'FINAL' : esc(shortCam(settings.camera_name))}</span>
      </div>

      <div class="action-row">
        ${acts.map((a) => `<button class="act ${a.cls}" data-action="log" data-type="${esc(a.type)}" data-points="${a.points}">${esc(a.label)}</button>`).join('')}
      </div>

      <div class="hero-row">
        <button class="hero hero-shot" data-action="log" data-type="HERO SHOT" data-points="0">HERO SHOT<span>PHOTO / BURST</span></button>
        <button class="hero reel" data-action="log" data-type="REEL CLIP" data-points="0">REEL CLIP<span>VIDEO / HIGHLIGHT</span></button>
      </div>

      <div class="rating-bar">
        ${[1, 2, 3, 4, 5].map((n) => `<button data-action="set-rating" data-rating="${n}" class="${S.rating === n ? 'on' : ''}">${n}</button>`).join('')}
      </div>

      <div class="subject-pills">
        ${SUBJECT_TAGS.map((t) => `<button data-action="set-subject" data-subject="${esc(t)}" class="${S.subject === t ? 'on' : ''}">${esc(t)}</button>`).join('')}
      </div>

      <div class="ruler">
        <div class="ruler-labels"><span>0</span><span>25</span><span>50</span><span>75</span><span>99</span></div>
        <div class="ruler-bubble" id="jersey-bubble" style="left:${Math.min(94, Math.max(6, (S.jersey / 99) * 100))}%">#${pad(S.jersey)}</div>
        <div class="ruler-ticks"></div>
        <input id="jersey-range" type="range" min="0" max="99" step="1" value="${S.jersey}" />
      </div>
      <div class="jersey-name" id="jersey-name">${esc(playerForJersey(S.jersey)?.name || 'No roster match')}</div>

      <div class="bottom-split">
        <button class="big" data-action="log" data-type="BIG PLAY" data-points="0">BIG PLAY</button>
        <button class="good" data-action="log" data-type="GOOD TAKE" data-points="0">GOOD TAKE</button>
        <button class="undo" data-action="undo">UNDO</button>
      </div>

      <div class="status-line" id="status-line">${lastLine()}</div>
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
   15. Instant score / period updates
   --------------------------------------------------------- */

function paintScore(teamKey) {
  const el = $(`#score-${teamKey}`);
  if (!el || !S.game) return;
  el.textContent = teamKey === 'A' ? Number(S.game.score_a) || 0 : Number(S.game.score_b) || 0;
}

function paintPeriod() {
  const el = $('#period-pill');
  if (el && S.game) el.textContent = S.game.period || 'Q1';
}

function paintStatus() {
  const el = $('#status-line');
  if (el) el.innerHTML = lastLine();
}

function setPeriod(next) {
  if (!S.game) return;
  S.game.period = next;
  paintPeriod();
  vibrate(10);
  patchGame({ period: next }, { silent: true, noRender: true });
}

function cyclePeriod(dir = 1) {
  if (!S.game) return;
  const seq = periodSequence(S.game.sport);
  const idx = seq.indexOf(S.game.period);
  const next = seq[clamp((idx < 0 ? 0 : idx) + dir, 0, seq.length - 1)];
  setPeriod(next);
}

function setScore(teamKey, value) {
  if (!S.game) return;
  const v = Math.max(0, Math.floor(Number(value) || 0));
  if (teamKey === 'A') S.game.score_a = v;
  else S.game.score_b = v;
  paintScore(teamKey);
  patchGame({ [teamKey === 'A' ? 'score_a' : 'score_b']: v }, { silent: true, noRender: true });
}

/* ---------------------------------------------------------
   16. Logging events
   --------------------------------------------------------- */

async function logEvent(actionType, points) {
  if (!S.game) { toast('No active game'); return; }
  if (isFinal()) { toast('Game is final — reopen to log'); return; }

  vibrate(15);
  flashTarget();

  const now = Date.now();
  const epoch = now + Number(settings.camera_offset_ms || 0);
  const isVideo = actionType === 'REEL CLIP' ? true : actionType === 'HERO SHOT' ? false : settings.capture_mode === 'VIDEO';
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
    points_delta: Number(points) || 0,
    period: S.game.period,
    down_state: isFootball(S.game.sport) ? S.game.down_state : null,
    event_iso: new Date(now).toISOString().slice(0, 19) + 'Z',
    wall_time_display: wallClock(now),
    timecode_hmsf: tcString(epoch),
    duration_frames: isVideo ? Math.round(settings.timecode_fps * 5) : 0,
    epoch_ms: epoch,
    note: '',
  };

  const optimistic = { ...body };
  S.events.push(optimistic);
  S.lastEvent = optimistic;
  S.lastEpoch = Math.max(S.lastEpoch, epoch);

  if (body.points_delta) {
    if (S.team === 'A') S.game.score_a = (Number(S.game.score_a) || 0) + body.points_delta;
    else S.game.score_b = (Number(S.game.score_b) || 0) + body.points_delta;
    paintScore(S.team);
  }
  paintStatus();

  if (isPractice()) return;

  try {
    const data = await api('/events', { method: 'POST', body });
    if (data.queued) { toast('Queued offline'); return; }
    if (data.game) {
      S.game = { ...S.game, ...data.game };
      paintScore('A');
      paintScore('B');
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
    paintScore('A');
    paintScore('B');
  }
  S.lastEvent = S.events.length ? S.events[S.events.length - 1] : null;
  paintStatus();

  if (isPractice()) { toast('Undone'); return; }

  try {
    const data = await api(`/events/${encodeURIComponent(target.id)}`, { method: 'DELETE' });
    if (data.game) {
      S.game = { ...S.game, ...data.game };
      paintScore('A');
      paintScore('B');
    }
    toast('Undone');
  } catch (err) {
    toast(err.message || 'Undo failed');
  }
}

/* ---------------------------------------------------------
   17. Game mutations
   --------------------------------------------------------- */

async function patchGame(patch, { silent = false, noRender = false } = {}) {
  if (!S.game) return;
  S.game = { ...S.game, ...patch };
  if (!noRender) render();

  if (isPractice()) return;

  try {
    const data = await api(`/games/${encodeURIComponent(S.game.id)}`, { method: 'PATCH', body: patch });
    if (data.game && !noRender) {
      S.game = { ...S.game, ...data.game };
      render();
    }
  } catch (err) {
    if (!silent) toast(err.message || 'Update failed');
  }
}

function swapSides() {
  S.flip = !S.flip;
  saveJson(LS.flip, S.flip);
  vibrate(10);
  render();
}

async function endGame() {
  if (!S.game) return;
  if (isPractice()) { toast('Practice ended'); await exitPractice(); return; }
  await patchGame({ status: 'completed' }, { silent: true });
  toast('Game ended — timecode stopped');
  go('exports');
}

async function reopenGame() {
  if (!S.game) return;
  await patchGame({ status: 'active' }, { silent: true });
  toast('Game reopened');
  go('tracker');
}

/* ---------------------------------------------------------
   18. Score keypad (SET)
   --------------------------------------------------------- */

function openKeypad() {
  if (!S.game) { toast('No active game'); return; }
  KP.team = S.team;
  KP.value = '';
  renderKeypad();
  $('#modal').classList.add('open');
  $('#modal').setAttribute('aria-hidden', 'false');
}

function renderKeypad() {
  const g = S.game;
  if (!g) return;
  const seq = periodSequence(g.sport);
  const current = KP.team === 'A' ? Number(g.score_a) || 0 : Number(g.score_b) || 0;

  $('#modal-card').innerHTML = `
    <h2>Score &amp; period</h2>
    <div class="keypad">
      <div class="kp-teams">
        <button data-action="kp-team" data-team="A" class="${KP.team === 'A' ? 'on' : ''}">
          <span>${esc(g.team_a_name)}</span><b>${Number(g.score_a) || 0}</b>
        </button>
        <button data-action="kp-team" data-team="B" class="${KP.team === 'B' ? 'on' : ''}">
          <span>${esc(g.team_b_name)}</span><b>${Number(g.score_b) || 0}</b>
        </button>
      </div>

      <div class="kp-display">${KP.value === '' ? current : KP.value}</div>

      <div class="kp-grid">
        ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-action="kp-digit" data-d="${n}">${n}</button>`).join('')}
        <button class="kp-clr" data-action="kp-clear">C</button>
        <button data-action="kp-digit" data-d="0">0</button>
        <button class="kp-ok" data-action="kp-ok">✓</button>
      </div>

      <div class="kp-periods">
        ${seq.map((p) => `<button data-action="kp-period" data-p="${esc(p)}" class="${g.period === p ? 'on' : ''}">${esc(p)}</button>`).join('')}
      </div>

      ${isFootball(g.sport) ? `
        <div class="kp-periods">
          ${DOWNS.map((d) => `<button data-action="kp-down" data-d="${d}" class="${g.down_state === d ? 'on' : ''}">${d}</button>`).join('')}
        </div>` : ''}

      <button class="btn ghost block" data-action="modal-cancel">Close</button>
    </div>
  `;
}

/* ---------------------------------------------------------
   19. Bottom sheet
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
  const fps = Number(settings.timecode_fps);
  const final = isFinal();

  return `
    <div class="sheet-group">
      <h3>Capture &amp; camera</h3>
      <div class="seg" style="margin-bottom:8px">
        <button data-action="set-mode" data-mode="PHOTO" class="${settings.capture_mode === 'PHOTO' ? 'on' : ''}">PHOTO</button>
        <button data-action="set-mode" data-mode="VIDEO" class="${settings.capture_mode === 'VIDEO' ? 'on' : ''}">VIDEO</button>
      </div>
      <div class="seg">
        ${settings.cameras.map((c) => `<button data-action="set-camera" data-camera="${esc(c)}" class="${settings.camera_name === c ? 'on' : ''}">${esc(c)}</button>`).join('')}
      </div>
      <button class="btn ghost block sm" data-action="nav" data-nav="cameras" style="margin-top:8px">Manage cameras…</button>
    </div>

    <div class="sheet-group">
      <h3>Timecode &amp; sync</h3>
      <button class="btn block" data-action="auto-sync">AUTO SYNC TO DEVICE DATE/TIME</button>
      <div style="display:flex;gap:6px;margin-top:8px">
        <input id="manual-tc" placeholder="HH:MM:SS" value="${wallClock(Date.now() + Number(settings.camera_offset_ms || 0))}"
          style="flex:1;min-height:42px;border-radius:10px;border:1px solid var(--line);background:var(--surface-2);padding:0 10px;font-family:var(--mono);font-size:14px;outline:none" />
        <button class="btn sm" data-action="apply-manual-tc">Set</button>
      </div>
      <div class="nudge-row">
        <button data-action="nudge" data-ms="-1000">-1s</button>
        <button data-action="nudge" data-frames="-1">-1f</button>
        <button data-action="nudge" data-frames="1">+1f</button>
        <button data-action="nudge" data-ms="1000">+1s</button>
      </div>
      <div class="seg" style="grid-template-columns:repeat(4,1fr);margin-top:8px">
        ${FPS_OPTIONS.map((f) => `<button data-action="set-fps" data-fps="${f}" class="${Math.abs(fps - f) < 0.01 ? 'on' : ''}">${f}</button>`).join('')}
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
      <button class="btn block" data-action="log" data-type="B-ROLL" data-points="0">SIDELINE / PORTRAIT</button>
    </div>

    <div class="sheet-group">
      <h3>Quick score</h3>
      <div class="seg">
        <button data-action="quick-score" data-team="A">${esc(S.game.team_a_name)} +</button>
        <button data-action="quick-score" data-team="B">${esc(S.game.team_b_name)} +</button>
      </div>
      <button class="btn ghost block sm" data-action="open-keypad" style="margin-top:8px">Edit score…</button>
    </div>

    <div class="sheet-group">
      ${final
        ? `<button class="btn green block" data-action="reopen-game">REOPEN GAME</button>`
        : `<button class="btn red block" data-action="end-game">END GAME</button>`}
    </div>
  `;
}

function nudgeTimecode({ ms = 0, frames = 0 }) {
  const fps = Number(settings.timecode_fps) || 59.94;
  const delta = Number(ms) + (Number(frames) * 1000) / fps;
  settings.camera_offset_ms = Math.round(Number(settings.camera_offset_ms || 0) + delta);
  saveSettings();
  if (S.game) patchGame({ camera_offset_ms: settings.camera_offset_ms }, { silent: true, noRender: true });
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
  if (S.game) patchGame({ camera_offset_ms: settings.camera_offset_ms }, { silent: true, noRender: true });
  refreshSheet();
  updateClocks();
  toast('Timecode synced');
}

function refreshSheet() {
  if ($('#sheet').classList.contains('open')) $('#sheet-body').innerHTML = sheetHtml();
}

/* ---------------------------------------------------------
   20. Live Receiver
   --------------------------------------------------------- */

function receiverView() {
  if (!S.game || isPractice()) {
    return `
      <div class="empty">
        No game selected for the receiver board.<br /><br />
        <button class="btn amber sm" data-action="nav" data-nav="games">Choose a game</button>
      </div>`;
  }

  const g = S.game;
  const final = isFinal();
  const teams = orderedTeams();

  return `
    <div class="receiver">
      <div class="rc-bar">
        <div class="rc-match">${esc(g.team_a_name)} vs ${esc(g.team_b_name)}</div>

        <div class="rc-scoreline">
          <span class="team-name ${S.team === teams[0].key ? 'active' : ''}">${esc(teams[0].name)}</span>
          <span class="score">${teams[0].score}</span>
          <span class="vs">vs.</span>
          <span class="score">${teams[1].score}</span>
          <span class="team-name ${S.team === teams[1].key ? 'active' : ''}">${esc(teams[1].name)}</span>
        </div>

        <span class="rc-chip">${esc(g.period || '')}</span>
        ${isFootball(g.sport) && g.down_state ? `<span class="rc-chip">${esc(g.down_state)}</span>` : ''}
        <span class="rc-chip">${esc(settings.capture_mode)} · ${esc(shortCam(settings.camera_name))}</span>

        <span class="rc-spacer"></span>
        <span class="rc-tc js-tc ${final ? 'frozen' : ''}">${currentTc()}</span>
        ${final
          ? `<span class="rc-chip">FINAL</span>`
          : `<span class="live-dot ${S.live ? '' : 'reconnecting'}" id="live-dot"><i></i>${S.live ? 'LIVE' : 'RECONNECTING'}</span>`}
      </div>

      <div class="rc-layout">
        <div class="rc-panel">
          <div class="rc-panel-head">
            <span class="rc-panel-title">Live feed</span>
            <span class="rc-panel-sub" id="rc-updated">Last updated: just now</span>
          </div>
          <div class="rc-feed" id="rc-feed"></div>
        </div>

        <div class="rc-side">
          <div class="rc-panel">
            <div class="rc-side-label">Filters</div>
            <div class="filter-pills">
              <button data-action="rc-filter" data-filter="all" class="${S.receiverFilter === 'all' ? 'on' : ''}">All</button>
              <button data-action="rc-filter" data-filter="hero" class="${S.receiverFilter === 'hero' ? 'on' : ''}">Hero</button>
              <button data-action="rc-filter" data-filter="reel" class="${S.receiverFilter === 'reel' ? 'on' : ''}">Reel</button>
              <button data-action="rc-filter" data-filter="star" class="${S.receiverFilter === 'star' ? 'on' : ''}">4–5★</button>
            </div>

            <div class="rc-divider"></div>
            <div class="rc-side-label">Stats</div>
            <div class="counters" id="rc-counters"></div>

            <div class="rc-divider"></div>
            <div class="rc-side-label">Alerts</div>
            <div class="audio-row">
              <span>Flash on hero / 5★</span>
              <button class="switch ${settings.flash ? 'on' : ''}" data-action="toggle-flash" aria-label="Toggle flash"><i></i></button>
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
    </div>`;
}

function actionClass(ev) {
  const a = String(ev.action_type || '').toUpperCase();
  if (a.includes('HERO') || a.includes('BIG PLAY') || a.includes('HOME RUN') || a.includes('TOUCHDOWN')) return 'a-hero';
  if (a.includes('REEL') || a.includes('GOOD TAKE')) return 'a-reel';
  if (a.includes('SCORE') || a.includes('GOAL') || a.includes('ACE') || a.includes('PT') || a.includes('FIELD GOAL') || a.includes('TAKEDOWN') || a.includes('ESCAPE')) return 'a-score';
  if (a.includes('INT') || a.includes('PICK') || a.includes('STRIKE') || a.includes('FOUL') || a.includes('TURNOVER') || a.includes('CHECK') || a.includes('BLUR')) return 'a-int';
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
  if (!S.game || isPractice()) return;
  S.pollTimer = setInterval(pollOnce, document.hidden ? POLL_MS_HIDDEN : POLL_MS);
  pollOnce();
}

function stopPolling() {
  if (S.pollTimer) clearInterval(S.pollTimer);
  S.pollTimer = null;
}

async function pollOnce() {
  if (!S.game || S.view !== 'receiver' || isPractice()) return;
  try {
    const data = await api(`/games/${encodeURIComponent(S.game.id)}/events?after=${S.lastEpoch}`);
    setLive(true);

    if (data.game) S.game = { ...S.game, ...data.game };

    const incoming = data.events || [];
    if (incoming.length) {
      let alert = false;
      for (const ev of incoming) {
        if (!S.events.some((e) => e.id === ev.id)) S.events.push(ev);
        S.newRowIds.add(ev.id);
        S.lastEpoch = Math.max(S.lastEpoch, Number(ev.epoch_ms) || 0);
        if (String(ev.action_type).includes('HERO') || Number(ev.rating) >= 5) alert = true;
      }
      renderReceiverFeed();
      if (alert && settings.flash) flashScreen('#d99b26');
      setTimeout(() => {
        S.newRowIds.clear();
        $$('.feed-row.new').forEach((el) => el.classList.remove('new'));
      }, 1600);
    }
  } catch {
    setLive(false);
  }
}

/* ---------------------------------------------------------
   21. View — Global report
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
        <select id="rf-action"><option value="">All actions</option></select>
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

function fillReportActions() {
  const sel = $('#rf-action');
  if (!sel) return;
  const sport = $('#rf-sport')?.value;
  const options = sport ? actionOptionsFor(sport) : allActionOptions();
  const current = sel.value;
  sel.innerHTML = `<option value="">All actions</option>` +
    options.map((a) => `<option value="${esc(a)}">${esc(a)}</option>`).join('');
  if (options.includes(current)) sel.value = current;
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
            ${S.reportEvents.slice(0, 300).map((e) => `<tr>
              <td class="num">${esc(e.timecode_hmsf || '')}</td>
              <td class="num">${esc(e.wall_time_display || '')}</td>
              <td>${esc(e.game_title || '')}</td>
              <td>${esc(e.action_type || '')}</td>
              <td class="num">${esc(e.jersey_number || '')}</td>
              <td>${esc(e.player_name || '')}</td>
              <td class="num">${Number(e.rating) || 0}</td>
              <td>${esc(e.camera_name || '')}</td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
      <div class="status-line" style="margin-top:8px">Showing ${Math.min(300, S.reportEvents.length)} of ${S.reportEvents.length}</div>
    `;
  } catch (err) {
    host.innerHTML = `<div class="empty">${esc(err.message)}</div>`;
  }
}

/* ---------------------------------------------------------
   22. View — Rosters
   --------------------------------------------------------- */

function rostersView() {
  return `
    <div id="roster-list">
      ${S.rosters.length
        ? S.rosters.map((r) => `
        <div class="game-card">
          <div class="gc-top">
            <div class="gc-title">${esc(r.team_name)}</div>
            <div class="gc-badge">${(r.players || []).length} players</div>
          </div>
          <div class="gc-mid">${esc(r.sport)}</div>
          <div class="gc-bot">
            <span>${esc((r.players || []).slice(0, 3).map((p) => `#${p.jersey} ${p.name}`).join(' · ') || 'Empty roster')}</span>
          </div>
          <button class="gc-del" data-action="delete-roster" data-id="${esc(r.id)}" aria-label="Delete roster">
            <svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/><path d="M10 11v6M14 11v6"/></svg>
          </button>
        </div>`).join('')
        : `<div class="empty">No rosters saved yet.</div>`}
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
   23. View — Cameras & Settings
   --------------------------------------------------------- */

function camerasView() {
  return `
    <div class="card" style="margin-bottom:12px">
      <div class="section-label" style="margin-top:0">Cameras</div>
      ${settings.cameras.map((c, i) => `
        <div class="cam-row ${settings.camera_name === c ? 'on' : ''}">
          <button class="cam-name" data-action="set-camera" data-camera="${esc(c)}" style="text-align:left">
            ${esc(c)}
            <small>${settings.camera_name === c ? 'Active' : 'Tap to activate'}</small>
          </button>
          <button class="cam-btn" data-action="rename-camera" data-index="${i}" aria-label="Rename">
            <svg viewBox="0 0 24 24"><path d="M4 20h4l10-10-4-4L4 16v4Z"/><path d="M14 6l4 4"/></svg>
          </button>
          <button class="cam-btn" data-action="delete-camera" data-index="${i}" aria-label="Delete">
            <svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/></svg>
          </button>
        </div>`).join('')}
      <div style="display:flex;gap:6px;margin-top:10px">
        <input id="new-cam" placeholder="Add a camera" style="flex:1;min-height:44px;border-radius:10px;border:1px solid var(--line);background:var(--surface);padding:0 10px;font-size:14px;outline:none" />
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
        <span class="tc js-tc">${currentTc()}</span>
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
        ${FPS_OPTIONS.map((f) => `<button data-action="set-fps" data-fps="${f}" class="${Math.abs(Number(settings.timecode_fps) - f) < 0.01 ? 'on' : ''}">${f}</button>`).join('')}
      </div>
      <div class="seg" style="margin-top:6px">
        <button data-action="set-df" data-df="1" class="${settings.drop_frame ? 'on' : ''}">DROP FRAME</button>
        <button data-action="set-df" data-df="0" class="${!settings.drop_frame ? 'on' : ''}">NON-DROP</button>
      </div>
    </div>

    <div class="card">
      <div class="section-label" style="margin-top:0">Device</div>
      <div class="audio-row" style="margin-bottom:12px">
        <span>Keep screen awake</span>
        <button class="switch ${settings.wake_lock ? 'on' : ''}" data-action="toggle-wake" aria-label="Wake lock"><i></i></button>
      </div>
      <div class="audio-row">
        <span>Flash on hero / 5★</span>
        <button class="switch ${settings.flash ? 'on' : ''}" data-action="toggle-flash" aria-label="Flash alerts"><i></i></button>
      </div>
      <div class="status-line" style="margin-top:12px">${navigator.onLine ? 'Online' : 'Offline — events queue locally'}</div>
    </div>
  `;
}

/* ---------------------------------------------------------
   24. View — Exports
   --------------------------------------------------------- */

function exportsView() {
  const g = S.game;
  return `
    <div class="card" style="margin-bottom:12px">
      <div class="gc-title">${g ? esc(g.team_a_name) + ' vs ' + esc(g.team_b_name) : 'No game selected'}</div>
      <div class="gc-mid" style="margin-top:4px">
        ${g ? `${esc(g.sport)} · ${esc(formatDate(g.start_datetime))} · ${S.events.length} events${isFinal() ? ' · FINAL' : ''}` : 'Open a game to export its markers.'}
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
        <span style="color:#f0c778">● Yellow</span> — HERO SHOT / BIG PLAY / TOUCHDOWN<br />
        <span style="color:#9dc0ff">● Blue</span> — SCORE / GOAL / 2PT / 3PT<br />
        <span style="color:#ffb3b3">● Red</span> — INT / STRIKE / FOUL<br />
        <span style="color:#e0c1ff">● Purple</span> — COACH / CROWD / SPIRIT
      </div>
    </div>
  `;
}

/* ---------------------------------------------------------
   25. Export builders
   --------------------------------------------------------- */

function resolveColor(ev) {
  const a = String(ev.action_type || '').toUpperCase();
  if (a.includes('REEL') || a.includes('GOOD TAKE')) return 'ResolveColorGreen';
  if (a.includes('HERO') || a.includes('BIG PLAY') || a.includes('HOME RUN') || a.includes('TOUCHDOWN')) return 'ResolveColorYellow';
  if (a.includes('SCORE') || a.includes('GOAL') || a.includes('ACE') || a.includes('PT') || a.includes('FIELD GOAL')) return 'ResolveColorBlue';
  if (a.includes('INT') || a.includes('PICK') || a.includes('STRIKE') || a.includes('FOUL') || a.includes('CHECK') || a.includes('BLUR')) return 'ResolveColorRed';
  if (ev.subject_tag && ev.subject_tag !== 'PLAYER') return 'ResolveColorPurple';
  return 'ResolveColorCyan';
}

function gameFps() { return Number(S.game?.timecode_fps) || Number(settings.timecode_fps) || 59.94; }
function gameDf() { return S.game ? !!Number(S.game.drop_frame) : !!settings.drop_frame; }

function sortedEvents() {
  return [...S.events].sort((a, b) => Number(a.epoch_ms) - Number(b.epoch_ms));
}

function buildEdl() {
  const fps = gameFps();
  const df = gameDf();
  const g = S.game || {};
  const lines = [`TITLE: ${g.title || 'MST Live'}`, `FCM: ${df ? 'DROP FRAME' : 'NON-DROP FRAME'}`, ''];

  sortedEvents().forEach((ev, i) => {
    const durFrames = Number(ev.duration_frames) || Math.round(fps);
    const srcIn = String(ev.timecode_hmsf || '00:00:00:00').replace(';', ':');
    const srcOut = addFramesToTc(srcIn, durFrames, fps, df).replace(';', ':');
    const recIn = addFramesToTc('01:00:00:00', i * durFrames, fps, df).replace(';', ':');
    const recOut = addFramesToTc(recIn, durFrames, fps, df).replace(';', ':');
    const label = `${ev.action_type}${ev.jersey_number ? ' #' + ev.jersey_number : ''}`;

    lines.push(`${String(i + 1).padStart(3, '0')}  AX       V     C        ${srcIn} ${srcOut} ${recIn} ${recOut}`);
    lines.push(`* FROM CLIP NAME: ${label}`);
    lines.push(`|C:${resolveColor(ev)} |M:${label} |D:${durFrames}`);
    lines.push('');
  });

  return lines.join('\n');
}

function csvCell(v) {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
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
      inTc, outTc, String(durFrames),
      resolveColor(ev).replace('ResolveColor', ''),
      [ev.player_name, ev.subject_tag, `${ev.rating}★`, ev.camera_name, ev.wall_time_display].filter(Boolean).join(' | '),
    ]);
  });

  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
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

function xmlEsc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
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

  const markers = events.map((ev) => {
    const f = tcToFrames(ev.timecode_hmsf || '00:00:00:00', fps, df);
    const dur = Number(ev.duration_frames) || 1;
    const label = xmlEsc(`${ev.action_type}${ev.jersey_number ? ' #' + ev.jersey_number : ''}${ev.player_name ? ' — ' + ev.player_name : ''}`);
    return `            <marker start="${f * num}/${den}s" duration="${dur * num}/${den}s" value="${label}"/>`;
  }).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE fcpxml>
<fcpxml version="1.10">
  <resources>
    <format id="r1" name="FFVideoFormat_${Math.round(fps)}p" frameDuration="${frameDur}" width="1920" height="1080" colorSpace="1-1-1 (Rec. 709)"/>
    <asset id="r2" name="${xmlEsc(g.title || 'MST Live')}" start="0s" duration="${totalFrames * num}/${den}s" hasVideo="1" format="r1" videoSources="1"/>
  </resources>
  <library>
    <event name="${xmlEsc(g.title || 'MST Live')}">
      <project name="${xmlEsc(g.title || 'MST Live')} — Markers">
        <sequence format="r1" duration="${totalFrames * num}/${den}s" tcStart="0s" tcFormat="${df ? 'DF' : 'NDF'}">
          <spine>
            <asset-clip ref="r2" offset="0s" duration="${totalFrames * num}/${den}s" name="${xmlEsc(g.title || 'MST Live')}" tcFormat="${df ? 'DF' : 'NDF'}">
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

function buildTsv() {
  const head = ['Date', 'Wall Time', 'Jersey #', 'Player Name', 'Subject Tag', 'Action', 'Rating', 'Camera', 'Mode'];
  const rows = [head];
  sortedEvents().forEach((ev) => {
    rows.push([
      (ev.event_iso || '').slice(0, 10), ev.wall_time_display || '', ev.jersey_number || '',
      ev.player_name || '', ev.subject_tag || '', ev.action_type || '',
      String(ev.rating ?? ''), ev.camera_name || '', ev.capture_mode || '',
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
  const rows = events.map((e) => `<tr>
    <td>${esc(e.timecode_hmsf || '')}</td>
    <td>${esc(e.wall_time_display || '')}</td>
    <td>${esc(e.action_type || '')}</td>
    <td>${esc(e.jersey_number || '')}</td>
    <td>${esc(e.player_name || '')}</td>
    <td>${esc(e.subject_tag || '')}</td>
    <td>${Number(e.rating) || 0}</td>
    <td>${esc(e.camera_name || '')}</td>
    <td>${esc(e.capture_mode || '')}</td>
  </tr>`).join('');

  return `
    <h1>${esc(g.title || 'MST Live')}</h1>
    <div class="pmeta">
      ${esc(g.sport || '')} · ${esc(formatDate(g.start_datetime))} ${esc(formatTime(g.start_datetime))}
      · ${esc(g.location || '')}<br />
      ${esc(g.team_a_name || '')} ${Number(g.score_a) || 0} — ${Number(g.score_b) || 0} ${esc(g.team_b_name || '')}
      · ${events.length} events · ${esc(String(gameFps()))} fps ${gameDf() ? 'DF' : 'NDF'}
    </div>
    <table>
      <thead><tr><th>TC</th><th>Wall</th><th>Action</th><th>#</th><th>Player</th><th>Subject</th><th>★</th><th>Camera</th><th>Mode</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  `;
}

async function runExport(kind) {
  if (!S.game && kind !== 'master') { toast('Open a game first'); return; }
  const base = slug(S.game?.title || 'mst-live');

  try {
    switch (kind) {
      case 'edl': download(`${base}.edl`, buildEdl(), 'text/plain;charset=utf-8'); break;
      case 'csv': download(`${base}-markers.csv`, buildResolveCsv(), 'text/csv;charset=utf-8'); break;
      case 'fcpxml': download(`${base}.fcpxml`, buildFcpxml(), 'application/xml;charset=utf-8'); break;
      case 'tsv': download(`${base}-photomechanic.tsv`, buildTsv(), 'text/tab-separated-values;charset=utf-8'); break;
      case 'json': download(`${base}.json`, JSON.stringify({ game: S.game, events: sortedEvents() }, null, 2), 'application/json'); break;
      case 'master': {
        const csv = await buildMasterCsv();
        download(`mst-master-${new Date().toISOString().slice(0, 10)}.csv`, csv, 'text/csv;charset=utf-8');
        break;
      }
      case 'pdf':
        $('#print').innerHTML = buildPrintSheet();
        setTimeout(() => window.print(), 60);
        break;
      default: toast('Unknown export'); return;
    }
    toast('Export ready');
  } catch (err) {
    toast(err.message || 'Export failed');
  }
}

/* ---------------------------------------------------------
   26. Wake lock
   --------------------------------------------------------- */

async function requestWakeLock() {
  if (!('wakeLock' in navigator)) return;
  try {
    if (S.wakeLockSentinel) return;
    S.wakeLockSentinel = await navigator.wakeLock.request('screen');
    S.wakeLockSentinel.addEventListener('release', () => { S.wakeLockSentinel = null; });
  } catch { /* denied */ }
}

async function releaseWakeLock() {
  try {
    if (S.wakeLockSentinel) await S.wakeLockSentinel.release();
  } catch { /* ignore */ }
  S.wakeLockSentinel = null;
}

async function toggleWakeLock() {
  settings.wake_lock = !settings.wake_lock;
  saveSettings();
  if (settings.wake_lock) { await requestWakeLock(); toast('Screen stays awake'); }
  else { await releaseWakeLock(); toast('Screen may sleep'); }
  if (S.view === 'cameras') render();
}

/* ---------------------------------------------------------
   27. Clock ticker
   --------------------------------------------------------- */

function updateClocks() {
  const tc = currentTc();
  const frozen = tcAnchorMs() !== null;
  $$('.js-tc').forEach((el) => {
    el.textContent = tc;
    el.classList.toggle('frozen', frozen);
  });
}

/* ---------------------------------------------------------
   28. Global wiring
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

function bindGlobal() {
  document.addEventListener('click', onClick, true);

  document.addEventListener('pointerdown', (e) => {
    const periodBtn = e.target.closest('[data-action="cycle-period"]');
    if (!periodBtn) return;
    longPressed = false;
    pressTimer = setTimeout(() => {
      longPressed = true;
      cyclePeriod(-1);
    }, 550);
  });

  ['pointerup', 'pointercancel', 'pointerleave'].forEach((evt) =>
    document.addEventListener(evt, () => {
      if (pressTimer) clearTimeout(pressTimer);
      pressTimer = null;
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

  document.addEventListener('change', (e) => {
    if (e.target.id === 'rf-sport') fillReportActions();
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
    if (!document.hidden && settings.wake_lock) requestWakeLock();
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
    case 'hdr-left':
      if (NAV_STACK.length > 1) back(); else openDrawer();
      break;

    case 'open-drawer': openDrawer(); break;
    case 'close-drawer': closeDrawer(); break;
    case 'open-sheet': openSheet(); break;
    case 'close-sheet': closeSheet(); break;
    case 'new-game': go('newgame'); break;
    case 'resume-game': go('tracker'); break;

    case 'practice': openPracticePicker(); break;
    case 'practice-start': closeModal(); enterPractice(el.dataset.sport); break;
    case 'exit-practice': await exitPractice(); break;

    case 'open-game': {
      if (isPractice()) S.practice = false;
      const id = el.dataset.id;
      try {
        await loadGame(id);
        go(S.view === 'receiver' ? 'receiver' : 'tracker');
      } catch (err) {
        toast(err.message || 'Could not open game');
      }
      break;
    }

    case 'delete-game': askDeleteGame(el.dataset.id); break;

    case 'set-team': S.team = el.dataset.team; render(); break;
    case 'swap-sides': swapSides(); break;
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

    case 'period-step': cyclePeriod(Number(el.dataset.dir)); refreshSheet(); break;

    case 'log':
      closeSheet();
      await logEvent(el.dataset.type, el.dataset.points);
      break;

    case 'undo': await undoLast(); break;

    case 'quick-score': {
      const team = el.dataset.team;
      const prev = S.team;
      S.team = team;
      closeSheet();
      const first = actionsFor(S.game?.sport)[0];
      await logEvent(first?.type || 'SCORE', first?.points || 1);
      S.team = prev;
      break;
    }

    case 'open-keypad': closeSheet(); openKeypad(); break;

    case 'kp-team': KP.team = el.dataset.team; KP.value = ''; renderKeypad(); break;
    case 'kp-digit': {
      if (KP.value.length < 3) KP.value += el.dataset.d;
      renderKeypad();
      break;
    }
    case 'kp-clear': KP.value = ''; renderKeypad(); break;
    case 'kp-ok': {
      const value = KP.value === '' ? (KP.team === 'A' ? S.game.score_a : S.game.score_b) : Number(KP.value);
      setScore(KP.team, value);
      closeModal();
      break;
    }
    case 'kp-period': setPeriod(el.dataset.p); renderKeypad(); break;
    case 'kp-down': patchGame({ down_state: el.dataset.d }, { silent: true, noRender: true }); renderKeypad(); break;

    case 'set-mode':
      settings.capture_mode = el.dataset.mode;
      saveSettings();
      if (S.game) patchGame({ capture_mode: settings.capture_mode }, { silent: true, noRender: true });
      refreshSheet();
      render();
      break;

    case 'set-camera':
      settings.camera_name = el.dataset.camera;
      saveSettings();
      if (S.game) patchGame({ camera_name: settings.camera_name }, { silent: true, noRender: true });
      refreshSheet();
      render();
      break;

    case 'add-camera': {
      const input = $('#new-cam') || $('#custom-cam');
      const name = input?.value?.trim();
      if (!name) { toast('Enter a camera name'); break; }
      if (!settings.cameras.includes(name)) settings.cameras.push(name);
      settings.camera_name = name;
      saveSettings();
      if (S.game) patchGame({ camera_name: name }, { silent: true, noRender: true });
      toast('Camera added');
      render();
      break;
    }

    case 'rename-camera': {
      const idx = Number(el.dataset.index);
      const old = settings.cameras[idx];
      if (!old) break;
      openModal(`
        <h2>Rename camera</h2>
        <div class="field" style="margin-top:12px">
          <input id="rename-cam-input" value="${esc(old)}" />
        </div>
        <div class="modal-actions">
          <button class="btn ghost" data-action="modal-cancel">Cancel</button>
          <button class="btn amber" id="rename-cam-ok">Save</button>
        </div>
      `);
      $('#rename-cam-ok').onclick = () => {
        const next = $('#rename-cam-input')?.value?.trim();
        if (!next) { toast('Name required'); return; }
        settings.cameras[idx] = next;
        if (settings.camera_name === old) settings.camera_name = next;
        saveSettings();
        if (S.game && S.game.camera_name === old) patchGame({ camera_name: next }, { silent: true, noRender: true });
        closeModal();
        render();
      };
      break;
    }

    case 'delete-camera': {
      const idx = Number(el.dataset.index);
      const name = settings.cameras[idx];
      if (settings.cameras.length <= 1) { toast('Keep at least one camera'); break; }
      settings.cameras.splice(idx, 1);
      if (settings.camera_name === name) settings.camera_name = settings.cameras[0];
      saveSettings();
      render();
      break;
    }

    case 'auto-sync':
      settings.camera_offset_ms = 0;
      saveSettings();
      if (S.game) patchGame({ camera_offset_ms: 0 }, { silent: true, noRender: true });
      updateClocks();
      refreshSheet();
      toast('Synced to device clock');
      break;

    case 'apply-manual-tc': applyManualTc($('#manual-tc')?.value); break;
    case 'nudge': nudgeTimecode({ ms: Number(el.dataset.ms || 0), frames: Number(el.dataset.frames || 0) }); break;

    case 'set-fps': {
      settings.timecode_fps = Number(el.dataset.fps);
      if (!isDropFrameRate(settings.timecode_fps)) settings.drop_frame = 0;
      saveSettings();
      if (S.game) patchGame({ timecode_fps: settings.timecode_fps, drop_frame: settings.drop_frame }, { silent: true, noRender: true });
      updateClocks();
      refreshSheet();
      render();
      break;
    }

    case 'set-df':
      settings.drop_frame = Number(el.dataset.df);
      saveSettings();
      if (S.game) patchGame({ drop_frame: settings.drop_frame }, { silent: true, noRender: true });
      updateClocks();
      refreshSheet();
      render();
      break;

    case 'toggle-wake': await toggleWakeLock(); break;
    case 'toggle-flash':
      settings.flash = !settings.flash;
      saveSettings();
      render();
      break;

    case 'export': await runExport(el.dataset.kind); break;

    case 'end-game':
      closeSheet();
      confirmModal({
        title: 'End this game?',
        body: 'The game is marked final and the timecode stops. You can still export everything, or reopen it later.',
        confirmLabel: 'End game',
        danger: true,
        onConfirm: endGame,
      });
      break;

    case 'reopen-game': closeSheet(); await reopenGame(); break;

    case 'rc-filter': S.receiverFilter = el.dataset.filter; render(); break;

    case 'copy-tc': {
      const tc = el.dataset.tc || '';
      try { await navigator.clipboard.writeText(tc); toast(`Copied ${tc}`); }
      catch { toast(tc); }
      break;
    }

    case 'report-apply': await refreshReport(); break;

    case 'reset-all': {
      confirmModal({
        title: 'Step 1 of 2 — wipe everything?',
        body: 'Every game and every event will be permanently deleted from the database. Rosters are kept.',
        confirmLabel: 'Continue',
        danger: true,
        onConfirm: () => confirmModal({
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
            go('home');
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

    case 'modal-cancel': closeModal(); break;
    default: break;
  }
}

/* ---------------------------------------------------------
   29. Boot
   --------------------------------------------------------- */

async function boot() {
  S.view = resolveInitialView();
  NAV_STACK.length = 0;
  NAV_STACK.push(S.view);

  bindGlobal();
  renderQueueState();

  await loadRosters();
  await restoreGame();

  render();
  updateClocks();
  setInterval(updateClocks, 1000 / 24);

  flushQueue();
  setInterval(flushQueue, 12000);

  if (settings.wake_lock) {
    requestWakeLock();
    const once = () => { requestWakeLock(); document.removeEventListener('pointerdown', once); };
    document.addEventListener('pointerdown', once);
  }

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
