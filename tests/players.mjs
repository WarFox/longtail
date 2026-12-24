// Stand-in players for tuning the difficulty. They see what a person sees (gems and hoops drawn
// ahead), react late and aim badly, and steer with the same input as a mouse.
import { MODE } from '../web/engine.js';

export const PLAYERS = {
  child: { delay: .5, error: 2.6, look: 26, dodge: 0 },
  casual: { delay: .34, error: 1.6, look: 30, dodge: .5 },
  good: { delay: .24, error: .8, look: 36, dodge: .85 },
  ace: { delay: .16, error: .35, look: 42, dodge: 1 },
};
const DT = 1 / 60, ASPECT = .46, REACH = Math.min(9, Math.max(5, 3.6 + ASPECT * 3.6)) * 1.43;
const GEM = 2, HOOP = 3, THORN = 4, ROCK = 11;

export function play(engine, { delay, error, look, dodge }, seed, minutes = 10) {
  let rng = seed * 7919 + 1; const rand = () => (rng = (rng * 1103515245 + 12345) % 2147483648) / 2147483648;
  engine.reset(seed);
  const plans = []; let aim = [0, 5], wobble = [0, 0], hits = 0, i = 0, s;
  for (; i < minutes * 3600; i++) {
    if (i % 4 === 0) {
      const { instances, counts } = engine.draw(), all = kind => Array.from({ length: counts[kind] }, (_, k) => { const at = (kind * engine.size.perMesh + k) * 12; return [instances[at], instances[at + 1], -instances[at + 2], instances[at + 3]]; });
      const next = [...all(GEM), ...all(HOOP)].filter(o => o[2] > 2 && o[2] < look && o[1] > .5).sort((a, b) => a[2] - b[2])[0];
      if (i % 24 === 0) wobble = [(rand() - .5) * 2 * error, (rand() - .5) * 2 * error];
      let [x, y] = next ? [next[0] + wobble[0], next[1] + wobble[1]] : aim;
      // Swerve from whatever is about to hit, if they notice it.
      for (const o of [...all(THORN), ...all(ROCK)]) if (o[2] > 3 && o[2] < 18 && rand() < dodge) { const dx = x - o[0], dy = y - o[1], q = Math.hypot(dx, dy) || 1, room = o[3] + 1.1; if (q < room) { x = o[0] + dx / q * room; y = o[1] + dy / q * room; } }
      plans.push([i * DT + delay, x, y]);
    }
    while (plans.length && plans[0][0] <= i * DT) { const [, x, y] = plans.shift(); aim = [x, y]; }
    for (const e of engine.step({ dt: DT, music: i * DT, aspect: ASPECT, mode: 1, ax: aim[0] / REACH, ay: (5.6 - aim[1]) / 6.76, surge: 1 })) hits += e.kind === 'hit';
    s = engine.state(); if (s.mode === MODE.over) break;
  }
  return { seconds: i * DT, score: s.score, dist: s.dist, hits, chain: s.chain, gems: s.gems };
}
export const median = a => [...a].sort((x, y) => x - y)[a.length >> 1];
