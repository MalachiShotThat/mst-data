/**
 * MST Data — Cloudflare Pages Functions API
 * Route: /api/*  (catch-all)
 * Bindings: env.DB  (Cloudflare D1)
 *
 * Tables are PRE-EXISTING. This file never creates or alters schema.
 *   rosters(id, team_name, sport, players_json, created_at, updated_at)
 *   games(id, sport, title, location, start_datetime, team_a_name, team_b_name,
 *         score_a, score_b, period, down_state, camera_name, capture_mode, status,
 *         camera_offset_ms, timecode_fps, drop_frame, roster_a_id, roster_b_id,
 *         created_at, updated_at)
 *   events(id, game_id, sport, team, jersey_number, player_name, subject_tag,
 *          action_type, rating, camera_name, capture_mode, points_delta, period,
 *          down_state, event_iso, wall_time_display, timecode_hmsf, duration_frames,
 *          epoch_ms, note)
 */

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS',
  'access-control-allow-headers': 'content-type,authorization',
  'access-control-max-age': '86400',
};

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store, no-cache, must-revalidate',
  ...CORS,
};

const json = (payload, status = 200) =>
  new Response(JSON.stringify(payload), { status, headers: JSON_HEADERS });

const fail = (message, status = 400) => json({ ok: false, error: message }, status);

const nowIso = () => new Date().toISOString();

const uid = (prefix) =>
  `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

const num = (v, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

const str = (v, fallback = '') => (v === null || v === undefined ? fallback : String(v));

const nullableStr = (v) => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
};

const PERIOD_START = {
  football: 'Q1',
  basketball: 'Q1',
  lacrosse: 'Q1',
  hockey: 'P1',
  soccer: 'H1',
  baseball: 'S1',
  softball: 'S1',
  volleyball: 'S1',
  wrestling: 'P1',
};

function firstPeriod(sport) {
  const key = String(sport || '').toLowerCase();
  for (const k of Object.keys(PERIOD_START)) if (key.includes(k)) return PERIOD_START[k];
  return 'Q1';
}

async function readJson(request) {
  const type = request.headers.get('content-type') || '';
  if (!type.includes('application/json')) {
    const text = await request.text();
    if (!text) return {};
    try {
      return JSON.parse(text);
    } catch {
      throw new Error('Request body must be valid JSON.');
    }
  }
  try {
    return (await request.json()) || {};
  } catch {
    throw new Error('Request body must be valid JSON.');
  }
}

/* ------------------------------------------------------------------ *
 * GAMES
 * ------------------------------------------------------------------ */

const GAME_PATCHABLE = new Set([
  'sport',
  'title',
  'location',
  'start_datetime',
  'team_a_name',
  'team_b_name',
  'score_a',
  'score_b',
  'period',
  'down_state',
  'camera_name',
  'capture_mode',
  'status',
  'camera_offset_ms',
  'timecode_fps',
  'drop_frame',
  'roster_a_id',
  'roster_b_id',
]);

const GAME_INT_FIELDS = new Set(['score_a', 'score_b', 'camera_offset_ms', 'drop_frame']);
const GAME_REAL_FIELDS = new Set(['timecode_fps']);

async function listGames(env) {
  const { results } = await env.DB.prepare(
    `SELECT g.*,
            (SELECT COUNT(*) FROM events e WHERE e.game_id = g.id) AS event_count
       FROM games g
   ORDER BY (g.status = 'active') DESC, g.start_datetime DESC, g.created_at DESC`
  ).all();
  return json({ ok: true, games: results || [] });
}

async function createGame(env, body) {
  const sport = str(body.sport, 'Football');
  const teamA = str(body.team_a_name, 'Team A');
  const teamB = str(body.team_b_name, 'Team B');
  const now = nowIso();

  const game = {
    id: str(body.id) || uid('g'),
    sport,
    title: str(body.title) || `${teamA} vs ${teamB}`,
    location: str(body.location),
    start_datetime: str(body.start_datetime) || now,
    team_a_name: teamA,
    team_b_name: teamB,
    score_a: num(body.score_a, 0),
    score_b: num(body.score_b, 0),
    period: str(body.period) || firstPeriod(sport),
    down_state: nullableStr(body.down_state),
    camera_name: str(body.camera_name, 'Nikon Z6 II'),
    capture_mode: str(body.capture_mode, 'PHOTO').toUpperCase() === 'VIDEO' ? 'VIDEO' : 'PHOTO',
    status: 'active',
    camera_offset_ms: num(body.camera_offset_ms, 0),
    timecode_fps: num(body.timecode_fps, 59.94),
    drop_frame: num(body.drop_frame, 1) ? 1 : 0,
    roster_a_id: nullableStr(body.roster_a_id),
    roster_b_id: nullableStr(body.roster_b_id),
    created_at: now,
    updated_at: now,
  };

  await env.DB.prepare(
    `INSERT INTO games
      (id, sport, title, location, start_datetime, team_a_name, team_b_name,
       score_a, score_b, period, down_state, camera_name, capture_mode, status,
       camera_offset_ms, timecode_fps, drop_frame, roster_a_id, roster_b_id,
       created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
  )
    .bind(
      game.id,
      game.sport,
      game.title,
      game.location,
      game.start_datetime,
      game.team_a_name,
      game.team_b_name,
      game.score_a,
      game.score_b,
      game.period,
      game.down_state,
      game.camera_name,
      game.capture_mode,
      game.status,
      game.camera_offset_ms,
      game.timecode_fps,
      game.drop_frame,
      game.roster_a_id,
      game.roster_b_id,
      game.created_at,
      game.updated_at
    )
    .run();

  return json({ ok: true, game }, 201);
}

