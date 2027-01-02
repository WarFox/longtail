// The leaderboard panel. It only appears where the Worker's API answers, so the game still runs
// as plain static files anywhere else.
import { overtaken } from './rivals.js';
import { seasonEnds, seasonNews } from './season.js';
// Raise with SEASON in server/worker.js when a change to the rules makes old scores unfair.
export const SEASON = 3;
const SITE = 'https://longtail.warfox.workers.dev/';
export function createBoard({ load, save, onNews, onSeason, onLast }) {
  const $ = id => document.getElementById(id);
  const mem = {}, store = { get(k) { try { return localStorage.getItem(k) ?? mem[k]; } catch { return mem[k]; } }, set(k, v) { mem[k] = v; try { localStorage.setItem(k, v); } catch {} } };
  const call = async (path, body = {}) => {
    const r = await fetch('api/' + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
    const d = await r.json(); if (!r.ok) throw Error(d.error || 'Something went wrong'); return d;
  };
  let player = store.get('longtail-player');
  if (!player) { const b = crypto.getRandomValues(new Uint8Array(16)), h = [...b].map(x => x.toString(16).padStart(2, '0')).join(''); player = h.replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5'); store.set('longtail-player', player); }
  // A ready-made name, so nobody has to type their own. All fit the 14-letter limit.
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const invent = () => pick(['Brave', 'Lucky', 'Sunny', 'Swift', 'Cosmic', 'Mango', 'Velvet', 'Golden', 'Turbo', 'Misty']) + ' ' + pick(['Comet', 'Koi', 'Otter', 'Falcon', 'Dragon', 'Tulip', 'Whale', 'Gecko', 'Rocket', 'Panda']);
  const TABS = ['daily', 'endless'];
  let live = false, tab = 'endless', data = { daily: { rows: [], rank: null }, endless: { rows: [], rank: null }, last: null }, run = null, runId = null, flight = null;

  function draw() {
    const { rows, rank } = data[tab];
    $('rows').replaceChildren(...(rows.length ? rows.map((r, i) => {
      const li = document.createElement('li'); if (r.me) li.className = 'me';
      // Say why, when two players share a score.
      const tied = rows.some((o, k) => k !== i && o.score === r.score);
      [String(i + 1), r.name, r.score.toLocaleString() + (tied ? `, chain ${r.chain.toLocaleString()}` : '')].forEach(t => { const s = document.createElement('span'); s.textContent = t; li.append(s); });
      if (r.crown) li.children[1].append($('crown-icon').content.cloneNode(true));
      return li;
    }) : [Object.assign(document.createElement('li'), { className: 'none', textContent: tab === 'daily' ? "Nobody has flown today's course yet. Be the first." : 'No flights yet. Be the first.' })]));
    for (const t of TABS) $('tab-' + t).setAttribute('aria-pressed', t === tab);
    $('rank').textContent = rank ? `You're number ${rank.toLocaleString()} ${tab === 'daily' ? "on today's course" : 'this season'}` : '';
    const won = data.last?.podium[0];
    $('champion').textContent = tab === 'endless' && won ? `Season ${data.last.season} champion: ${won.name}, ${won.score.toLocaleString()}` : '';
    $('daily-rule').hidden = tab !== 'daily';
    $('ends').textContent = tab === 'daily' ? '' : seasonEnds(data, Date.now());
  }
  // Your place is remembered, so next time you can be told who has taken it.
  const remember = () => { if (data.endless.rank) save('seen', { season: SEASON, rank: data.endless.rank }); };
  const say = t => { $('note').textContent = t; };
  const asking = on => { $('sign').hidden = !on; $('rename').hidden = on || !store.get('longtail-name'); };
  async function send() {
    const name = store.get('longtail-name');
    try {
      if (flight) { say('Saving your score'); const f = flight; const id = await f.run; if (!id) throw Error("This flight couldn't be ranked. The next one can."); data = await call('score', { run: id, player, name, season: SEASON, ...f.st }); if (flight === f) flight = null; }
      else data = await call('name', { player, name });
      say(''); asking(false); draw(); remember();
    } catch (e) { say(e.name === 'TimeoutError' || e instanceof TypeError ? "Couldn't reach the leaderboard. Try again." : e.message); asking(true); }
  }
  $('sign').addEventListener('submit', e => { e.preventDefault(); store.set('longtail-name', $('name').value.trim()); $('name').blur(); send(); });
  $('dice').onclick = () => { $('name').value = invent(); };
  $('rename').onclick = () => { asking(true); $('name').focus(); };
  for (const t of TABS) $('tab-' + t).onclick = () => { tab = t; draw(); };
  const open = on => { $('board').hidden = !on; };
  $('leaders').onclick = async () => { $('lead').append($('board')); say(''); asking(false); open(true); $('lead').hidden = false; draw(); try { data = await call('board', { player }); draw(); remember(); onNews(null); } catch { say("Couldn't reach the leaderboard."); } };
  $('back').onclick = () => { $('lead').hidden = true; };
  if (location.protocol.startsWith('http')) call('board', { player }).then(d => { data = d; live = true; $('leaders').hidden = false; draw(); onLast(d.last); onSeason(seasonNews({ ...d, rows: d.endless.rows }, Date.now())); onNews(overtaken(load('seen'), SEASON, d.endless)); if (!load('seen')) remember(); }).catch(() => {});

  return {
    // A resumed flight keeps the run id it took off with.
    started(old) { flight = null; $('lead').hidden = true; runId = old || null; run = old ? Promise.resolve(old) : live ? call('run').then(d => runId = d.run).catch(() => null) : null; },
    runId: () => runId,
    rows: daily => data[daily ? 'daily' : 'endless'].rows,
    name: () => store.get('longtail-name') || null,
    site: () => live ? location.origin + '/' : SITE,
    ended(st) {
      if (!live) return;
      tab = st.day == null ? 'endless' : 'daily';
      $('slot').append($('board')); open(true); say('');
      flight = { run, st }; const name = store.get('longtail-name'); $('name').value = name || invent();
      draw(); if (name) { asking(false); send(); } else asking(true);
    },
  };
}
