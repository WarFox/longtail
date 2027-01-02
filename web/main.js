// Puts the pieces together: the engine runs the game, and this file runs the screens around it.
import { LONGTAIL_WASM } from './longtail-wasm.js';
import { createEngine, MODE, MOMENT, POWER } from './engine.js';
import { createRenderer } from './renderer.js';
import { createSound } from './sound.js';
import { createControls } from './controls.js';
import { createBoard, SEASON } from './board.js';
import { DRAGONS, MISSIONS, createQuests } from './quests.js';
import { challengeUrl, createChase, readChallenge } from './rivals.js';
import { load, save } from './store.js';

const $ = id => document.getElementById(id);
const fail = m => { $('fail').replaceChildren(Object.assign(document.createElement('span'), { textContent: m })); $('fail').hidden = false; };
const show = (id, on) => { $(id).hidden = !on; };
const WORLDS = [['Tulip Coast'], ['Mango Lagoon'], ['Candy Dusk'], ['Ember Hills', 'Rings show where rocks land'], ['Aurora Night', 'Gems light your way']];
const today = () => Math.floor(Date.now() / 864e5);
const dayName = day => new Date(day * 864e5).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
// Seasons by the player's own calendar. Tapping the title five times tries them on at any time.
const NONE = 0, CHRISTMAS = 1, NEW_YEAR = 2;
function seasonOf(d) {
  const m = d.getMonth() + 1, n = d.getDate();
  return (m === 12 && n === 31) || (m === 1 && n <= 3) ? NEW_YEAR : m === 12 && n >= 18 ? CHRISTMAS : NONE;
}
// On 31 December the wish is for the year about to start.
const yearAhead = d => d.getFullYear() + (d.getMonth() === 11 ? 1 : 0);
const POWERS = {
  fire: { name: 'Fire breath', hint: 'It aims itself', colour: '#ff5a1f', lasts: 5 },
  bubble: { name: 'Bubble', hint: 'It takes your next hit', colour: '#19b8e6', lasts: 1 },
  magnet: { name: 'Gem magnet', hint: 'Every gem counts double', colour: '#ff2f9e', lasts: 10 },
};
const MOMENTS = { comet: ['Catch the comet!', 'Stay on its tail'], whale: ['Whale!', 'Follow its leap to the gold'], stream: ['Slipstream!', 'Each hoop makes you faster'] };
const KEEP_FLIGHT_MS = 60 * 60e3, CHAIN_STEP = 12, TOP_MULTIPLIER = 9;

