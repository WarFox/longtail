// Puts the pieces together: the engine runs the game, and this file runs the screens around it.
import { LONGTAIL_WASM } from './longtail-wasm.js';
import { createEngine, MODE } from './engine.js';
import { createRenderer } from './renderer.js';
import { createSound } from './sound.js';
import { createControls } from './controls.js';
import { createBoard, SEASON } from './board.js';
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
const KEEP_FLIGHT_MS = 60 * 60e3, CHAIN_STEP = 12, TOP_MULTIPLIER = 9;

async function boot() {
  const bytes = Uint8Array.from(atob(LONGTAIL_WASM), c => c.charCodeAt(0));
  const engine = await createEngine(bytes);
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 0;
  const canvas = $('c'), surges = [...document.querySelectorAll('.surge')];
  const renderer = createRenderer(canvas, engine, calm), sound = createSound(engine, load('muted', 0) === 1);
  const controls = createControls(canvas, surges, 1), board = createBoard({ onSeason: news => tell(news) });
  // One piece of news at a time, in a slim strip under the logo, so the dragon's face stays clear.
  function tell(news) {
    $('news').replaceChildren(...(news ? [Object.assign(document.createElement('b'), { textContent: news[0] }), Object.assign(document.createElement('span'), { textContent: news[1] })] : []));
  }
  $('news').onclick = () => $('leaders').click();
  engine.reset(7, { mode: MODE.title });

  let screen = 'title', paused = false, ready = false, lockedUntil = 0, clock = 0;
  let best = load('best-' + SEASON, 0), day = null, seed = 0;
  let shownScore = -1, multiplier = 1, surging = false, tipped = false, fighting = false;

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
    $('daily-note').textContent = `${dayName(today())}, ${done ? `your best ${d.score.toLocaleString()}` : 'same course for everyone'}`;
  }

  // ── screens ──
  let poppedAt = 0;
  const pop = (text, hint) => { poppedAt = clock; const p = $('pop'); p.textContent = text; if (hint) p.append(Object.assign(document.createElement('small'), { textContent: hint })); p.classList.remove('on'); void p.offsetWidth; p.classList.add('on'); };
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
      $('verdict').textContent = (flown === null ? '' : `Daily flight, ${dayName(flown)}. `) + (top ? 'New best flight' : 'Your tail ran out');
      for (const [id, n] of [['fs', score], ['fb', mark], ['fg', gems], ['fc', chain]]) $(id).textContent = n.toLocaleString();
      show('over', true); $('over').scrollTop = 0;
      board.ended({ score, gems, chain, day: flown });
    }, 1100);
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
  $('again').onclick = () => start(null, day !== null);
  $('pause').onclick = () => pause(true); $('resume').onclick = () => pause(false);
  $('mute').onclick = e => { setMute(!sound.muted()); e.currentTarget.blur(); };
  $('steer-in').addEventListener('input', e => { setSteer(e.target.value); save('steer', +e.target.value); });
  addEventListener('keydown', e => {
    if (e.repeat || (e.target.tagName === 'INPUT' && !(e.target.type === 'range' && e.code === 'Escape'))) return;
    if (e.code === 'Space' || e.code === 'Enter') {
      if (screen === 'play') { if (!paused) { controls.surge(); e.preventDefault(); } }
      else if (!document.activeElement?.matches('button, a')) { e.preventDefault(); start(screen === 'title' ? saved : null, screen === 'over' && day !== null); }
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
    slain: v => { sound.play('smash', 1, .7); sound.play('surge'); buzz([60, 40, 120]); pop('Serpent smashed!', `+${v.toLocaleString()} and a full surge`); fighting = false; sound.mix(groove(), .3); },
    over: (v, state) => { sound.play('over'); buzz(150); ended(state); },
  };
  function hud(s) {
    const score = Math.floor(s.score); if (score !== shownScore) $('score').textContent = (shownScore = score).toLocaleString();
    $('tail').firstChild.style.transform = `scaleX(${s.tail})`;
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
    for (const { kind, value } of events) REACT[kind]?.(value, state);
    if (screen === 'play') { if (clock - savedAt > 1) keep(state); hud(state); }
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
  dress(seasonOf(new Date()));
  offer(load('flight'));
  const hot = window.claude?.hot;
  hot?.snapshot?.(() => ({ flight: saved })); hot?.ready ? hot.ready(d => offer(d?.flight)) : offer(hot?.data?.flight);
  renderer.render(); requestAnimationFrame(loop);
  try { await sound.prepare(p => { $('play').textContent = `Tuning up ${Math.round(p * 100)}%`; }); } catch (e) { console.warn('sound is off:', e); }
  ready = true; showPlay();
}
boot().catch(e => { console.error(e); fail(e.friendly || 'Longtail could not start: ' + e.message); });
