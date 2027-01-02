// Flies whole games and renders the audio headlessly, through the same engine.js the page uses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createEngine, MODE } from '../web/engine.js';
import { DRAGONS, MISSIONS, createQuests } from '../web/quests.js';
import { challengeUrl, createChase, overtaken, readChallenge } from '../web/rivals.js';
import { seasonEnds, seasonNews, timeLeft } from '../web/season.js';
import { limit } from '../server/limits.js';
import { PLAYERS, play, median } from './players.mjs';

const engine = await createEngine(readFileSync(new URL('../longtail.wasm', import.meta.url)));
const DT = 1 / 60;
const drawable = () => assert.ok(engine.draw().uniforms.every(Number.isFinite), 'every uniform is finite');
function step(i, auto = 1) { return engine.step({ dt: DT, music: i * DT, aspect: .46, surge: auto, auto }); }
function fly(seed, auto, minutes) {
  engine.reset(seed); let i = 0, s;
  for (; i < minutes * 3600; i++) { step(i, auto); if (i % 30 === 0) drawable(); s = engine.state(); if (s.mode === MODE.over) break; }
  return { ...s, over: s.mode === MODE.over, seconds: i * DT };
}

test('every course can be cleared: perfect play survives two minutes', () => {
  for (const seed of [1, 2, 3, 4]) { const r = fly(seed, 1, 2); assert.ok(!r.over && r.dist > 5000, `seed ${seed}: ${JSON.stringify(r)}`); }
});
test('the difficulty suits people: beginners get a go, good players get a fight, nobody is safe', () => {
  const lasts = (who, minutes) => median(Array.from({ length: 9 }, (_, i) => play(engine, PLAYERS[who], i + 1, minutes).seconds));
  const t = { child: lasts('child', 3), casual: lasts('casual', 4), good: lasts('good', 8), ace: lasts('ace', 15) };
  const ok = t.child > 25 && t.casual > 50 && t.casual < 130 && t.good > t.casual * 1.25 && t.good < 360 && t.ace > t.good && t.ace < 890;
  assert.ok(ok, JSON.stringify(t));
});
test('honest flights stay well inside the leaderboard limits, however long they last', () => {
  let longest = 0;
  for (const seed of [6, 9, 30]) {
    engine.reset(seed);
    for (let i = 1; i <= 20 * 3600; i++) {
      step(i); if (i % 300) continue;
      const run = engine.state(), seconds = i * DT; longest = Math.max(longest, run.score);
      for (const k of ['score', 'gems', 'chain']) assert.ok(run[k] < limit(k, seconds) * .7, `seed ${seed} at ${seconds}s: ${k} ${run[k]}`);
      if (run.mode === MODE.over) break;
    }
  }
  // Short flights stay under limits that long ones break, so make sure a long one was flown.
  assert.ok(longest > 2e5, String(longest));
});
test('every world ends with a serpent that can be beaten', () => {
  engine.reset(3); let boss = 0, slain = 0;
  for (let i = 0; i < 7200 && engine.state().dist < 4000; i++) for (const e of step(i)) { boss += e.kind === 'boss'; slain += e.kind === 'slain'; }
  assert.equal(boss, 5); assert.ok(slain >= 4, `${slain} of ${boss} beaten`);
});
test('thorns hunt a dragon that stops collecting, and a gem calls them off', () => {
  // Parked at the bottom edge, in every mood but the first world's.
  const park = seed => { engine.reset(seed); const seen = { hunt: 0, hit: 0, first: 0 }; for (let i = 0; i < 6000 && engine.state().mode === MODE.play; i++) for (const e of engine.step({ dt: DT, music: i * DT, aspect: .46, mode: 1, ax: -.9, ay: .7 })) { if (e.kind in seen) seen[e.kind]++; if (e.kind === 'hunt') seen.first ||= engine.state().dist; } return seen; };
  for (const seed of [1, 2, 3]) { const r = park(seed); assert.ok(r.hunt > 1 && r.hit > 0 && r.first > 800, JSON.stringify(r)); }
  // Someone collecting as they go is left alone.
  let hunts = 0; engine.reset(4); for (let i = 0; i < 7200; i++) hunts += step(i).filter(e => e.kind === 'hunt').length;
  assert.ok(hunts < 3, String(hunts));
});
test('a surge is spent by smashing, and serpents stop handing out full ones', () => {
  engine.reset(5); let surging = 0, flying = 0, longest = 0, run = 0;
  for (let i = 0; i < 18000; i++) { step(i); const s = engine.state(); if (s.mode !== MODE.play) break; if (s.dist < 2400) continue; flying++; run = s.surge > 0 ? run + 1 : 0; surging += s.surge > 0; longest = Math.max(longest, run); }
  assert.ok(flying > 3000 && surging / flying < .45, `${surging} of ${flying}`); assert.ok(longest * DT < 7.5, String(longest * DT));
});
test('a saved flight carries on with its totals and is playable', () => {
  engine.resume(9, { score: 100214, dist: 7300, tail: .75, meter: .5, gems: 640, chain: 210, patterns: 80 });
  let s = engine.state(); assert.deepEqual([s.score, s.dist, s.tail, s.meter, s.gems, s.chain], [100214, 7300, .75, .5, 640, 210]);
  for (let i = 0; i < 1200; i++) { step(i); if (i % 30 === 0) drawable(); }
  s = engine.state(); assert.equal(s.mode, MODE.play); assert.ok(s.score > 105000 && s.dist > 8000, JSON.stringify(s));
});
test('a marathon flight never resets or loses score', () => {
  engine.reset(11); let last = 0;
  for (let i = 0; i < 40 * 3600; i++) {
    step(i); const s = engine.state();
    // This is about time, not skill: start again from the same totals before the tail runs out.
    if (s.tail < .4) engine.resume(i, { ...s, tail: 1 });
    assert.ok(s.score >= last && s.mode === MODE.play, `at ${i * DT}s: ${last} -> ${s.score}`); last = s.score;
  }
  assert.ok(last > 1e6, String(last));
});
test('every stem and effect makes sound and none is wildly loud', () => {
  const check = (name, b) => { let peak = 0; for (const x of b) { if (!Number.isFinite(x)) assert.fail(name); peak = Math.max(peak, Math.abs(x)); } assert.ok(peak > .1 && peak < 2.5, `${name} peak ${peak}`); };
  for (let i = 0; i < 7; i++) check(`stem ${i}`, engine.stem(i));
  for (let i = 0; i < engine.fxCount; i++) check(`effect ${i}`, engine.effect(i));
});
test('the daily course is identical for every player', () => {
  // The hoops of the first 700 m, as metres down the river and across it.
  const HOOP = 3, course = (seed, fly) => {
    engine.reset(seed, { daily: true }); const found = new Set();
    for (let i = 0; i < 2400 && engine.state().dist < 700; i++) {
      engine.step({ dt: DT, music: i * DT * 1.37 + fly.offset, aspect: .46, ...fly.input });
      const { instances } = engine.draw(), { dist } = engine.state(), n = engine.draw().counts[HOOP];
      for (let k = 0; k < n; k++) { const at = (HOOP * engine.size.perMesh + k) * 12, z = instances[at + 2]; if (z < -40 && z > -150) found.add(`${Math.round(dist - z)}:${instances[at].toFixed(1)}`); }
    }
    return [...found].sort();
  };
  const ace = course(20811, { offset: 0, input: { auto: 1, surge: 1 } }), idle = course(20811, { offset: 3.3, input: { kx: .2 } });
  assert.ok(ace.length > 4, String(ace.length));
  // Rounding can put one hoop in two neighbouring metres, so compare every hoop with its nearest.
  const same = (a, b) => a.every(h => { const [z, x] = h.split(':').map(Number); return b.some(o => { const [oz, ox] = o.split(':').map(Number); return Math.abs(z - oz) <= 1 && Math.abs(x - ox) <= .11; }); });
  assert.ok(same(ace, idle) || same(idle, ace), `${ace}\n${idle}`);
  assert.ok(!same(ace, course(20812, { offset: 0, input: { auto: 1 } })), 'another day is another course');
});
test('every world can be cleared on the first lap, the dark and the rocks included', () => {
  for (let world = 0; world < 5; world++) for (const seed of [21, 22, 23]) {
    engine.resume(seed, { score: 1, dist: world * 800 + 20, tail: 1, meter: 0, gems: 0, chain: 0, patterns: 4 + world * 9 });
    let hits = 0, s; for (let i = 0; i < 1500; i++) { for (const e of engine.step({ dt: DT, music: i * DT, aspect: .46, auto: 1 })) hits += e.kind === 'hit' || e.kind === 'over'; if (i % 30 === 0) drawable(); }
    s = engine.state(); assert.ok(hits <= 2 && s.mode === MODE.play, `world ${world} seed ${seed}: ${hits} hits`);
  }
});
test('seasons and dragons change the look and never the game', () => {
  const fly = (season, skin = 0, crown = 0) => { engine.festive(season); engine.skin(skin); engine.crown(crown); engine.reset(77, { daily: true }); for (let i = 0; i < 2400; i++) { step(i); if (i % 60 === 0) drawable(); } engine.festive(0); engine.skin(0); engine.crown(0); return engine.state(); };
  const plain = fly(0); assert.deepEqual(fly(1), plain); assert.deepEqual(fly(2), plain); assert.deepEqual(fly(1, 3, 1), plain); for (const i of DRAGONS.keys()) assert.deepEqual(fly(0, i), plain);
});
test('every flight meets power-ups and all three moments, and a comet can be caught', () => {
  for (const seed of [1, 2, 3]) {
    engine.reset(seed); const powers = new Set(), moments = new Set(); let comets = 0;
    for (let i = 0; i < 120 * 60; i++) for (const { kind, value } of step(i)) { if (kind === 'power') powers.add(value); if (kind === 'moment') moments.add(value); comets += kind === 'comet'; }
    assert.ok(powers.size >= 2 && moments.size === 3 && comets >= 1, `seed ${seed}: ${[...powers]} | ${[...moments]} | ${comets}`);
  }
});
test('a bubble takes one hit and the tail stays whole', () => {
  // Hold still in mid-river until something hits, on courses where a bubble was picked up first.
  let seen = 0;
  for (let seed = 1; seed < 60 && !seen; seed++) {
    engine.reset(seed); let i = 0;
    while (i < 5400 && !engine.state().shield) step(i++);
    for (let k = 0; k < 1800 && engine.state().shield; k++) {
      const { tail } = engine.state(), events = engine.step({ dt: DT, music: i++ * DT, aspect: .46 });
      if (events.some(e => e.kind === 'saved')) { seen++; assert.ok(engine.state().tail >= tail && !engine.state().shield); }
    }
  }
  assert.equal(seen, 1);
});
test('fire burns thorns without a surge', () => {
  engine.reset(5); let burned = 0;
  for (let i = 0; i < 7200; i++) { const on = engine.state().fire > 0; for (const e of engine.step({ dt: DT, music: i * DT, aspect: .46, auto: 1 })) burned += on && e.kind === 'smash'; }
  assert.ok(burned > 5, String(burned));
});
test('missions open three at a time, unlock dragons and are remembered', () => {
  const disk = {}, io = { load: k => disk[k] && JSON.parse(disk[k]), save: (k, v) => { disk[k] = JSON.stringify(v); } };
  assert.equal(new Set(MISSIONS.map(m => m.id)).size, MISSIONS.length); assert.equal(DRAGONS.at(-1).at, MISSIONS.length);
  let q = createQuests(io); q.begin(); const at = { gems: 0, chain: 0, score: 0, world: 0 };
  assert.deepEqual(q.open().map(m => m.id), ['gems60', 'hoops8', 'power2']); assert.equal(q.check(at), null);
  for (let i = 0; i < 8; i++) q.event('hoop');
  q.event('power'); q.event('power');
  const won = q.check({ ...at, gems: 61 }); assert.equal(won.missions.length, 3); assert.equal(won.dragon.name, 'Jade'); assert.ok(q.unlocked(1) && !q.unlocked(2));
  q = createQuests(io); assert.equal(q.earned(), 3); assert.equal(q.open()[0].id, 'slain1');
  // The same day counts once.
  q.begin(100); q.begin(100); q.begin(101); assert.equal(JSON.parse(disk.quests).days, 2);
  // Everything can be finished, and then nothing is left.
  for (let d = 102; d < 110; d++) q.begin(d);
  for (const k of ['hoop', 'smash', 'near', 'gold', 'slain', 'power', 'comet']) for (let i = 0; i < 400; i++) q.event(k);
  for (let i = 0; i < 12; i++) q.check({ gems: 1e4, chain: 1e4, score: 1e7, world: 30 });
  assert.equal(q.open().length, 0); assert.ok(q.unlocked(DRAGONS.length - 1));
});
test('the chase names who is next, who was passed and who took your place', () => {
  const rows = [{ name: 'Juniper', score: 900 }, { name: 'Me', score: 700, me: true }, { name: 'Otto', score: 500 }, { name: 'Pearl', score: 100 }];
  const c = createChase(rows, null); assert.equal(c.next().name, 'Pearl'); assert.equal(c.passed(100), null);
  assert.equal(c.passed(600).name, 'Otto'); assert.equal(c.next().name, 'Juniper'); assert.equal(c.passed(901).name, 'Juniper'); assert.ok(c.leading()); assert.ok(!createChase([], null).leading());
  assert.deepEqual(overtaken({ season: 3, rank: 1 }, 3, { rows, rank: 2 }), { name: 'Juniper', score: 900, place: 1 });
  assert.equal(overtaken({ season: 2, rank: 1 }, 3, { rows, rank: 2 }), null); assert.equal(overtaken({ season: 3, rank: 2 }, 3, { rows, rank: 2 }), null);
});
test('challenge links survive the trip, and bad ones are ignored', () => {
  const read = (c, today = 50) => readChallenge(new URL(challengeUrl('https://x.test/', c)).search, today);
  assert.deepEqual(read({ name: 'Sample Name', score: 1234, day: null }), { name: 'Sample Name', score: 1234, day: null });
  assert.deepEqual(read({ name: 'Otto', score: 9, day: 50 }), { name: 'Otto', score: 9, day: 50 }); assert.equal(read({ name: 'Otto', score: 9, day: 49 }), null);
  for (const bad of ['', '?beat=Otto', '?beat=&score=5', '?beat=Otto&score=-5', '?beat=Otto&score=1e99', '?beat=Otto&score=abc']) assert.equal(readChallenge(bad, 50), null, bad);
  assert.equal(readChallenge('?beat=%3Cimg%20src%3Dx%3E&score=5', 50).name, 'img srcx');
});
test('a season counts down, names its leader and then its winner', () => {
  const ends = Date.parse('2027-01-01T00:00:00Z'), hour = 3600e3, rows = [{ name: 'Juniper', score: 345678 }], at = (left, r = rows) => seasonNews({ season: 1, ends, rows: r }, ends - left);
  assert.equal(at(15 * 24 * hour), null); assert.equal(seasonNews({ season: 1, ends: null, rows }, 0), null);
  assert.deepEqual(at(5.4 * 24 * hour), ['Season 1 ends in 5 days', 'Juniper leads, 345,678']);
  assert.deepEqual(at(5 * hour, [{ ...rows[0], me: true }]), ['Season 1 ends in 5 hours', 'You lead, 345,678']);
  assert.deepEqual(at(0), ['Juniper won Season 1!', '345,678. Season 2 starts soon']); assert.deepEqual(at(0, []), ['Season 1 is over', 'Season 2 starts soon']);
  assert.deepEqual([47.9 * hour, 90 * 60e3, 60e3, 1].map(timeLeft), ['47 hours', '90 minutes', '1 minute', '1 minute']);
  assert.equal(seasonEnds({ season: 2, ends }, 0, 'UTC'), ''); assert.equal(seasonEnds({ season: 2, ends }, ends - hour, 'Europe/London'), 'Season 2 ends on Thursday 31 December at 23:59, your time');
  assert.equal(seasonEnds({ season: 2, ends }, ends - hour, 'Asia/Kolkata'), 'Season 2 ends on Friday 1 January at 05:29, your time');
});
