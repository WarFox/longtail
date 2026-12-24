// Flies whole games and renders the audio headlessly, through the same engine.js the page uses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createEngine, MODE } from '../web/engine.js';

const engine = await createEngine(readFileSync(new URL('../longtail.wasm', import.meta.url)));
const DT = 1 / 60;
const drawable = () => assert.ok(engine.draw().uniforms.every(Number.isFinite), 'every uniform is finite');
function step(i, auto = 1) { return engine.step({ dt: DT, music: i * DT, aspect: .46, surge: auto, auto }); }
function fly(seed, auto, minutes) {
  engine.reset(seed); let i = 0, s;
  for (; i < minutes * 3600; i++) { step(i, auto); if (i % 30 === 0) drawable(); s = engine.state(); if (s.mode === MODE.over) break; }
  return { ...s, over: s.mode === MODE.over, seconds: i * DT };
}

test('every course can be cleared: the autopilot survives four minutes', () => {
  for (const seed of [1, 2, 3, 4]) { const r = fly(seed, 1, 4); assert.ok(!r.over && r.dist > 9000, `seed ${seed}: ${JSON.stringify(r)}`); }
});
test('thorns matter: flying without steering ends the run', () => assert.ok(fly(5, 0, 10).over));
test('honest flights stay well inside the leaderboard limits', () => {
  // server/worker.js allows 500 + 1000/s points, 10 + 8/s gems and 20 + 12/s chain.
  for (const seed of [6, 7]) for (const minutes of [.25, 1, 4]) {
    const r = fly(seed, 1, minutes);
    assert.ok(r.score < (500 + r.seconds * 1000) * .8 && r.gems < (10 + r.seconds * 8) * .8 && r.chain < (20 + r.seconds * 12) * .8, JSON.stringify(r));
  }
});
test('a saved flight carries on with its totals and is playable', () => {
  engine.resume(9, { score: 100214, dist: 7300, tail: .75, meter: .5, gems: 640, chain: 210 });
  let s = engine.state(); assert.deepEqual([s.score, s.dist, s.tail, s.meter, s.gems, s.chain], [100214, 7300, .75, .5, 640, 210]);
  for (let i = 0; i < 3600; i++) { step(i); if (i % 30 === 0) drawable(); }
  s = engine.state(); assert.equal(s.mode, MODE.play); assert.ok(s.score > 110000 && s.dist > 9000);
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