async function boot() {
  const bytes = Uint8Array.from(atob(LONGTAIL_WASM), c => c.charCodeAt(0));
  const engine = await createEngine(bytes);
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 0;
  const canvas = $('c'), surges = [...document.querySelectorAll('.surge')];
  const renderer = createRenderer(canvas, engine, calm), sound = createSound(engine, load('muted', 0) === 1);
  const controls = createControls(canvas, surges, 1), quests = createQuests({ load, save });
  const dare = readChallenge(location.search, today());
  const board = createBoard({ load, save, onNews: who => { taker = who; showNews(); }, onSeason: news => { seasonal = news; showNews(); }, onLast: honour });
  // One piece of news at a time, in a slim strip under the logo, so the dragon's face stays clear.
  function tell(news) {
    $('news').replaceChildren(...(news ? [Object.assign(document.createElement('b'), { textContent: news[0] }), Object.assign(document.createElement('span'), { textContent: news[1] })] : []));
  }
  $('news').onclick = () => { if (!$('leaders').hidden) $('leaders').click(); };
  engine.reset(7, { mode: MODE.title });

  let screen = 'title', paused = false, ready = false, lockedUntil = 0, clock = 0;
  let best = load('best-' + SEASON, 0), day = null, seed = 0;
  let shownScore = -1, multiplier = 1, surging = false, tipped = false, fighting = false;
  let chase = createChase([], null), shownRival = '', wins = { missions: [], dragons: [] };

  // ── a flight in progress ──
  // Saved every second, so a page update, a refresh or a closed tab doesn't end it.
  let saved = null, savedAt = 0;
  const usable = f => f && f.v === SEASON && f.at > Date.now() - KEEP_FLIGHT_MS && [f.score, f.dist, f.tail, f.meter, f.gems, f.chain].every(Number.isFinite) && f.score > 0 && f.tail > 0 ? f : null;
  function keep({ score, dist, tail, meter, gems, chain, patterns }) { savedAt = clock; saved = { v: SEASON, at: Date.now(), score, dist, tail, meter, gems, chain, patterns, seed, day, run: board.runId() }; save('flight', saved); }
  function forget() { saved = null; save('flight', null); }
  function offer(f) {
    if (screen !== 'title' || !usable(f) || saved?.at > f.at) return;
    saved = f; showPlay();
  }
  function showPlay() {
    if (!ready) return;
    $('play').disabled = false; $('play').textContent = saved ? `Carry on from ${Math.floor(saved.score).toLocaleString()}` : 'Fly';
    show('fresh', saved); show('daily', !saved);
    const d = load('daily'), done = d?.day === today() && d.season === SEASON;
    $('daily-note').textContent = done ? `Best today ${d.score.toLocaleString()}. Not for the season` : 'Today only, not for the season';
  }

  // ── rivals ──
  // The most personal news wins: someone took your place, then a challenge, then the season.
  let taker = null, seasonal = null;
  function showNews() {
    tell(taker ? [`${taker.name} took your number ${taker.place} spot`, `${taker.score.toLocaleString()}. Win it back?`]
      : dare ? [`${dare.name} dares you to beat ${dare.score.toLocaleString()}`, dare.day === null ? 'Tap Fly to try' : "On today's daily flight"] : seasonal);
  }
  function race(score) {
    const who = chase.passed(score), next = chase.next();
    if (who) { sound.play('ready', .8, 1.25); say(`You passed ${who.name}!`, chase.leading() ? "You're in the lead" : undefined); }
    const text = next ? `${next.name}, ${Math.max(0, next.score - Math.floor(score)).toLocaleString()} to go` : chase.leading() ? "You're in the lead" : '';
    if (text !== shownRival) $('rival').textContent = shownRival = text;
  }

  // ── last season's champion ──
  // Shown once, to anyone who has flown before. The winner's dragon wears a crown all season.
  function honour(last) {
    const [first, ...others] = last?.podium || []; if (!first) return;
    const wear = () => engine.crown(first.me ? 1 : 0); wear();
    const flown = board.name() || load('best-' + (SEASON - 1));
    if (screen !== 'title' || load('honoured') === last.season) return;
    save('honoured', last.season); if (!flown) return;
    $('finale-title').textContent = first.me ? `You're the Season ${last.season} champion!` : `Season ${last.season} champion`;
    $('finale-name').textContent = first.name; $('finale-score').textContent = first.score.toLocaleString();
    $('finale-next').replaceChildren(...others.map((r, i) => Object.assign(document.createElement('span'), { textContent: `${i + 2}. ${r.name}, ${r.score.toLocaleString()}` })));
    $('finale-note').textContent = first.me ? 'Your dragon wears the crown all season, and it shows beside your name.' : `The crown is ${first.name}'s all season. Win Season ${last.season + 1} and it's yours.`;
    $('finale-go').textContent = `Start Season ${last.season + 1}`;
    engine.crown(1); show('title', false); show('finale', true);
    $('finale-go').onclick = () => { wear(); sound.wake(); sound.play('surge', .8); show('finale', false); show('title', true); };
  }

  // ── missions and dragons ──
  let dragon = load('dragon', 0); if (!quests.unlocked(dragon)) dragon = 0;
  engine.skin(dragon);
  function showHangar() {
    const open = quests.open(), count = quests.earned(), next = DRAGONS.find(d => d.at > count);
    $('missions').replaceChildren(...(open.length ? open.map(m => {
      const li = document.createElement('li'), bar = document.createElement('b'), fill = document.createElement('i');
      fill.style.transform = `scaleX(${m.now / m.goal})`; bar.append(fill);
      li.append(Object.assign(document.createElement('span'), { textContent: m.text }), Object.assign(document.createElement('span'), { textContent: `${m.now.toLocaleString()} of ${m.goal.toLocaleString()}` }), bar);
      return li;
    }) : [Object.assign(document.createElement('li'), { textContent: "You've finished every mission" })]));
    $('mission-count').textContent = next ? `${count} of ${MISSIONS.length} done. ${next.at - count} more for the ${next.name} dragon.` : '';
    $('dragons').replaceChildren(...DRAGONS.map((d, i) => {
      const b = document.createElement('button'), dot = document.createElement('i'), has = quests.unlocked(i);
      dot.style.background = `linear-gradient(135deg, ${d.look.join(', ')})`; b.disabled = !has;
      b.append(dot, has ? d.name : `${d.at} missions`); b.setAttribute('aria-pressed', i === dragon); b.setAttribute('aria-label', has ? d.name : `${d.name}, locked until ${d.at} missions are done`);
      b.onclick = () => { engine.skin(dragon = i); save('dragon', i); sound.wake(); sound.play('ready', .8); showHangar(); };
      return b;
    }));
  }
  function progress(state) {
    const won = quests.check(state); if (!won) return;
    for (const m of won.missions) { wins.missions.push(m.text); say('Mission done!', m.text); }
    if (won.dragon) { wins.dragons.push(won.dragon.name); say('New dragon!', `${won.dragon.name} is waiting under Missions`); }
    sound.play('surge', .6, 1.3); buzz([20, 40, 20]);
  }

  // ── screens ──
  let poppedAt = 0;
  const pop = (text, hint) => { poppedAt = clock; const p = $('pop'); p.textContent = text; if (hint) p.append(Object.assign(document.createElement('small'), { textContent: hint })); p.classList.remove('on'); void p.offsetWidth; p.classList.add('on'); };
  // Good news goes in a small note near the bottom, one at a time, clear of the course ahead.
  let queue = [], toldAt = -9;
  const say = (head, line = '') => { queue.push([head, line]); };
  function speak() {
    if (!queue.length || clock - toldAt < 2.7) return;
    toldAt = clock; const [head, line] = queue.shift(), t = $('toast');
    t.replaceChildren(Object.assign(document.createElement('b'), { textContent: head }), line); t.classList.remove('on'); void t.offsetWidth; t.classList.add('on');
  }
  const enter = n => pop(...WORLDS[n % WORLDS.length]);
  const groove = () => fighting ? 'boss' : multiplier > 2 ? 'hot' : 'play';
  function start(from, daily = false) {
    if (!ready || performance.now() < lockedUntil) return;
    const flight = usable(from);
    day = flight ? flight.day ?? null : daily ? today() : null;
    // The date is the daily seed, so nobody needs a server to get the same course.
    seed = day ?? flight?.seed ?? (Math.random() * 4e9) >>> 0;
    const course = { daily: day !== null };
    board.started(flight?.run); sound.wake();
    // Passing people is only news from where this flight starts.
    chase = createChase(board.rows(day !== null), dare && (dare.day === null) === (day === null) ? dare : null); chase.passed(flight?.score || 0);
    quests.begin(day, flight); wins = { missions: [], dragons: [] }; queue = []; toldAt = -9; $('toast').classList.remove('on'); shownRival = ''; $('rival').textContent = ''; $('earned').replaceChildren();
    if (flight) engine.resume(seed, { patterns: 6, ...flight }, course); else { forget(); engine.reset(seed, course); }
    screen = 'play'; paused = false; multiplier = 1; surging = tipped = fighting = false; controls.drop();
    show('title', false); show('over', false); show('hud', true); show('pause', true); $('mult').textContent = '';
    document.activeElement?.blur?.();
    sound.mix('play'); sound.clear(); sound.play('ready', .8, .75);
    sound.restart();
    if (season && !flight) pop(wish(), day !== null ? `Daily flight, ${dayName(day)}` : undefined);
    else if (day !== null && !flight) pop('Daily flight', dayName(day)); else enter(engine.state().world);
  }
  function pause(on) {
    if (screen !== 'play' || on === paused) return;
    paused = on; if (!on) document.activeElement?.blur?.();
    show('paused', on); show('pause', !on);
    if (on) sound.rest(); else sound.wake();
  }
  function ended({ score, gems, chain }) {
    forget(); screen = 'over'; lockedUntil = performance.now() + 900;
    score = Math.floor(score);
    // The daily course keeps its own best, which starts again each day.
    const flown = day, last = load('daily'), old = flown === null ? best : last?.day === flown && last.season === SEASON ? last.score : 0;
    const top = score > old, mark = Math.max(score, old);
    if (top) { if (flown === null) save('best-' + SEASON, best = score); else save('daily', { day: flown, score, season: SEASON }); }
    sound.mix('over', .8); sound.dull();
    setTimeout(() => {
      if (screen !== 'over') return;
      show('hud', false); show('pause', false);
      $('verdict').textContent = (flown === null ? '' : 'Daily flight. ') + (top ? 'New best flight' : 'Your tail ran out');
      for (const [id, n] of [['fs', score], ['fb', mark], ['fg', gems], ['fc', chain]]) $(id).textContent = n.toLocaleString();
      const { missions, dragons } = wins;
      $('earned').replaceChildren(...[missions.length > 1 ? `${missions.length} missions done` : missions.length && `Mission done: ${missions[0]}`, ...dragons.map(d => `New dragon: ${d}`)].filter(Boolean).map(t => Object.assign(document.createElement('div'), { textContent: t })));
      sharing = { score, day: flown }; $('share').textContent = flown === null ? 'Challenge a friend' : 'Share your daily score'; $('share').className = flown === null ? '' : 'go alt';
      // Under the score for a daily flight, where it's seen without scrolling.
      if (flown === null) $('over').append($('share')); else $('slot').before($('share'));
      show('over', true); $('over').scrollTop = 0;
      board.ended({ score, gems, chain, day: flown });
    }, 1100);
  }
  let sharing = null;
  async function share() {
    const { score, day } = sharing, url = challengeUrl(board.site(), { name: board.name() || 'A friend', score, day });
    const text = day === null ? `I scored ${score.toLocaleString()} on Longtail. Can you beat it?` : `Longtail daily, ${dayName(day)}: ${score.toLocaleString()}. Same course for everyone, today only. Beat me!`;
    try {
      if (navigator.share) await navigator.share({ title: 'Longtail', text, url });
      else { await navigator.clipboard.writeText(`${text} ${url}`); $('share').textContent = 'Link copied'; }
    } catch (e) { if (e.name !== 'AbortError') $('share').textContent = "Couldn't share from this browser"; }
  }
  function setMute(on) { sound.mute(on); $('waves').style.display = on ? 'none' : ''; $('mute').setAttribute('aria-pressed', on); save('muted', on ? 1 : 0); if (!on && !paused && screen === 'play') sound.wake(); }
  function setSteer(v) {
    v = Math.min(200, Math.max(50, Math.round(+v / 10) * 10 || 100));
    controls.strength(v / 100); $('steer-in').value = v; $('steer-v').textContent = v + '%';
  }

  // ── seasons ──
  let season = NONE, taps = 0;
  const wish = () => season === CHRISTMAS ? 'Merry Christmas!' : season === NEW_YEAR ? `Happy New Year ${yearAhead(new Date())}!` : '';
  const TAGLINE = $('tagline').textContent;
  function dress(s) { season = s; engine.festive(s); sound.festive(s); $('tagline').textContent = wish() || TAGLINE; $('tagline').className = s ? 'big' : ''; }
  $('logo').onclick = () => { if (++taps % 5 === 0) { dress((season + 1) % 3); sound.wake(); sound.play('ready', .8); } };

  $('made').onclick = () => document.activeElement?.blur?.();
  $('play').onclick = () => start(saved);
  $('fresh').onclick = () => start(); $('daily').onclick = () => start(null, true);
  $('share').onclick = share;
  $('hangar-open').onclick = () => { showHangar(); show('hangar', true); $('hangar').scrollTop = 0; };
  $('hangar-back').onclick = () => show('hangar', false);
  $('again').onclick = () => start(null, day !== null);
  $('pause').onclick = () => pause(true); $('resume').onclick = () => pause(false);
  $('mute').onclick = e => { setMute(!sound.muted()); e.currentTarget.blur(); };
  $('steer-in').addEventListener('input', e => { setSteer(e.target.value); save('steer', +e.target.value); });
  addEventListener('keydown', e => {
    if (e.repeat || (e.target.tagName === 'INPUT' && !(e.target.type === 'range' && e.code === 'Escape'))) return;
    if (e.code === 'Space' || e.code === 'Enter') {
      if (screen === 'play') { if (!paused) { controls.surge(); e.preventDefault(); } }
      else if (!document.activeElement?.matches('button, a') && $('hangar').hidden && $('finale').hidden && $('lead').hidden) { e.preventDefault(); start(screen === 'title' ? saved : null, screen === 'over' && day !== null); }
    }
    if (e.code === 'Escape' || e.code === 'KeyP') pause(!paused);
    if (e.code === 'KeyM') setMute(!sound.muted());
  });
  // A call, a lock screen or another app can stop the sound; the next touch brings it back.
  for (const k of ['pointerup', 'touchend', 'keydown']) addEventListener(k, () => { if (!paused && sound.asleep()) sound.wake(); }, { passive: true });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(true); sound.rest(); } else if (screen !== 'play' && sound.asleep()) sound.wake(); });
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); fail('The graphics context was lost. Reload to keep playing.'); });
  if (matchMedia('(pointer:fine)').matches) $('how').textContent = 'Move the mouse or use the arrow keys. Space to surge.';

  // ── what the game tells us ──
  let huntedAt = -9;
  const buzz = p => navigator.vibrate?.(p);
  const REACT = {
    gem: v => sound.gem(v),
    hoop: () => { sound.play('hoop', .7); buzz(8); },
    hit: () => { sound.play('hit'); sound.knock(); buzz(60); pop('Ouch!'); },
    surge: () => { sound.play('surge'); sound.mix('surge', .08); buzz([20, 30, 50]); pop('Surge!'); },
    smash: () => { sound.play('smash', .75, .9 + Math.random() * .3); buzz(20); },
    near: () => { sound.play('near', .9); if (clock - poppedAt > 2) pop('Close!'); },
    // Let a win be read before the next world's name replaces it.
    world: v => { if (fighting) { fighting = false; sound.mix(groove(), .3); } if (clock - poppedAt > 1.8) enter(v); else setTimeout(() => { if (screen === 'play' && !paused) enter(v); }, 1900); },
    ready: () => { sound.play('ready', .9); if (!tipped) { tipped = true; pop(controls.touching() ? 'Tap Surge!' : 'Press space!'); } },
    gold: v => { sound.gem(v); sound.play('hoop', .5, 1.5); buzz(15); pop(season === CHRISTMAS ? 'A present!' : 'Gold!'); },
    boss: () => { sound.play('hit', .7, .6); buzz([40, 60, 40]); pop('Thorn serpent!', 'Dodge its body, then smash its face'); fighting = true; sound.mix(groove(), .3); },
    ram: () => { sound.play('ready', 1, .75); pop('Ram it!', 'Fly into the gold target'); },
    slain: (v, state) => { sound.play('smash', 1, .7); sound.play('surge'); buzz([60, 40, 120]); pop('Serpent smashed!', `+${v.toLocaleString()} and ${state.meter >= 1 ? 'a full surge' : 'some surge'}`); fighting = false; sound.mix(groove(), .3); },
    power: v => { const p = POWERS[POWER[v]]; sound.play('ready', 1, 1.2); sound.play('hoop', .6, .8); buzz(25); pop(p.name + '!', p.hint); },
    saved: () => { sound.play('smash', .9, 1.3); sound.knock(); buzz(40); pop('Bubble burst!', 'It saved your tail'); },
    moment: v => { sound.play('surge', .7, v === 2 ? .7 : 1.15); buzz(20); pop(...MOMENTS[MOMENT[v]]); },
    comet: v => { sound.play('surge'); sound.play('hoop', .8, 1.5); buzz([30, 30, 60]); pop('Comet caught!', `+${v.toLocaleString()} and fire breath`); },
    // Only the first of a hunt is announced.
    hunt: () => { sound.play('near', 1, .6); buzz(30); if (clock - huntedAt > 5) pop('Thorn hunter!', 'Grab a gem to shake it off'); huntedAt = clock; },
    over: (v, state) => { sound.play('over'); buzz(150); ended(state); },
  };
  let shownPowers = '';
  function hud(s) {
    const score = Math.floor(s.score); if (score !== shownScore) $('score').textContent = (shownScore = score).toLocaleString();
    $('tail').firstChild.style.transform = `scaleX(${s.tail})`;
    const on = [['fire', s.fire], ['bubble', s.shield], ['magnet', s.magnet]].filter(p => p[1] > 0), key = on.map(p => p[0]).join();
    if (key !== shownPowers) {
      shownPowers = key;
      $('powers').replaceChildren(...on.map(([k]) => { const d = document.createElement('div'), i = document.createElement('i'), t = document.createElement('span'); i.style.background = POWERS[k].colour; t.textContent = POWERS[k].name; d.append(i, t); return d; }));
    }
    on.forEach(([k, left], i) => { $('powers').children[i].firstChild.style.transform = `scaleX(${Math.min(1, left / POWERS[k].lasts)})`; });
    for (const b of surges) { b.style.setProperty('--m', s.meter); b.classList.toggle('ready', s.meter >= 1 && s.surge <= 0); }
    const m = Math.min(TOP_MULTIPLIER, 1 + Math.floor(s.combo / CHAIN_STEP)), now = s.surge > 0;
    if (m !== multiplier) $('mult').textContent = m > 1 ? '×' + m : '';
    if (!now && (m !== multiplier || surging)) { multiplier = m; sound.mix(groove(), .4); }
    multiplier = m; surging = now;
  }

  // ── one frame ──
  function step(dt, auto = 0) {
    clock += dt;
    const events = engine.step({ ...controls.take(), dt, auto, calm, music: sound.time() ?? clock, aspect: innerWidth / innerHeight });
    const state = engine.state();
    for (const { kind, value } of events) { quests.event(kind); REACT[kind]?.(value, state); }
    if (screen === 'play') { race(state.score); progress(state); speak(); if (clock - savedAt > 1) keep(state); hud(state); }
    return state;
  }
  let last = 0;
  function loop(now) {
    if (dev.manual) return;
    requestAnimationFrame(loop);
    const ms = Math.max(0, now - last); last = now; if (paused || document.hidden || !ms) return;
    // Slow frames are split into short steps, so the game keeps its speed.
    const t = Math.min(ms, 200), k = Math.ceil(t / 34);
    for (let i = 0; i < k; i++) step(t / k / 1000);
    renderer.render(); if (ready && ms < 2000) renderer.govern(ms);
  }
  // For the browser tests: `manual` stops the clock so they can step it themselves.
  const dev = window.longtail = { manual: false, step, start, state: engine.state, render: renderer.render, level: renderer.level, govern: renderer.govern, card: renderer.card };

  $('weight').textContent = `, ${Math.round(bytes.length / 1024)} KB of WebAssembly`;
  show('slow', renderer.software); setMute(sound.muted()); setSteer(load('steer', 100));
  dress(seasonOf(new Date())); showNews();
  offer(load('flight'));
  const hot = window.claude?.hot;
  hot?.snapshot?.(() => ({ flight: saved })); hot?.ready ? hot.ready(d => offer(d?.flight)) : offer(hot?.data?.flight);
  renderer.render(); requestAnimationFrame(loop);
  try { await sound.prepare(p => { $('play').textContent = `Tuning up ${Math.round(p * 100)}%`; }); } catch (e) { console.warn('sound is off:', e); }
  ready = true; showPlay();
}
boot().catch(e => { console.error(e); fail(e.friendly || 'Longtail could not start: ' + e.message); });