async function patchGame(env, id, body) {
  const existing = await env.DB.prepare('SELECT * FROM games WHERE id = ?').bind(id).first();
  if (!existing) return fail('Game not found.', 404);

  const sets = [];
  const binds = [];
  for (const [key, raw] of Object.entries(body)) {
    if (!GAME_PATCHABLE.has(key)) continue;
    let value;
    if (GAME_INT_FIELDS.has(key)) value = num(raw, 0);
    else if (GAME_REAL_FIELDS.has(key)) value = num(raw, 59.94);
    else if (key === 'down_state' || key === 'roster_a_id' || key === 'roster_b_id')
      value = nullableStr(raw);
    else if (key === 'capture_mode') value = String(raw).toUpperCase() === 'VIDEO' ? 'VIDEO' : 'PHOTO';
    else if (key === 'status') value = String(raw).toLowerCase() === 'completed' ? 'completed' : 'active';
    else value = str(raw);
    sets.push(`${key} = ?`);
    binds.push(value);
  }

  if (!sets.length) return fail('No patchable fields supplied.');

  sets.push('updated_at = ?');
  binds.push(nowIso());
  binds.push(id);

  await env.DB.prepare(`UPDATE games SET ${sets.join(', ')} WHERE id = ?`).bind(...binds).run();

  const game = await env.DB.prepare('SELECT * FROM games WHERE id = ?').bind(id).first();
  return json({ ok: true, game });
}

async function deleteGame(env, id) {
  const existing = await env.DB.prepare('SELECT id FROM games WHERE id = ?').bind(id).first();
  if (!existing) return fail('Game not found.', 404);

  await env.DB.batch([
    env.DB.prepare('DELETE FROM events WHERE game_id = ?').bind(id),
    env.DB.prepare('DELETE FROM games WHERE id = ?').bind(id),
  ]);

  return json({ ok: true, deleted: id });
}

async function getGameFull(env, id) {
  const game = await env.DB.prepare('SELECT * FROM games WHERE id = ?').bind(id).first();
  if (!game) return fail('Game not found.', 404);

  const { results } = await env.DB.prepare(
    'SELECT * FROM events WHERE game_id = ? ORDER BY epoch_ms ASC'
  )
    .bind(id)
    .all();

  return json({ ok: true, game, events: results || [] });
}

async function getGameEvents(env, id, after) {
  const game = await env.DB.prepare(
    `SELECT id, sport, title, team_a_name, team_b_name, score_a, score_b, period,
            down_state, camera_name, capture_mode, status, camera_offset_ms,
            timecode_fps, drop_frame, updated_at
       FROM games WHERE id = ?`
  )
    .bind(id)
    .first();

  if (!game) return fail('Game not found.', 404);

  const { results } = await env.DB.prepare(
    'SELECT * FROM events WHERE game_id = ? AND epoch_ms > ? ORDER BY epoch_ms ASC LIMIT 500'
  )
    .bind(id, num(after, 0))
    .all();

  return json({
    ok: true,
    game,
    events: results || [],
    server_ms: Date.now(),
  });
}

/* ------------------------------------------------------------------ *
 * EVENTS
 * ------------------------------------------------------------------ */

