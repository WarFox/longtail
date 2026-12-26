// Draws what the engine describes. It knows WebGL and nothing about the rules of the game.
import { SH } from './shaders.js';

// Models that stand on the banks, which are thinned out at low quality and not reflected.
const PLANTS = [0, 1, 9];

export function createRenderer(canvas, engine, calm) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
  if (!gl) throw Object.assign(Error('no WebGL 2'), { friendly: 'Longtail is a 3D game, and this browser has 3D graphics (WebGL 2) switched off. Turn it on, or open the game in another browser.' });
  const MESH = engine.meshCount, CAP = engine.size.perMesh, first = engine.modelStarts, cv = canvas;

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
  const bMesh = buf(engine.models, gl.STATIC_DRAW), bInst = buf(engine.size.instances * 4, gl.DYNAMIC_DRAW), bSkin = buf(engine.size.skin * 4, gl.DYNAMIC_DRAW), bPts = buf(engine.size.sparks * 4, gl.DYNAMIC_DRAW);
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

  function render() {
    size(); const Q = LEVELS[quality];
    const { uniforms: U, instances: inst, counts: n, skin, sparks } = engine.draw();
    for (const m of PLANTS) n[m] = Math.ceil(n[m] * Q.plants);
    gl.bindBuffer(gl.ARRAY_BUFFER, bInst);
    for (let m = 0; m < MESH; m++) if (n[m]) gl.bufferSubData(gl.ARRAY_BUFFER, m * CAP * 48, inst, m * CAP * 12, n[m] * 12);
    gl.bindBuffer(gl.ARRAY_BUFFER, bSkin); if (n[MESH]) gl.bufferSubData(gl.ARRAY_BUFFER, 0, skin, 0, n[MESH] * 12);
    gl.bindBuffer(gl.ARRAY_BUFFER, bPts); if (n[MESH + 1]) gl.bufferSubData(gl.ARRAY_BUFFER, 0, sparks, 0, n[MESH + 1] * 8);
    const use = k => { const q = prog[k]; gl.useProgram(q.p); if (q.u['U[0]']) gl.uniform4fv(q.u['U[0]'], U); return q.u; };
    gl.bindFramebuffer(gl.FRAMEBUFFER, scene.f); gl.viewport(0, 0, W, H);
    gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.disable(gl.DEPTH_TEST);
    gl.uniform1f(use('sky').lite, Q.lite); gl.bindVertexArray(empty); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST);
    // Everything over the river is drawn twice: once upside down as its reflection.
    for (const mir of Q.mirror ? [1, 0] : [0]) {
      let u = use('inst'); gl.uniform1f(u.mir, mir);
      for (let m = 0; m < MESH; m++) {
        if (!n[m] || (mir && PLANTS.includes(m))) continue;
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

  // Finds the best quality this device can keep smooth. It judges about every second, drops
  // further the slower it is, and goes back up if a drop didn't help (a phone capped at 30 fps).
  const pace = { n: 0, sum: 0, before: 0, fixed: false };
  function govern(ms) {
    if (pace.fixed) return;
    pace.sum += ms; pace.n++;
    if (pace.n < 3 || pace.sum < 900) return;
    const avg = pace.sum / pace.n; pace.n = pace.sum = 0;
    if (pace.before && avg > pace.before * .92 && avg < 40) { quality = pace.from; pace.fixed = true; return; }
    if (avg <= 21 || quality === LEVELS.length - 1) { pace.before = 0; return; }
    pace.before = avg; pace.from = quality;
    quality = Math.min(LEVELS.length - 1, quality + (avg > 150 ? 3 : avg > 60 ? 2 : 1));
  }

  return { render, govern, card, software, level: v => { if (v >= 0) quality = v; return quality; } };
}
