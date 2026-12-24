// Longtail's leaderboard. The page itself is served from web/ as static assets.
//   POST /api/run    -> { run }          a signed start time, taken when a flight begins
//   POST /api/score  { run, player, name, score, gems, chain } -> board
//   POST /api/name   { player, name }    -> board
//   POST /api/board  { player }          -> board
// board = { today: [row], all: [row], rank }, row = { name, score, me }
const json = (data, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store' } });
const bad = (error, status = 400) => json({ error }, status);
const enc = new TextEncoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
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
const whole = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;

async function board(env, player) {
  const midnight = new Date().setUTCHours(0, 0, 0, 0);
  // One row per player: SQLite takes `name` from the row that holds the MAX.
  const q = since => env.DB.prepare('SELECT player, name, MAX(score) AS score FROM runs WHERE at >= ? GROUP BY player ORDER BY score DESC, at LIMIT ?').bind(since, TOP);
  const [today, all, rank] = await env.DB.batch([q(midnight), q(0),
    env.DB.prepare('SELECT 1 + COUNT(DISTINCT player) AS rank, (SELECT MAX(score) FROM runs WHERE player = ?1) AS best FROM runs WHERE score > (SELECT MAX(score) FROM runs WHERE player = ?1)').bind(player || '')]);
  const rows = r => r.results.map(x => ({ name: x.name, score: x.score, me: x.player === player }));
  const mine = rank.results[0];
  return { today: rows(today), all: rows(all), rank: mine.best === null ? null : mine.rank };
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
  // No flight can earn faster than this. The best measured run makes about 520 points a second.
  const s = ms / 1000;
  if (b.score > 500 + s * 1000 || b.gems > 10 + s * 8 || b.chain > 20 + s * 12) return bad("That score came in faster than a dragon can fly, so it wasn't saved.", 403);
  await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO runs (id, player, name, score, gems, chain, at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id, player, name, b.score, b.gems, b.chain, Date.now()),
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
