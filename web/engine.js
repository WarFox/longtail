// The only file that knows how to talk to the Blood module: its memory, buffers and field order.
// It has no browser dependencies, so the tests use it too.

// Same order as `state_of` in src/game.blood.
export const STATE = ['mode', 'score', 'dist', 'tail', 'meter', 'surge', 'combo', 'chain', 'gems', 'world', 'patterns', 'x', 'fire', 'shield', 'magnet'];
export const MODE = { title: 0, play: 1, over: 2 };
// Same numbers as the `EV_` constants in src/game.blood.
export const EVENTS = [null, 'gem', 'hoop', 'hit', 'surge', 'smash', 'near', 'world', 'over', 'ready', 'boss', 'slain', 'gold', 'ram', 'power', 'saved', 'moment', 'comet', 'hunt'];
// Values that come with `power` and `moment`: the `E_` and moment constants in src/game.blood.
export const POWER = { 9: 'fire', 10: 'bubble', 11: 'magnet' }, MOMENT = { 1: 'comet', 2: 'whale', 3: 'stream' };
// Same order as `lt_step` reads them.
const INPUT = ['dt', 'mode', 'ax', 'ay', 'dx', 'dy', 'kx', 'ky', 'surge', 'music', 'aspect', 'calm', 'auto'];
// Same order as `resume` reads them.
const FLIGHT = ['score', 'dist', 'tail', 'meter', 'gems', 'chain', 'patterns'];
const UNIFORMS = 84, PER_MESH = 600, MODEL_FLOATS = 260000, FX = 64000, FX_COUNT = 8;

export async function createEngine(bytes) {
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const B = instance.exports; B.__wasm_call_ctors?.();
  // Memory can move when it grows, so views are made fresh each time and never kept.
  const floats = (p, n) => new Float32Array(B.memory.buffer, p, n), words = (p, n) => new Uint32Array(B.memory.buffer, p, n);
  const alloc = n => { const p = B.blood_alloc(n * 4, 16) >>> 0; if (!p) throw Error('out of memory'); floats(p, n).fill(0); return p; };

  const meshCount = B.lt_mesh_count();
  const size = { perMesh: PER_MESH, instances: PER_MESH * meshCount * 12, skin: 80000, sparks: 6400 };
  const game = alloc(B.lt_size() / 4), scratch = alloc(64);
  const uniforms = alloc(UNIFORMS), instances = alloc(size.instances), counts = alloc(meshCount + 2), skin = alloc(size.skin), sparks = alloc(size.sparks);

  const models = alloc(MODEL_FLOATS), starts = alloc(meshCount + 1);
  B.lt_meshes(models, MODEL_FLOATS, starts, meshCount + 1);
  const modelStarts = [...words(starts, meshCount + 1)];

  function state() {
    B.lt_state(game, 1, scratch, 64);
    return Object.fromEntries([...floats(scratch, STATE.length)].map((v, i) => [STATE[i], v]));
  }
  // Renders into a silent buffer and hands back a copy.
  function sound(n, render) { const p = alloc(n); render(p); const out = floats(p, n).slice(); B.blood_free(p, n * 4); return out; }

  const engine = {
    meshCount, size, modelStarts, state,
    models: floats(models, modelStarts[meshCount] * 8).slice(),
    reset(seed, { mode = MODE.play, daily = false } = {}) { B.lt_reset(game, 1, seed >>> 0, mode, +daily); },
    resume(seed, flight, { daily = false } = {}) { floats(scratch, FLIGHT.length).set(FLIGHT.map(k => flight[k])); B.lt_resume(game, 1, seed >>> 0, +daily, scratch, FLIGHT.length); },
    /** Dresses the game: 0 for none, 1 Christmas, 2 New Year. Never changes the rules. */
    festive(season) { B.lt_festive(game, 1, season); },
    /** Which dragon to draw, 0 to 7. Never changes the rules. */
    skin(n) { B.lt_skin(game, 1, n); },
    /** Puts the champion's crown on the dragon. Never changes the rules. */
    crown(on) { B.lt_crown(game, 1, on); },
    /** Advances the game and returns what happened as `{ kind, value }`. */
    step(input) {
      floats(scratch, INPUT.length).set(INPUT.map(k => input[k] || 0));
      B.lt_step(game, 1, scratch, INPUT.length);
      const n = B.lt_events(game, 1, scratch, 64), e = floats(scratch, 64);
      return Array.from({ length: n }, (_, i) => ({ kind: EVENTS[e[i * 2]], value: e[i * 2 + 1] }));
    },
    /** Fills the drawing buffers. The views are good until the next call into the engine. */
    draw() {
      B.lt_draw(game, 1, uniforms, UNIFORMS, instances, size.instances, counts, meshCount + 2, skin, size.skin, sparks, size.sparks);
      return { uniforms: floats(uniforms, UNIFORMS), instances: floats(instances, size.instances), counts: words(counts, meshCount + 2), skin: floats(skin, size.skin), sparks: floats(sparks, size.sparks) };
    },
    sampleRate: 32000, fxCount: FX_COUNT,
    stem: which => sound(B.lt_loop_len(), p => B.lt_stem(p, B.lt_loop_len(), which)),
    effect: which => sound(FX, p => B.lt_fx(p, FX, which)),
  };
  return engine;
}
