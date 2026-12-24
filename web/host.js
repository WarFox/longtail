// The thin host for Longtail: it feeds input to the Blood module, uploads the buffers Blood fills,
// and plays the audio Blood renders. All game rules, geometry, camera and sound are in the module.
{
const $ = id => document.getElementById(id);
const fail = m => { $('fail').textContent = m; $('fail').hidden = false; };
const cv = $('c');
const gl = cv.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });

async function boot() {
  if (!gl) return fail('Longtail needs WebGL 2, which this browser has switched off.');
  // ── the Blood module ──
  const raw = Uint8Array.from(atob(LONGTAIL_WASM), c => c.charCodeAt(0));
  const { instance } = await WebAssembly.instantiate(raw, {});
  const B = instance.exports; B.__wasm_call_ctors?.();
  const alloc = bytes => { const p = B.blood_alloc(bytes, 16) >>> 0; if (!p) throw Error('out of memory'); new Uint8Array(B.memory.buffer).fill(0, p, p + bytes); return p; };
  const F = (p, n) => new Float32Array(B.memory.buffer, p, n), I = (p, n) => new Uint32Array(B.memory.buffer, p, n);
  const MESH = 11, CAP = 600, NM = 200000, NU = 84, NI = CAP * MESH * 12, NS = 80000, NP = 800 * 8;
  const pg = alloc(B.lt_size()), pk = alloc(64), pm = alloc(NM * 4), pf = alloc(48), pu = alloc(NU * 4), pi = alloc(NI * 4), pc = alloc(64), ps = alloc(NS * 4), pp = alloc(NP * 4);
  B.lt_meshes(pm, NM, pf, 12);
  const first = [...I(pf, 12)];
  $('made').textContent = `Written in Blood, ${Math.round(raw.length / 1024)} KB of WebAssembly`;
  B.lt_reset(pg, 1, 7, 0);

  // ── GPU set-up ──
  const prog = {};
  for (const k in SH) {
    const p = gl.createProgram();
    SH[k].forEach((src, i) => { const s = gl.createShader(i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(k, i, gl.getShaderInfoLog(s)); });
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error('shader ' + k + ': ' + gl.getProgramInfoLog(p));
    const u = {}; for (const n of ['U[0]', 'kind', 'mir', 'px', 's', 'b', 'h', 'cut', 'fx', 'asp', 'calm', 'lite', 'glow']) u[n] = gl.getUniformLocation(p, n);
    prog[k] = { p, u };
  }
  const buf = (data, usage, t = gl.ARRAY_BUFFER) => { const b = gl.createBuffer(); gl.bindBuffer(t, b); gl.bufferData(t, data, usage); return b; };
  const attr = (loc, n, stride, off, div = 0) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, stride * 4, off * 4); if (div) gl.vertexAttribDivisor(loc, div); };
  const vao = f => { const v = gl.createVertexArray(); gl.bindVertexArray(v); f(); gl.bindVertexArray(null); return v; };
  const empty = gl.createVertexArray();
  const bMesh = buf(F(pm, first[MESH] * 8), gl.STATIC_DRAW), bInst = buf(NI * 4, gl.DYNAMIC_DRAW), bSkin = buf(NS * 4, gl.DYNAMIC_DRAW), bPts = buf(NP * 4, gl.DYNAMIC_DRAW);
  const vMesh = Array.from({ length: MESH }, (_, m) => vao(() => {
    gl.bindBuffer(gl.ARRAY_BUFFER, bMesh); attr(0, 3, 8, 0); attr(1, 3, 8, 3); attr(2, 2, 8, 6);
    gl.bindBuffer(gl.ARRAY_BUFFER, bInst); const o = m * CAP * 12; attr(3, 4, 12, o, 1); attr(4, 4, 12, o + 4, 1); attr(5, 4, 12, o + 8, 1);
  }));
  const vSkin = vao(() => { gl.bindBuffer(gl.ARRAY_BUFFER, bSkin); attr(0, 3, 12, 0); attr(1, 3, 12, 3); attr(2, 4, 12, 6); attr(3, 2, 12, 10); });
  const vPts = vao(() => { gl.bindBuffer(gl.ARRAY_BUFFER, bPts); attr(0, 4, 8, 0); attr(1, 4, 8, 4); });
  const COLS = 84, ROWS = 95, g = [], ix = [];
  for (let r = 0; r <= ROWS; r++) for (let c = 0; c <= COLS; c++) { const u = c / COLS * 2 - 1; g.push(150 * (.22 * u + .78 * u ** 3), r); if (r < ROWS && c < COLS) { const a = r * (COLS + 1) + c, b = a + COLS + 1; ix.push(a, b, a + 1, a + 1, b, b + 1); } }
  const vLand = vao(() => { buf(new Float32Array(g), gl.STATIC_DRAW); attr(0, 2, 2, 0); buf(new Uint16Array(ix), gl.STATIC_DRAW, gl.ELEMENT_ARRAY_BUFFER); });

  // HDR where the device can render it; plain 8-bit colour otherwise.
  const hdr = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
  gl.getExtension('OES_texture_float_linear');
  const FMT = hdr ? gl.RGBA16F : gl.RGBA8, TYPE = hdr ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
  const most = Math.max(0, ...(gl.getInternalformatParameter(gl.RENDERBUFFER, FMT, gl.SAMPLES) || [0]));
  // Quality levels, best first: most pixels, share of the screen's own pixels, edge smoothing,
  // bloom layers, river reflections, share of the plants (nearest first), simple clouds.
  const LEVELS = [
    { px: 2.6e6, of: 1, ms: 4, bloom: 5, mirror: 1, plants: 1, lite: 0 },
    { px: 1.6e6, of: .75, ms: 2, bloom: 5, mirror: 1, plants: 1, lite: 0 },
    { px: 1e6, of: .5, ms: 0, bloom: 4, mirror: 1, plants: .8, lite: 0 },
    { px: 5e5, of: .3, ms: 0, bloom: 3, mirror: 0, plants: .6, lite: 1 },
    { px: 2.2e5, of: .16, ms: 0, bloom: 0, mirror: 0, plants: .4, lite: 1 },
    { px: 1.1e5, of: .1, ms: 0, bloom: 0, mirror: 0, plants: .25, lite: 1 },
  ];
  // Without a graphics card the browser draws on the processor: start near the bottom.
  const card = (() => { const x = gl.getExtension('WEBGL_debug_renderer_info'); return String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER)); })();
  const software = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(card);
  let quality = software ? 4 : 0, built = -1, W = 0, H = 0, scene, target, mips = [];
  const tex = (w, h) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, FMT, w, h, 0, gl.RGBA, TYPE, null); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { t, f, w, h }; };
  const drop = o => { if (o) { gl.deleteTexture(o.t); gl.deleteFramebuffer(o.f); } };
  function size() {
    const Q = LEVELS[quality], own = Math.min(devicePixelRatio || 1, 2), area = innerWidth * innerHeight * own * own;
    const d = own * Math.sqrt(Math.min(1, Q.of, Q.px / area)), w = Math.max(2, Math.round(innerWidth * d)), h = Math.max(2, Math.round(innerHeight * d));
    if (w === W && h === H && quality === built) return;
    built = quality;
    W = cv.width = w; H = cv.height = h;
    drop(target); mips.forEach(drop); if (scene) { scene.r.forEach(r => gl.deleteRenderbuffer(r)); gl.deleteFramebuffer(scene.f); }
    target = tex(W, H); mips = [];
    for (let i = 1, a = W, b = H; i <= Q.bloom; i++) { a = Math.max(2, a >> 1); b = Math.max(2, b >> 1); mips.push(tex(a, b)); }
    const f = gl.createFramebuffer(), r = [gl.createRenderbuffer(), gl.createRenderbuffer()]; gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    [[FMT, gl.COLOR_ATTACHMENT0], [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]].forEach(([fmt, at], i) => { gl.bindRenderbuffer(gl.RENDERBUFFER, r[i]); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, Math.min(Q.ms, most), fmt, W, H); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, r[i]); });
    scene = { f, r };
  }

  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 0;
  function render() {
    size(); const Q = LEVELS[quality];
    B.lt_draw(pg, 1, pu, NU, pi, NI, pc, 16, ps, NS, pp, NP);
    const U = F(pu, NU), n = I(pc, 16);
    for (const m of [0, 1, 9]) n[m] = Math.ceil(n[m] * Q.plants);
    const inst = F(pi, NI);
    gl.bindBuffer(gl.ARRAY_BUFFER, bInst);
    for (let m = 0; m < MESH; m++) if (n[m]) gl.bufferSubData(gl.ARRAY_BUFFER, m * CAP * 48, inst, m * CAP * 12, n[m] * 12);
    gl.bindBuffer(gl.ARRAY_BUFFER, bSkin); if (n[MESH]) gl.bufferSubData(gl.ARRAY_BUFFER, 0, F(ps, NS), 0, n[MESH] * 12);
    gl.bindBuffer(gl.ARRAY_BUFFER, bPts); if (n[MESH + 1]) gl.bufferSubData(gl.ARRAY_BUFFER, 0, F(pp, NP), 0, n[MESH + 1] * 8);
    const use = k => { const q = prog[k]; gl.useProgram(q.p); if (q.u['U[0]']) gl.uniform4fv(q.u['U[0]'], U); return q.u; };
    gl.bindFramebuffer(gl.FRAMEBUFFER, scene.f); gl.viewport(0, 0, W, H);
    gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.disable(gl.DEPTH_TEST);
    gl.uniform1f(use('sky').lite, Q.lite); gl.bindVertexArray(empty); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST);
    // Everything over the river is drawn twice: once upside down as its reflection.
    for (const mir of Q.mirror ? [1, 0] : [0]) {
      let u = use('inst'); gl.uniform1f(u.mir, mir);
      for (let m = 0; m < MESH; m++) {
        if (!n[m] || (mir && (m === 0 || m === 1 || m === 9))) continue;
        gl.uniform1i(u.kind, m); gl.bindVertexArray(vMesh[m]); gl.drawArraysInstanced(gl.TRIANGLES, first[m], first[m + 1] - first[m], n[m]);
      }
      if (n[MESH]) { u = use('skin'); gl.uniform1f(u.mir, mir); gl.bindVertexArray(vSkin); gl.drawArrays(gl.TRIANGLES, 0, n[MESH]); }
    }
    use('land'); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.bindVertexArray(vLand); gl.drawElements(gl.TRIANGLES, ix.length, gl.UNSIGNED_SHORT, 0);
    if (n[MESH + 1]) { const u = use('spark'); gl.uniform1f(u.px, H); gl.depthMask(false); gl.blendFunc(gl.ONE, gl.ONE); gl.bindVertexArray(vPts); gl.drawArrays(gl.POINTS, 0, n[MESH + 1]); }
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, scene.f); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, target.f); gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindVertexArray(empty); gl.activeTexture(gl.TEXTURE0);
    const pass = (u, src, dst) => { gl.bindFramebuffer(gl.FRAMEBUFFER, dst ? dst.f : null); gl.viewport(0, 0, dst ? dst.w : W, dst ? dst.h : H); gl.bindTexture(gl.TEXTURE_2D, src.t); gl.uniform1i(u.s, 0); if (u.h) gl.uniform2f(u.h, .5 / src.w * (dst && dst.w > src.w ? 1 : 2), .5 / src.h * (dst && dst.w > src.w ? 1 : 2)); gl.drawArrays(gl.TRIANGLES, 0, 3); };
    let u = use('down');
    mips.forEach((m, i) => { gl.uniform1f(u.cut, i ? 0 : hdr ? 1.15 : .85); pass(u, i ? mips[i - 1] : target, m); });
    u = use('up'); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = mips.length - 1; i > 0; i--) pass(u, mips[i], mips[i - 1]);
    gl.disable(gl.BLEND);
    u = use('final'); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, (mips[0] || target).t); gl.uniform1i(u.b, 1); gl.uniform1f(u.glow, mips.length ? 1 : 0); gl.activeTexture(gl.TEXTURE0);
    gl.uniform4f(u.fx, U[23], U[31], U[35], U[19]); gl.uniform2f(u.asp, W / H, 1); gl.uniform1f(u.calm, calm);
    pass(u, target, null);
  }

  // ── sound: Blood renders samples, Web Audio only plays them ──
  const AC = window.AudioContext || window.webkitAudioContext;
  let ac, master, tone, stems = [], gains = [], fx = [], t0 = -1, muted = false, clock = 0;
  try { muted = localStorage.getItem('longtail-muted') === '1'; } catch {}
  const LEVEL = { title: [0, 0, .8, .5, 0], play: [.8, .85, .75, .75, 0], over: [0, 0, .8, .25, 0] };
  const nap = () => new Promise(r => setTimeout(r));
  async function compose() {
    if (!AC) return;
    const make = (n, ch) => new AudioBuffer({ length: n, numberOfChannels: ch, sampleRate: 32000 });
    const len = B.lt_loop_len(), p = alloc(len * 4);
    const take = (n, f) => { F(p, n).fill(0); f(); return F(p, n); };
    let done = 0; const tick = async () => { $('play').textContent = `Tuning up ${Math.round(++done / 8 * 100)}%`; await nap(); };
    for (const set of [[0], [1], [2, 3], [4, 5], [6]]) {
      const b = make(len, set.length);
      for (let c = 0; c < set.length; c++) { b.copyToChannel(take(len, () => B.lt_stem(p, len, set[c])), c); await tick(); }
      stems.push(b);
    }
    for (let i = 0; i < 8; i++) { const b = make(64000, 1); b.copyToChannel(take(64000, () => B.lt_fx(p, 64000, i)), 0); fx.push(b); }
    B.blood_free(p, len * 4); await tick();
  }
  // Phones only trust an audio context that is created inside a tap, so this runs from one.
  function rig() {
    // An iPhone's silent switch mutes web audio unless the page says it is playing media.
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
    ac = new AC();
    master = ac.createGain(); master.gain.value = muted ? 0 : .8; tone = ac.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 16000; tone.Q.value = .4;
    const lim = ac.createDynamicsCompressor(); lim.threshold.value = -9; lim.ratio.value = 6; lim.attack.value = .004; lim.release.value = .16;
    tone.connect(lim); master.connect(lim); lim.connect(ac.destination);
    // Music runs through `bus` then `tone`; effects skip the filter.
    const bus = ac.createGain(); bus.gain.value = muted ? 0 : .72; bus.connect(tone); master.bus = bus;
    gains = stems.map(() => { const g = ac.createGain(); g.gain.value = 0; g.connect(bus); return g; });
  }
  function wakeAudio() {
    if (!AC || !stems.length) return;
    try { if (!ac) rig(); } catch (e) { console.warn('sound is off:', e); ac = null; return; }
    if (ac.state !== 'running') ac.resume().catch(() => {});
    silent();
    if (t0 >= 0) return;
    t0 = ac.currentTime + .06;
    stems.forEach((b, i) => { const s = ac.createBufferSource(); s.buffer = b; s.loop = true; s.connect(gains[i]); s.start(t0); });
  }
  // Older iPhones have no audioSession: a looping silent media element has the same effect.
  let hush;
  function silent() {
    if (navigator.audioSession || !/iP(hone|ad|od)|Mac/.test(navigator.platform) || !navigator.maxTouchPoints) return;
    if (!hush) {
      const n = 8000, d = new DataView(new ArrayBuffer(44 + n)), str = (o, t) => [...t].forEach((c, i) => d.setUint8(o + i, c.charCodeAt(0)));
      str(0, 'RIFF'); d.setUint32(4, 36 + n, true); str(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true); d.setUint32(24, 8000, true); d.setUint32(28, 8000, true); d.setUint16(32, 1, true); d.setUint16(34, 8, true); str(36, 'data'); d.setUint32(40, n, true);
      for (let i = 0; i < n; i++) d.setUint8(44 + i, 128);
      hush = new Audio(URL.createObjectURL(new Blob([d], { type: 'audio/wav' }))); hush.loop = true; hush.setAttribute('playsinline', '');
    }
    if (hush.paused) hush.play().catch(() => {});
  }
  // A call, a lock screen or another app can stop the sound; the next touch brings it back.
  for (const k of ['pointerup', 'touchend', 'keydown']) addEventListener(k, () => { if (t0 >= 0 && !paused && ac.state !== 'running') wakeAudio(); }, { passive: true });
  const level = (a, s = .5) => gains.forEach((g, i) => g.gain.setTargetAtTime(a[i], ac.currentTime, s));
  function play(i, rate = 1, vol = 1, pan = 0) {
    if (!ac || t0 < 0 || muted) return;
    const s = ac.createBufferSource(), g = ac.createGain(); s.buffer = fx[i]; s.playbackRate.value = rate; g.gain.value = vol; s.connect(g);
    if (ac.createStereoPanner) { const q = ac.createStereoPanner(); q.pan.value = Math.max(-1, Math.min(1, pan)); g.connect(q); q.connect(master); } else g.connect(master);
    s.start();
  }
  const setMute = m => { muted = m; $('waves').style.display = m ? 'none' : ''; $('mute').setAttribute('aria-pressed', m); try { localStorage.setItem('longtail-muted', m ? '1' : '0'); } catch {} if (master) { master.gain.setTargetAtTime(m ? 0 : .8, ac.currentTime, .03); master.bus.gain.setTargetAtTime(m ? 0 : .72, ac.currentTime, .03); } };

  // ── input ──
  const inp = { mode: 0, ax: 0, ay: 0, dx: 0, dy: 0, surge: 0 }, keys = new Set(), touches = new Map();
  cv.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') { touches.set(e.pointerId, [e.clientX, e.clientY]); inp.mode = 2; if (touches.size > 1) inp.surge = 1; } else inp.surge = 1; cv.setPointerCapture?.(e.pointerId); });
  addEventListener('pointermove', e => {
    if (e.pointerType === 'mouse') { inp.mode = 1; inp.ax = e.clientX / innerWidth * 2 - 1; inp.ay = e.clientY / innerHeight * 2 - 1; return; }
    const q = touches.get(e.pointerId); if (!q) return; const w = Math.min(innerWidth, 560);
    inp.dx += (e.clientX - q[0]) / w; inp.dy -= (e.clientY - q[1]) / w; touches.set(e.pointerId, [e.clientX, e.clientY]);
  });
  for (const k of ['pointerup', 'pointercancel']) addEventListener(k, e => touches.delete(e.pointerId));
  const KEY = { ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r', ArrowUp: 'u', KeyW: 'u', ArrowDown: 'd', KeyS: 'd' };
  addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT' && !(e.target.type === 'range' && e.code === 'Escape')) return;
    if (KEY[e.code]) { keys.add(KEY[e.code]); inp.mode = 0; e.preventDefault(); }
    if (e.repeat) return;
    if (e.code === 'Space' || e.code === 'Enter') {
      if (mode === 'play') { if (!paused) { inp.surge = 1; e.preventDefault(); } }
      else if (document.activeElement?.tagName !== 'BUTTON') { e.preventDefault(); if (ready && performance.now() > lock) start(mode === 'title' ? saved : null); }
    }
    if (e.code === 'Escape' || e.code === 'KeyP') pause(!paused);
    if (e.code === 'KeyM') setMute(!muted);
  });
  addEventListener('keyup', e => keys.delete(KEY[e.code]));
  // Steering strength, chosen on the pause screen. 100 is the tuned default in src/game.blood.
  let steer = 1;
  function setSteer(v) {
    v = Math.min(200, Math.max(50, Math.round(+v / 10) * 10 || 100)); steer = v / 100;
    $('steer-in').value = v; $('steer-v').textContent = v + '%';
  }
  try { setSteer(localStorage.getItem('longtail-steer') || 100); } catch {}
  $('steer-in').addEventListener('input', e => { setSteer(e.target.value); try { localStorage.setItem('longtail-steer', e.target.value); } catch {} });
  // One Surge button per thumb. A drag that starts on one still steers.
  const surges = [...document.querySelectorAll('.surge')];
  for (const b of surges) b.addEventListener('pointerdown', e => { inp.surge = 1; if (e.pointerType !== 'mouse') { inp.mode = 2; touches.set(e.pointerId, [e.clientX, e.clientY]); } });
  if (matchMedia('(pointer:fine)').matches) $('how').textContent = 'Move the mouse or use the arrow keys. Space to surge.';

  // ── screens ──
  const LANDS = ['Tulip Coast', 'Mango Lagoon', 'Candy Dusk', 'Ember Hills', 'Aurora Night'], SCALE = [0, 2, 4, 7, 9];
  let mode = 'title', paused = false, ready = false, lock = 0, best = 0, shown = -1, lastMult = 1, tip = false;
  try { best = +localStorage.getItem('longtail-best') || 0; } catch {}
  const pop = s => { const p = $('pop'); p.textContent = s; p.classList.remove('on'); void p.offsetWidth; p.classList.add('on'); };
  // A flight is saved every second, so a page update, a refresh or a closed tab doesn't end it.
  const KEEP = 60 * 60e3; let saved = null, savedAt = 0;
  const usable = s => s && s.v === 1 && s.at > Date.now() - KEEP && [s.score, s.dist, s.tail, s.meter, s.gems, s.chain].every(Number.isFinite) && s.score > 0 && s.tail > 0 ? s : null;
  function keep(st) { saved = st && { v: 1, at: Date.now(), score: st.score, dist: st.dist, tail: st.tail, meter: st.meter, gems: st.gems, chain: st.chain, run: LongtailBoard.runId() }; try { saved ? localStorage.setItem('longtail-flight', JSON.stringify(saved)) : localStorage.removeItem('longtail-flight'); } catch {} }
  function offer(s) {
    if (!usable(s) || mode !== 'title' || (saved && saved.at > s.at)) return; saved = s;
    if (ready) { $('play').textContent = `Carry on from ${Math.floor(s.score).toLocaleString()}`; $('fresh').hidden = false; }
  }
  try { offer(JSON.parse(localStorage.getItem('longtail-flight'))); } catch {}
  const hot = window.claude?.hot;
  hot?.snapshot?.(() => ({ flight: saved })); hot?.ready ? hot.ready(d => offer(d?.flight)) : offer(hot?.data?.flight);
  function start(from) {
    const seed = (Math.random() * 4e9) >>> 0; from = usable(from);
    LongtailBoard.started(from?.run); wakeAudio();
    if (from) { F(pk, 6).set([from.score, from.dist, from.tail, from.meter, from.gems, from.chain]); B.lt_resume(pg, 1, seed, pk, 6); } else { keep(null); B.lt_reset(pg, 1, seed, 1); }
    mode = 'play'; paused = false; lastMult = 1; tip = false; inp.surge = 0; inp.dx = inp.dy = 0;
    $('title').hidden = $('over').hidden = true; $('hud').hidden = $('pause').hidden = false; $('mult').textContent = '';
    document.activeElement?.blur?.();
    if (ac) { level(LEVEL.play); tone.frequency.setTargetAtTime(16000, ac.currentTime, .2); play(7, .75, .8); }
    pop(LANDS[from ? Math.floor(from.dist / 620) % 5 : 0]);
  }
  function pause(on) {
    if (mode !== 'play' || on === paused) return; paused = on; if (!on) document.activeElement?.blur?.(); $('paused').hidden = !on; $('pause').hidden = on;
    if (ac) { if (on) { ac.suspend(); hush?.pause(); } else wakeAudio(); }
  }
  function ended(st) {
    keep(null); mode = 'over'; lock = performance.now() + 900;
    const s = Math.floor(st.score), top = s > best; if (top) { best = s; try { localStorage.setItem('longtail-best', s); } catch {} }
    if (ac) { level(LEVEL.over, .8); tone.frequency.setTargetAtTime(900, ac.currentTime, .15); }
    setTimeout(() => { if (mode !== 'over') return; $('hud').hidden = $('pause').hidden = true; $('verdict').textContent = top ? 'New best flight' : 'Your tail ran out'; $('fs').textContent = s.toLocaleString(); $('fb').textContent = best.toLocaleString(); $('fg').textContent = st.gems; $('fc').textContent = st.chain; $('over').hidden = false; $('over').scrollTop = 0; LongtailBoard.ended({ score: s, gems: st.gems, chain: st.chain }); }, 1100);
  }
  $('again').onclick = $('fresh').onclick = () => { if (ready && performance.now() > lock) start(); };
  $('play').onclick = () => { if (ready) start(saved); };
  $('pause').onclick = () => pause(true); $('resume').onclick = () => pause(false); $('mute').onclick = e => { setMute(!muted); if (!muted && !paused) wakeAudio(); e.currentTarget.blur(); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) { if (mode === 'play') pause(true); else ac?.suspend(); hush?.pause(); } else if (mode !== 'play' && t0 >= 0) ac?.resume(); });
  setMute(muted);

  // ── one frame ──
  function step(dt, auto = 0) {
    clock += dt;
    const music = ac && t0 >= 0 && ac.state === 'running' ? Math.max(0, ac.currentTime - t0 - (ac.outputLatency || ac.baseLatency || 0)) : clock;
    // The mouse sets a position, so it keeps enough reach to touch every edge.
    const aim = Math.max(steer, .7);
    F(pk, 13).set([dt, inp.mode, inp.ax * aim, inp.ay * aim, inp.dx * steer, inp.dy * steer, (keys.has('r') - keys.has('l')) * steer, (keys.has('u') - keys.has('d')) * steer, inp.surge, music, innerWidth / innerHeight, calm, auto]);
    inp.dx = inp.dy = inp.surge = 0;
    B.lt_step(pg, 1, pk, 13);
    const u = I(pg, 16), f = F(pg, 48);
    const st = { score: f[2], dist: f[3], tail: f[4], meter: f[5], surge: f[6], combo: u[7], chain: u[8], gems: u[9] };
    for (let i = 0; i < u[1]; i++) {
      const v = f[17 + i * 2];
      switch (f[16 + i * 2]) {
        case 1: { const k = (v - 1) % 11; play(0, 2 ** ((SCALE[k % 5] + 12 * Math.floor(k / 5) - 12) / 12), .62); break; }
        case 2: play(1, 1, .7); navigator.vibrate?.(8); break;
        case 3: play(2, 1, 1); navigator.vibrate?.(60); if (ac) { tone.frequency.cancelScheduledValues(ac.currentTime); tone.frequency.setTargetAtTime(420, ac.currentTime, .02); tone.frequency.setTargetAtTime(16000, ac.currentTime + .7, .5); } pop('Ouch!'); break;
        case 4: play(3, 1, 1); navigator.vibrate?.([20, 30, 50]); pop('Surge!'); if (ac) level([.95, .95, .6, .7, 1], .08); break;
        case 5: play(4, .9 + Math.random() * .3, .75); navigator.vibrate?.(20); break;
        case 6: play(5, 1, .9); pop('Close!'); break;
        case 7: pop(LANDS[v % 5]); break;
        case 8: play(6, 1, 1); navigator.vibrate?.(150); ended(st); break;
        case 9: play(7, 1, .9); if (!tip) { tip = true; pop(inp.mode === 2 ? 'Tap Surge!' : 'Press space!'); } break;
      }
    }
    if (mode === 'play') {
      if (clock - savedAt > 1) { savedAt = clock; keep(st); }
      const s = Math.floor(st.score); if (s !== shown) $('score').textContent = (shown = s).toLocaleString();
      $('tail').firstChild.style.transform = `scaleX(${st.tail})`; for (const b of surges) { b.style.setProperty('--m', st.meter); b.classList.toggle('ready', st.meter >= 1 && st.surge <= 0); }
      const m = Math.min(9, 1 + Math.floor(st.combo / 12)); if (m !== lastMult) { $('mult').textContent = m > 1 ? '×' + m : ''; if (ac && t0 >= 0 && st.surge <= 0) level([.8, .85, .75, .75, m > 2 ? .6 : 0], .3); lastMult = m; }
      if (step.was > 0 && st.surge <= 0 && ac) level([.8, .85, .75, .75, m > 2 ? .6 : 0], .5); step.was = st.surge;
    }
    return st;
  }
  // Finds the best quality this device can keep smooth. It judges about every second, drops
  // further the slower it is, and goes back up if a drop didn't help (a phone capped at 30 fps).
  const pace = { n: 0, sum: 0, before: 0, fixed: false };
  function govern(ms) {
    if (!ready || pace.fixed) return;
    pace.sum += ms; pace.n++;
    if (pace.n < 3 || pace.sum < 900) return;
    const avg = pace.sum / pace.n; pace.n = pace.sum = 0;
    if (pace.before && avg > pace.before * .92 && avg < 40) { quality = pace.from; pace.fixed = true; return; }
    if (avg <= 21 || quality === LEVELS.length - 1) { pace.before = 0; return; }
    pace.before = avg; pace.from = quality;
    quality = Math.min(LEVELS.length - 1, quality + (avg > 150 ? 3 : avg > 60 ? 2 : 1));
  }
  let last = 0;
  function loop(now) {
    if (LT.manual) return;
    requestAnimationFrame(loop);
    const ms = Math.max(0, now - last); last = now; if (paused || document.hidden || !ms) return;
    // Slow frames are split into short steps, so the game keeps its speed.
    const t = Math.min(ms, 200), k = Math.ceil(t / 34);
    for (let i = 0; i < k; i++) step(t / k / 1000);
    render(); if (ms < 2000) govern(ms);
  }
  const LT = window.longtail = { manual: false, step, render, start, x: () => F(pg, 49)[48], card, level: v => { if (v >= 0) quality = v; return quality; }, govern };
  cv.addEventListener('webglcontextlost', e => { e.preventDefault(); fail('The graphics context was lost. Reload to keep playing.'); });
  render(); requestAnimationFrame(loop);
  try { await compose(); } catch (e) { console.warn('sound is off:', e); ac = null; }
  if (software) { $('slow').hidden = false; }
  ready = true; $('play').disabled = false; $('play').textContent = 'Fly'; { const s = saved; saved = null; offer(s); }
}
boot().catch(e => { console.error(e); fail('Longtail could not start: ' + e.message); });
}
