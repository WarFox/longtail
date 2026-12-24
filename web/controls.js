// Turns touches, mouse and keys into the numbers the engine steers by.
const KEYS = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down' };
const KEYBOARD = 0, MOUSE = 1, TOUCH = 2;

export function createControls(canvas, surgeButtons, strength) {
  let mode = KEYBOARD, ax = 0, ay = 0, dx = 0, dy = 0, surge = 0;
  const held = new Set(), touches = new Map();
  const touch = e => { mode = TOUCH; touches.set(e.pointerId, [e.clientX, e.clientY]); };

  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse') surge = 1; else { touch(e); if (touches.size > 1) surge = 1; }
    canvas.setPointerCapture?.(e.pointerId);
  });
  // One Surge button per thumb. A drag that starts on one still steers.
  for (const b of surgeButtons) b.addEventListener('pointerdown', e => { surge = 1; if (e.pointerType !== 'mouse') touch(e); });
  addEventListener('pointermove', e => {
    if (e.pointerType === 'mouse') { mode = MOUSE; ax = e.clientX / innerWidth * 2 - 1; ay = e.clientY / innerHeight * 2 - 1; return; }
    const was = touches.get(e.pointerId); if (!was) return;
    const w = Math.min(innerWidth, 560);
    dx += (e.clientX - was[0]) / w; dy -= (e.clientY - was[1]) / w; touches.set(e.pointerId, [e.clientX, e.clientY]);
  });
  for (const k of ['pointerup', 'pointercancel']) addEventListener(k, e => touches.delete(e.pointerId));
  addEventListener('keydown', e => { if (KEYS[e.code] && e.target.tagName !== 'INPUT') { held.add(KEYS[e.code]); mode = KEYBOARD; e.preventDefault(); } });
  addEventListener('keyup', e => held.delete(KEYS[e.code]));

  const drop = () => { dx = dy = surge = 0; };
  return {
    drop,
    surge() { surge = 1; },
    touching: () => mode === TOUCH,
    strength(v) { strength = v; },
    /** This frame's input. Drags and surges are used once. */
    take() {
      // The mouse sets a position, so it keeps enough reach to touch every edge.
      const aim = Math.max(strength, .7);
      const out = { mode, ax: ax * aim, ay: ay * aim, dx: dx * strength, dy: dy * strength, kx: (held.has('right') - held.has('left')) * strength, ky: (held.has('up') - held.has('down')) * strength, surge };
      drop(); return out;
    },
  };
}
