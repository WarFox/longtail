// Missions and the dragons they unlock. Three missions are open at a time; finishing one opens the
// next. No browser dependencies, so the tests use it too.

// Dragon n in this list is row n of `SKINS` in src/draw.blood. `at` is how many missions unlock it.
export const DRAGONS = [
  { name: 'Ember', at: 0, look: ['#ff5f6e', '#7a5cff'] }, { name: 'Jade', at: 3, look: ['#3ccf80', '#d3ff52'] },
  { name: 'Frost', at: 6, look: ['#b5e6ff', '#3d7dff'] }, { name: 'Lava', at: 9, look: ['#4a0d12', '#ff7a1f'] },
  { name: 'Bubblegum', at: 13, look: ['#ff90c8', '#a5e2ff'] }, { name: 'Midnight', at: 17, look: ['#2a1d6b', '#d46bff'] },
  { name: 'Gold', at: 21, look: ['#ffd34d', '#ff8a1f'] }, { name: 'Rainbow', at: 24, look: ['#ff4f7b', '#ffd02e', '#35d07f', '#4a8dff', '#b45cff'] },
];
// `of` names a count below. Counts are for one flight, except `days`, which is kept for good.
export const MISSIONS = [
  { id: 'gems60', of: 'gems', goal: 60, text: 'Collect 60 gems in one flight' },
  { id: 'hoops8', of: 'hoops', goal: 8, text: 'Fly through 8 hoops in one flight' },
  { id: 'power2', of: 'powers', goal: 2, text: 'Pick up 2 power-ups in one flight' },
  { id: 'slain1', of: 'slain', goal: 1, text: 'Smash a thorn serpent' },
  { id: 'comet1', of: 'comets', goal: 1, text: 'Catch a comet' },
  { id: 'score25', of: 'score', goal: 25000, text: 'Score 25,000' },
  { id: 'chain100', of: 'chain', goal: 100, text: 'Make a chain of 100' },
  { id: 'day1', of: 'days', goal: 1, text: 'Fly a daily flight' },
  { id: 'near10', of: 'near', goal: 10, text: 'Brush past 10 thorns in one flight' },
  { id: 'smash60', of: 'smash', goal: 60, text: 'Smash 60 thorns in one flight' },
  { id: 'aurora', of: 'worlds', goal: 4, text: 'Reach Aurora Night' },
  { id: 'gold5', of: 'gold', goal: 5, text: 'Grab 5 golds in one flight' },
  { id: 'slain4', of: 'slain', goal: 4, text: 'Smash 4 serpents in one flight' },
  { id: 'score100', of: 'score', goal: 100000, text: 'Score 100,000' },
  { id: 'comet3', of: 'comets', goal: 3, text: 'Catch 3 comets in one flight' },
  { id: 'chain250', of: 'chain', goal: 250, text: 'Make a chain of 250' },
  { id: 'days3', of: 'days', goal: 3, text: 'Fly the daily flight on 3 days' },
  { id: 'smash300', of: 'smash', goal: 300, text: 'Smash 300 thorns in one flight' },
  { id: 'lap2', of: 'worlds', goal: 9, text: 'Reach Aurora Night twice in one flight' },
  { id: 'slain8', of: 'slain', goal: 8, text: 'Smash 8 serpents in one flight' },
  { id: 'gems1000', of: 'gems', goal: 1000, text: 'Collect 1,000 gems in one flight' },
  { id: 'days7', of: 'days', goal: 7, text: 'Fly the daily flight on 7 days' },
  { id: 'score500', of: 'score', goal: 500000, text: 'Score 500,000' },
  { id: 'score1000', of: 'score', goal: 1000000, text: 'Score 1,000,000' },
];
const OPEN = 3;
const COUNTS = { hoop: 'hoops', smash: 'smash', near: 'near', gold: 'gold', slain: 'slain', power: 'powers', comet: 'comets' };

export function createQuests({ load, save }) {
  const kept = load('quests') || {}, done = new Set(kept.done || []);
  let days = kept.days || 0, lastDay = kept.lastDay ?? null, counts = {};
  const store = () => save('quests', { done: [...done], days, lastDay });
  const earned = () => MISSIONS.filter(m => done.has(m.id)).length;
  const value = m => m.of === 'days' ? days : counts[m.of] || 0;
  return {
    open: () => MISSIONS.filter(m => !done.has(m.id)).slice(0, OPEN).map(m => ({ ...m, now: Math.min(m.goal, Math.floor(value(m))) })),
    earned, unlocked: n => earned() >= (DRAGONS[n]?.at ?? Infinity),
    /** `day` is set for a daily flight. A resumed flight keeps the totals the engine saved. */
    begin(day = null, flight = null) {
      counts = flight ? { gems: flight.gems, chain: flight.chain, score: flight.score } : {};
      if (day !== null && day !== lastDay) { days++; lastDay = day; store(); }
    },
    event(kind) { const c = COUNTS[kind]; if (c) counts[c] = (counts[c] || 0) + 1; },
    /** Call each frame of a flight. Returns the missions it finished and any dragon they unlocked. */
    check({ gems, chain, score, world }) {
      Object.assign(counts, { gems, chain, score, worlds: world });
      const won = this.open().filter(m => value(m) >= m.goal); if (!won.length) return null;
      const before = earned(); won.forEach(m => done.add(m.id)); store();
      return { missions: won, dragon: DRAGONS.find(d => d.at > before && d.at <= earned()) || null };
    },
  };
}
