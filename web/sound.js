// Plays the music and effects that the engine renders. Callers say what happened, not how it sounds.
const STEMS = [[0], [1], [2, 3], [4, 5], [6]]; // drums, bass, pad, arpeggio, lead
const MIX = { title: [0, 0, .8, .5, 0], play: [.8, .85, .75, .75, 0], hot: [.8, .85, .75, .75, .6], surge: [.95, .95, .6, .7, 1], boss: [.95, 1, 0, .35, 0], over: [0, 0, .8, .25, 0] };
const FX = { gem: 0, hoop: 1, hit: 2, surge: 3, smash: 4, near: 5, over: 6, ready: 7 };
const SCALE = [0, 2, 4, 7, 9]; // major pentatonic: every note fits every chord
// Festive tunes for the gems, in semitones from D. Both are long out of copyright.
const TUNES = {
  1: [4, 4, 4, 4, 4, 4, 4, 7, 0, 2, 4, 5, 5, 5, 5, 5, 4, 4, 4, 4, 2, 2, 4, 2, 7, 4, 4, 4, 4, 4, 4, 4, 7, 0, 2, 4, 5, 5, 5, 5, 5, 4, 4, 4, 7, 7, 5, 2, 0], // Jingle Bells
  2: [-5, 0, 0, 0, 4, 2, 0, 2, 4, 0, 0, 4, 7, 9, 9, 7, 4, 4, 0, 2, 0, 2, 4, 0, -3, -3, -5, 0], // Auld Lang Syne
};
const OPEN = 16000, EFFECTS = .8, MUSIC = .72;

export function createSound(engine, muted) {
  const AC = window.AudioContext || window.webkitAudioContext;
  let ac, effects, music, tone, gains = [], started = -1, hush, tune, notes = 0;
  const stems = [], fx = [];

  async function prepare(progress) {
    if (!AC) return;
    const total = STEMS.flat().length + 1; let done = 0;
    const tick = () => { progress(++done / total); return new Promise(r => setTimeout(r)); };
    const buffer = channels => { const b = new AudioBuffer({ length: channels[0].length, numberOfChannels: channels.length, sampleRate: engine.sampleRate }); channels.forEach((c, i) => b.copyToChannel(c, i)); return b; };
    for (const set of STEMS) { const channels = []; for (const i of set) { channels.push(engine.stem(i)); await tick(); } stems.push(buffer(channels)); }
    for (let i = 0; i < engine.fxCount; i++) fx.push(buffer([engine.effect(i)]));
    await tick();
  }

  function build() {
    // An iPhone's silent switch mutes web audio unless the page says it is playing media.
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
    ac = new AC();
    const limit = ac.createDynamicsCompressor(); limit.threshold.value = -9; limit.ratio.value = 6; limit.attack.value = .004; limit.release.value = .16; limit.connect(ac.destination);
    effects = ac.createGain(); effects.gain.value = muted ? 0 : EFFECTS; effects.connect(limit);
    // Only the music is muffled by a hit.
    tone = ac.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = OPEN; tone.Q.value = .4; tone.connect(limit);
    music = ac.createGain(); music.gain.value = muted ? 0 : MUSIC; music.connect(tone);
    gains = stems.map(() => { const g = ac.createGain(); g.gain.value = 0; g.connect(music); return g; });
  }

  // Older iPhones have no audioSession: a looping silent media element has the same effect.
  function holdSession() {
    if (navigator.audioSession || !/iP(hone|ad|od)|Mac/.test(navigator.platform) || !navigator.maxTouchPoints) return;
    if (!hush) {
      const n = 8000, d = new DataView(new ArrayBuffer(44 + n)), text = (o, t) => [...t].forEach((c, i) => d.setUint8(o + i, c.charCodeAt(0)));
      text(0, 'RIFF'); d.setUint32(4, 36 + n, true); text(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true);
      d.setUint32(24, n, true); d.setUint32(28, n, true); d.setUint16(32, 1, true); d.setUint16(34, 8, true); text(36, 'data'); d.setUint32(40, n, true);
      for (let i = 0; i < n; i++) d.setUint8(44 + i, 128);
      hush = new Audio(URL.createObjectURL(new Blob([d], { type: 'audio/wav' }))); hush.loop = true; hush.setAttribute('playsinline', '');
    }
    if (hush.paused) hush.play().catch(() => {});
  }

  const live = () => ac && started >= 0;
  const muffle = (hz, at, speed) => tone.frequency.setTargetAtTime(hz, ac.currentTime + at, speed);

  return {
    prepare,
    /** Call from a tap or key press: phones only trust audio that starts in one. */
    wake() {
      if (!AC || !stems.length) return;
      try { if (!ac) build(); } catch (e) { console.warn('sound is off:', e); ac = null; return; }
      if (ac.state !== 'running') ac.resume().catch(() => {});
      holdSession();
      if (started >= 0) return;
      started = ac.currentTime + .06;
      stems.forEach((b, i) => { const s = ac.createBufferSource(); s.buffer = b; s.loop = true; s.connect(gains[i]); s.start(started); });
    },
    rest() { ac?.suspend(); hush?.pause(); },
    asleep: () => live() && ac.state !== 'running',
    /** Seconds into the music as the player hears it, or null while it is silent. */
    time: () => live() && ac.state === 'running' ? Math.max(0, ac.currentTime - started - (ac.outputLatency || ac.baseLatency || 0)) : null,
    mix(name, speed = .5) { if (live()) gains.forEach((g, i) => g.gain.setTargetAtTime(MIX[name][i], ac.currentTime, speed)); },
    clear() { if (live()) muffle(OPEN, 0, .2); },
    dull() { if (live()) muffle(900, 0, .15); },
    knock() { if (live()) { tone.frequency.cancelScheduledValues(ac.currentTime); muffle(420, 0, .02); muffle(OPEN, .7, .5); } },
    play(name, volume = 1, rate = 1) {
      if (!live() || muted) return;
      const s = ac.createBufferSource(), g = ac.createGain(); s.buffer = fx[FX[name]]; s.playbackRate.value = rate; g.gain.value = volume; s.connect(g); g.connect(effects); s.start();
    },
    /** Gems climb the scale as the chain grows, or pick out a tune in season. */
    gem(chain) {
      const k = (chain - 1) % 11, step = tune ? tune[notes++ % tune.length] : SCALE[k % 5] + 12 * Math.floor(k / 5) - 12;
      this.play('gem', .62, 2 ** (step / 12));
    },
    festive(season) { tune = TUNES[season]; notes = 0; },
    restart() { notes = 0; },
    muted: () => muted,
    mute(on) { muted = on; if (ac) { effects.gain.setTargetAtTime(on ? 0 : EFFECTS, ac.currentTime, .03); music.gain.setTargetAtTime(on ? 0 : MUSIC, ac.currentTime, .03); } },
  };
}
