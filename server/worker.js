// Longtail's leaderboard. The page itself is served from web/ as static assets.
//   POST /api/run    -> { run }          a signed start time, taken when a flight begins
//   POST /api/score  { run, player, name, score, gems, chain, day, season } -> board
//                    `day` is set for a daily flight: days since 1970, UTC
//   POST /api/name   { player, name }    -> board
//   POST /api/board  { player }          -> board
// board = { daily: { rows, rank }, endless: { rows, rank }, season, ends, last }, row = { name, score, chain, me, crown }
// `ends` is when the season closes (SEASON_ENDS in wrangler.jsonc), or null. A flight counts if it
// took off before then. `last` is last season's { season, podium }; its winner wears the crown.
// Equal scores are split by the longer chain, then by who got there first.
const json = (data, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store' } });
const bad = (error, status = 400) => json({ error }, status);
const enc = new TextEncoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
// Raise with SEASON in web/board.js when a change to the rules makes old scores unfair.
const SEASON = 3;
// What players see. SEASON 1 was the game's first hour, before anyone was told about seasons.
const SHOWN = SEASON - 1;
const TOP = 10, MAX_AGE = 2 * 3600e3;
const BLOCKED = /fuck|shit|cunt|nigg|fagg|rape|hitler|nazi|bitch|whore|slut/;

async function mac(env, text) {
  if (!env.RUN_SECRET) throw Error('RUN_SECRET is not set');
  const k = await crypto.subtle.importKey('raw', enc.encode(env.RUN_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  return { sign: async () => hex(await crypto.subtle.sign('HMAC', k, enc.encode(text))), check: sig => /^[0-9a-f]{64}$/.test(sig) && crypto.subtle.verify('HMAC', k, Uint8Array.from(sig.match(/../g), h => parseInt(h, 16)), enc.encode(text)) };
}
const who = async id => typeof id === 'string' && /^[0-9a-f-]{36}$/.test(id) ? hex(await crypto.subtle.digest('SHA-256', enc.encode(id))) : null;
function cleanName(n) {
  if (typeof n !== 'string') return null;
  n = n.normalize('NFKC').replace(/[^\p{L}\p{N} _.-]/gu, '').replace(/\s+/g, ' ').trim();
  const flat = n.toLowerCase().replace(/[013457]/g, c => 'oieast'['013457'.indexOf(c)]).replace(/[^a-z]/g, '');
  return n.length >= 2 && n.length <= 14 && !BLOCKED.test(flat) ? n : null;
}
const endOf = env => Date.parse(env.SEASON_ENDS || '') || null;
const whole = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;

const DAY = 864e5, dayOf = t => Math.floor(t / DAY);
async function board(env, player) {
  const today = dayOf(Date.now()), me = player || '';
  // Each player's best flight, then everyone in order. `daily IS ?` matches NULL too, so one query
  // serves both boards. It returns the top rows and, wherever it stands, the player's own.
  const ranked = (season, day, top) => env.DB.prepare(`
    WITH best AS (SELECT *, ROW_NUMBER() OVER (PARTITION BY player ORDER BY score DESC, chain DESC, at, id) AS n FROM runs WHERE season = ?1 AND daily IS ?2),
    placed AS (SELECT player, name, score, chain, ROW_NUMBER() OVER (ORDER BY score DESC, chain DESC, at, id) AS place FROM best WHERE n = 1)
    SELECT * FROM placed WHERE place <= ?3 OR player = ?4 ORDER BY place`).bind(season, day, top, me);
  const [a, b, c] = (await env.DB.batch([ranked(SEASON, today, TOP), ranked(SEASON, null, TOP), ranked(SEASON - 1, null, 3)])).map(r => r.results);
  const list = (rows, top) => rows.filter(x => x.place <= top).map(x => ({ name: x.name, score: x.score, chain: x.chain, me: x.player === player, crown: x.player === c[0]?.player }));
  const one = rows => ({ rows: list(rows, TOP), rank: rows.find(x => x.player === player)?.place ?? null });
  return { daily: one(a), endless: one(b), season: SHOWN, ends: endOf(env), last: { season: SHOWN - 1, podium: list(c, 3) } };
}

async function api(req, env, path) {
  if (req.method !== 'POST') return bad('use POST', 405);
  const origin = req.headers.get('origin');
  if (origin && origin !== new URL(req.url).origin) return bad('wrong origin', 403);
  const { success } = await env.LIMIT.limit({ key: req.headers.get('cf-connecting-ip') || 'local' });
  if (!success) return bad('slow down', 429);
  if (path === '/api/run') { const text = `${Date.now()}.${crypto.randomUUID()}`; return json({ run: `${text}.${await (await mac(env, text)).sign()}` }); }

  let b; try { b = JSON.parse((await req.text()).slice(0, 1000)); } catch { return bad('bad JSON'); }
  if (!b || typeof b !== 'object') return bad('bad JSON');
  const player = await who(b.player);
  if (path === '/api/board') return json(await board(env, player));
  if (!player) return bad('bad player');
  const name = cleanName(b.name);
  if (!name) return bad('Pick a name of 2 to 14 letters or numbers');
  if (path === '/api/name') { await env.DB.prepare('UPDATE runs SET name = ? WHERE player = ?').bind(name, player).run(); return json(await board(env, player)); }
  if (path !== '/api/score') return bad('not found', 404);

  const [t, id, sig] = String(b.run).split('.');
  if (!sig || !await (await mac(env, `${t}.${id}`)).check(sig)) return bad('bad run', 403);
  const ms = Date.now() - t;
  if (ms > MAX_AGE) return bad('that flight is too old', 403);
  if (!whole(b.score, 1e8) || !whole(b.gems, 1e6) || !whole(b.chain, 1e6)) return bad('bad score');
  if (b.season !== SEASON) return bad('The game has been updated. Reload the page to rank your flights.', 409);
  if (endOf(env) && t >= endOf(env)) return bad(`Season ${SHOWN} is over, so this flight isn't ranked. The next season starts soon.`, 409);
  const day = b.day ?? null;
  if (day !== null && day !== dayOf(+t)) return bad("That daily flight is over. Today's is a new course.", 409);
  // No flight can earn faster than this. `npm run balance` prints the best rate the test players reach.
  const s = ms / 1000;
  if (b.score > 2000 + s * 5000 || b.gems > 10 + s * 8 || b.chain > 40 + s * 20) return bad("That score came in faster than a dragon can fly, so it wasn't saved.", 403);
  await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO runs (id, player, name, score, gems, chain, at, daily, season, secs) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(id, player, name, b.score, b.gems, b.chain, Date.now(), day, SEASON, Math.round(s)),
    env.DB.prepare('UPDATE runs SET name = ? WHERE player = ?').bind(name, player)]);
  return json(await board(env, player));
}

export default {
  async fetch(req, env) {
    const path = new URL(req.url).pathname;
    if (!path.startsWith('/api/')) return env.ASSETS.fetch(req);
    try { return await api(req, env, path); } catch (e) { console.error(e); return bad('server error', 500); }
  },
};
