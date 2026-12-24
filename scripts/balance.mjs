// `npm run balance`: how long each kind of player lasts, over 15 courses.
import { readFileSync } from 'node:fs';
import { createEngine } from '../web/engine.js';
import { PLAYERS, play, median } from '../tests/players.mjs';
const engine = await createEngine(readFileSync(new URL('../longtail.wasm', import.meta.url)));
for (const [name, skill] of Object.entries(PLAYERS)) {
  const r = Array.from({ length: 15 }, (_, i) => play(engine, skill, i + 1)), t = r.map(x => x.seconds).sort((a, b) => a - b);
  console.log(`${name.padEnd(7)} lasts ${median(t).toFixed(0)}s (${t[2].toFixed(0)} to ${t[12].toFixed(0)}), scores ${Math.round(median(r.map(x => x.score))).toLocaleString()}, best rate ${Math.max(...r.map(x => x.score / x.seconds)).toFixed(0)}/s`);
}
