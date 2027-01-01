// No flight can earn faster than this. Everything speeds up and packs tighter the further you go,
// so the limits must hold for the longest flights: a test flies the autopilot for 20 minutes.
const START = { score: 2000, gems: 10, chain: 40 }, PER_SECOND = { score: 8000, gems: 20, chain: 30 };
export const limit = (what, seconds) => START[what] + PER_SECOND[what] * seconds;
export const tooFast = (run, seconds) => Object.keys(START).some(k => run[k] > limit(k, seconds));