async function createEvent(env, body) {
  const gameId = nullableStr(body.game_id);
  if (!gameId) return fail('game_id is required.');

  const game = await env.DB.prepare('SELECT * FROM games WHERE id = ?').bind(gameId).first();
  if (!game) return fail('Game not found.', 404);

  const epochMs = num(body.epoch_ms, Date.now());
  const d = new Date(epochMs);
  const event = {
    id: str(body.id) || uid('e'),
    game_id: gameId,
    sport: str(body.sport) || game.sport,
    team: ['A', 'B', 'NONE'].includes(str(body.team).toUpperCase())
      ? str(body.team).toUpperCase()
      : 'NONE',
    jersey_number: nullableStr(body.jersey_number),
    player_name: nullableStr(body.player_name),
    subject_tag: str(body.subject_tag, 'PLAYER'),
    action_type: str(body.action_type, 'MARK TIMESTAMP'),
    rating: Math.min(5, Math.max(1, num(body.rating, 3))),
    camera_name: str(body.camera_name) || game.camera_name,
    capture_mode:
      String(body.capture_mode || game.capture_mode).toUpperCase() === 'VIDEO' ? 'VIDEO' : 'PHOTO',
    points_delta: num(body.points_delta, 0),
    period: str(body.period) || game.period,
    down_state: nullableStr(body.down_state),
    event_iso: str(body.event_iso) || d.toISOString(),
    wall_time_display:
      str(body.wall_time_display) ||
      `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(
        d.getSeconds()
      ).padStart(2, '0')}`,
    timecode_hmsf: str(body.timecode_hmsf, '00:00:00:00'),
    duration_frames: num(body.duration_frames, 0),
    epoch_ms: epochMs,
    note: str(body.note),
  };

  await env.DB.prepare(
    `INSERT OR REPLACE INTO events
      (id, game_id, sport, team, jersey_number, player_name, subject_tag, action_type,
       rating, camera_name, capture_mode, points_delta, period, down_state, event_iso,
       wall_time_display, timecode_hmsf, duration_frames, epoch_ms, note)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
  )
    .bind(
      event.id,
      event.game_id,
      event.sport,
      event.team,
      event.jersey_number,
      event.player_name,
      event.subject_tag,
      event.action_type,
      event.rating,
      event.camera_name,
      event.capture_mode,
      event.points_delta,
      event.period,
      event.down_state,
      event.event_iso,
      event.wall_time_display,
      event.timecode_hmsf,
      event.duration_frames,
      event.epoch_ms,
      event.note
    )
    .run();

  let updatedGame = game;
  if (event.points_delta !== 0 && (event.team === 'A' || event.team === 'B')) {
    const col = event.team === 'A' ? 'score_a' : 'score_b';
    await env.DB.prepare(
      `UPDATE games SET ${col} = MAX(0, ${col} + ?), updated_at = ? WHERE id = ?`
    )
      .bind(event.points_delta, nowIso(), gameId)
      .run();
    updatedGame = await env.DB.prepare('SELECT * FROM games WHERE id = ?').bind(gameId).first();
  }

  return json({ ok: true, event, game: updatedGame }, 201);
}

async function deleteEvent(env, id) {
  const event = await env.DB.prepare('SELECT * FROM events WHERE id = ?').bind(id).first();
  if (!event) return fail('Event not found.', 404);

  await env.DB.prepare('DELETE FROM events WHERE id = ?').bind(id).run();

  let game = null;
  if (event.points_delta && (event.team === 'A' || event.team === 'B')) {
    const col = event.team === 'A' ? 'score_a' : 'score_b';
    await env.DB.prepare(
      `UPDATE games SET ${col} = MAX(0, ${col} - ?), updated_at = ? WHERE id = ?`
    )
      .bind(event.points_delta, nowIso(), event.game_id)
      .run();
  }
  game = await env.DB.prepare('SELECT * FROM games WHERE id = ?').bind(event.game_id).first();

  return json({ ok: true, deleted: id, event, game });
}

/* ------------------------------------------------------------------ *
 * ROSTERS
 * ------------------------------------------------------------------ */

function normalisePlayers(raw) {
  let list = raw;
  if (typeof list === 'string') {
    try {
      list = JSON.parse(list);
    } catch {
      list = [];
    }
  }
  if (!Array.isArray(list)) return [];
  return list
    .map((p) => ({
      jersey: str(p?.jersey ?? p?.number ?? '').trim(),
      name: str(p?.name ?? '').trim(),
      position: str(p?.position ?? '').trim(),
    }))
    .filter((p) => p.jersey || p.name);
}

async function listRosters(env) {
  const { results } = await env.DB.prepare(
    'SELECT * FROM rosters ORDER BY team_name COLLATE NOCASE ASC'
  ).all();
  return json({
    ok: true,
    rosters: (results || []).map((r) => ({ ...r, players: normalisePlayers(r.players_json) })),
  });
}

async function saveRoster(env, body) {
  const now = nowIso();
  const players = normalisePlayers(body.players ?? body.players_json);
  const roster = {
    id: str(body.id) || uid('r'),
    team_name: str(body.team_name, 'Untitled team').trim() || 'Untitled team',
    sport: str(body.sport, 'Football'),
    players_json: JSON.stringify(players),
    created_at: str(body.created_at) || now,
    updated_at: now,
  };

  const existing = await env.DB.prepare('SELECT id, created_at FROM rosters WHERE id = ?')
    .bind(roster.id)
    .first();

  if (existing) {
    await env.DB.prepare(
      'UPDATE rosters SET team_name = ?, sport = ?, players_json = ?, updated_at = ? WHERE id = ?'
    )
      .bind(roster.team_name, roster.sport, roster.players_json, roster.updated_at, roster.id)
      .run();
    roster.created_at = existing.created_at;
  } else {
    await env.DB.prepare(
      'INSERT INTO rosters (id, team_name, sport, players_json, created_at, updated_at) VALUES (?,?,?,?,?,?)'
    )
      .bind(
        roster.id,
        roster.team_name,
        roster.sport,
        roster.players_json,
        roster.created_at,
        roster.updated_at
      )
      .run();
  }

  return json({ ok: true, roster: { ...roster, players } }, existing ? 200 : 201);
}

async function deleteRoster(env, id) {
  const existing = await env.DB.prepare('SELECT id FROM rosters WHERE id = ?').bind(id).first();
  if (!existing) return fail('Roster not found.', 404);
  await env.DB.prepare('DELETE FROM rosters WHERE id = ?').bind(id).run();
  return json({ ok: true, deleted: id });
}

/* ------------------------------------------------------------------ *
 * GLOBAL REPORT
 * ------------------------------------------------------------------ */

async function globalReport(env, url) {
  const where = [];
  const binds = [];

  const map = {
    sport: 'e.sport',
    game_id: 'e.game_id',
    camera_name: 'e.camera_name',
    capture_mode: 'e.capture_mode',
    rating: 'e.rating',
    subject_tag: 'e.subject_tag',
    action_type: 'e.action_type',
    team: 'e.team',
  };

  for (const [param, column] of Object.entries(map)) {
    const value = url.searchParams.get(param);
    if (value === null || value === '') continue;
    if (param === 'capture_mode') {
      where.push(`${column} = ?`);
      binds.push(value.toUpperCase());
    } else if (param === 'rating') {
      where.push(`${column} = ?`);
      binds.push(num(value, 0));
    } else {
      where.push(`${column} = ?`);
      binds.push(value);
    }
  }

  const minRating = url.searchParams.get('min_rating');
  if (minRating) {
    where.push('e.rating >= ?');
    binds.push(num(minRating, 0));
  }

  const sql = `SELECT e.*, g.title AS game_title, g.team_a_name, g.team_b_name,
                      g.location, g.start_datetime, g.status AS game_status
                 FROM events e
            LEFT JOIN games g ON g.id = e.game_id
                ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
             ORDER BY e.epoch_ms DESC
                LIMIT 20000`;

  const { results } = await env.DB.prepare(sql).bind(...binds).all();
  const events = results || [];

  const stats = {
    total: events.length,
    hero_shots: events.filter((e) => e.action_type === 'HERO SHOT').length,
    reel_clips: events.filter((e) => e.action_type === 'REEL CLIP').length,
    scores: events.filter((e) => e.action_type === 'SCORE').length,
    five_star: events.filter((e) => e.rating >= 5).length,
  };

  return json({ ok: true, events, stats });
}

async function resetAll(env, url, body) {
  const token = url.searchParams.get('confirm') || body?.confirm;
  if (token !== 'WIPE_ALL_DATA') {
    return fail(
      'Destructive operation. Re-send with confirm=WIPE_ALL_DATA after the two-step confirmation.',
      428
    );
  }

  const evCount = await env.DB.prepare('SELECT COUNT(*) AS c FROM events').first();
  const gCount = await env.DB.prepare('SELECT COUNT(*) AS c FROM games').first();

  await env.DB.batch([
    env.DB.prepare('DELETE FROM events'),
    env.DB.prepare('DELETE FROM games'),
  ]);

  return json({
    ok: true,
    deleted_events: evCount?.c ?? 0,
    deleted_games: gCount?.c ?? 0,
    rosters_preserved: true,
  });
}

/* ------------------------------------------------------------------ *
 * ROUTER
 * ------------------------------------------------------------------ */

export async function onRequest(context) {
  const { request, env, params } = context;
  const method = request.method.toUpperCase();

  if (method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

  if (!env.DB) {
    return fail(
      'D1 binding "DB" is not configured. Add the D1 binding named DB to this Pages project.',
      500
    );
  }

  const raw = params?.path;
  const segs = (Array.isArray(raw) ? raw : raw ? [raw] : []).filter(Boolean).map(String);
  const url = new URL(request.url);

  try {
    /* ---- health ---- */
    if (segs[0] === 'health' && segs.length === 1 && method === 'GET') {
      const ping = await env.DB.prepare('SELECT 1 AS ok').first();
      return json({ ok: true, db: ping?.ok === 1, time: nowIso() });
    }

    /* ---- global report ---- */
    if (segs[0] === 'global-report') {
      if (segs[1] === 'reset' && method === 'DELETE') {
        const body = await readJson(request).catch(() => ({}));
        return await resetAll(env, url, body);
      }
      if (segs.length === 1 && method === 'GET') return await globalReport(env, url);
      return fail('Unsupported global-report route.', 404);
    }

    /* ---- games ---- */
    if (segs[0] === 'games') {
      if (segs.length === 1) {
        if (method === 'GET') return await listGames(env);
        if (method === 'POST') return await createGame(env, await readJson(request));
        return fail('Method not allowed.', 405);
      }

      const id = decodeURIComponent(segs[1]);

      if (segs.length === 2) {
        if (method === 'PATCH') return await patchGame(env, id, await readJson(request));
        if (method === 'DELETE') return await deleteGame(env, id);
        if (method === 'GET') return await getGameFull(env, id);
        return fail('Method not allowed.', 405);
      }

      if (segs.length === 3 && segs[2] === 'full' && method === 'GET') {
        return await getGameFull(env, id);
      }

      if (segs.length === 3 && segs[2] === 'events' && method === 'GET') {
        return await getGameEvents(env, id, url.searchParams.get('after'));
      }

      return fail('Unsupported games route.', 404);
    }

    /* ---- events ---- */
    if (segs[0] === 'events') {
      if (segs.length === 1 && method === 'POST') {
        return await createEvent(env, await readJson(request));
      }
      if (segs.length === 2 && method === 'DELETE') {
        return await deleteEvent(env, decodeURIComponent(segs[1]));
      }
      if (segs.length === 2 && method === 'GET') {
        const ev = await env.DB.prepare('SELECT * FROM events WHERE id = ?')
          .bind(decodeURIComponent(segs[1]))
          .first();
        return ev ? json({ ok: true, event: ev }) : fail('Event not found.', 404);
      }
      return fail('Unsupported events route.', 404);
    }

    /* ---- rosters ---- */
    if (segs[0] === 'rosters') {
      if (segs.length === 1) {
        if (method === 'GET') return await listRosters(env);
        if (method === 'POST') return await saveRoster(env, await readJson(request));
        return fail('Method not allowed.', 405);
      }
      const id = decodeURIComponent(segs[1]);
      if (segs.length === 2) {
        if (method === 'DELETE') return await deleteRoster(env, id);
        if (method === 'PATCH' || method === 'POST') {
          const body = await readJson(request);
          return await saveRoster(env, { ...body, id });
        }
        if (method === 'GET') {
          const roster = await env.DB.prepare('SELECT * FROM rosters WHERE id = ?').bind(id).first();
          return roster
            ? json({ ok: true, roster: { ...roster, players: normalisePlayers(roster.players_json) } })
            : fail('Roster not found.', 404);
        }
      }
      return fail('Unsupported rosters route.', 404);
    }

    return fail(`Unknown API route: /api/${segs.join('/')}`, 404);
  } catch (error) {
    const message = error?.message || 'Unexpected server error.';
    const isSchema = /no such table/i.test(message);
    return fail(
      isSchema
        ? `D1 schema missing: ${message}. Verify the rosters, games and events tables exist in the DB binding.`
        : message,
      isSchema ? 500 : 400
    );
  }
}
