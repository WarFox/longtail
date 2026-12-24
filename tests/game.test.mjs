// Flies whole games and renders the audio headlessly, straight from the compiled Blood module.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { exports: e } = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(new URL('../longtail.wasm', import.meta.url))), {});
e.__wasm_call_ctors?.();
const alloc = n => { const p = e.blood_alloc(n, 16) >>> 0; new Uint8Array(e.memory.buffer).fill(0, p, p + n); return p; };
const F = (p, n) => new Float32Array(e.memory.buffer, p, n), U = (p, n) => new Uint32Array(e.memory.buffer, p, n);
const NI = 12 * 600 * 11, NS = 80000, NP = 6400;
const g = alloc(e.lt_size()), k = alloc(64), u = alloc(400), ib = alloc(NI * 4), c = alloc(64), sk = alloc(NS * 4), pt = alloc(NP * 4);

function fly(seed, auto, minutes) {
  e.lt_reset(g, 1, seed, 1);
  let t = 0;
  for (let i = 0; i < minutes * 3600; i++) {
    F(k, 13).set([1 / 60, 0, 0, 0, 0, 0, 0, 0, auto, t, .46, 0, auto]); t += 1 / 60;
    e.lt_step(g, 1, k, 13);
    if (i % 30 === 0) { e.lt_draw(g, 1, u, 84, ib, NI, c, 16, sk, NS, pt, NP); assert.ok(F(u, 84).every(Number.isFinite), 'every uniform is finite'); }
    if (U(g, 1)[0] === 2) break;
  }
  const s = F(g, 16), n = U(g, 16);
  return { over: n[0] === 2, seconds: t, score: s[2], dist: s[3], gems: n[9], chain: n[8] };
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
test('every stem and effect makes sound and none is wildly loud', () => {
  const len = e.lt_loop_len(), b = alloc(len * 4);
  const check = (name, n, render) => { F(b, n).fill(0); render(); let peak = 0; for (const x of F(b, n)) { assert.ok(Number.isFinite(x), name); peak = Math.max(peak, Math.abs(x)); } assert.ok(peak > .1 && peak < 2.5, `${name} peak ${peak}`); };
  for (let i = 0; i < 7; i++) check(`stem ${i}`, len, () => e.lt_stem(b, len, i));
  for (let i = 0; i < 8; i++) check(`effect ${i}`, 64000, () => e.lt_fx(b, 64000, i));
});
test('a saved flight carries on with its totals and is playable', () => {
  F(k, 6).set([100214, 7300, .8, .5, 640, 210]); e.lt_resume(g, 1, 9, k, 6);
  let s = F(g, 16); assert.deepEqual([s[2], s[3], U(g, 16)[9], U(g, 16)[8]], [100214, 7300, 640, 210]);
  for (let i = 0; i < 3600; i++) { F(k, 13).set([1 / 60, 0, 0, 0, 0, 0, 0, 0, 1, i / 60, .46, 0, 1]); e.lt_step(g, 1, k, 13); if (i % 30 === 0) { e.lt_draw(g, 1, u, 84, ib, NI, c, 16, sk, NS, pt, NP); assert.ok(F(u, 84).every(Number.isFinite)); } }
  s = F(g, 16); assert.equal(U(g, 1)[0], 1); assert.ok(s[2] > 110000 && s[3] > 9000);
});
test('a marathon flight never resets or loses score', () => {
  e.lt_reset(g, 1, 11, 1); let last = 0;
  for (let i = 0; i < 40 * 3600; i++) {
    if (i % 600 === 0) F(g, 5)[4] = 1; // keep the tail full: this is about time, not skill
    F(k, 13).set([1 / 60, 0, 0, 0, 0, 0, 0, 0, 1, i / 60, .46, 0, 1]); e.lt_step(g, 1, k, 13);
    const s = F(g, 3)[2]; assert.ok(s >= last && U(g, 1)[0] === 1, `at ${i / 60}s: ${last} -> ${s}`); last = s;
  }
  assert.ok(last > 1e6, String(last));
});
