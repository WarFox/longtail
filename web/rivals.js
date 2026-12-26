// The race against other players' scores: who is next above you, who has overtaken you since you
// were last here, and challenge links. No browser dependencies, so the tests use it too.
const clean = n => String(n || '').normalize('NFKC').replace(/[^\p{L}\p{N} _.-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 14);

/** A challenge is a name, a score and, for a daily flight, its day. */
export const challengeUrl = (site, { name, score, day }) => `${site}?${new URLSearchParams({ beat: name, score, ...(day == null ? {} : { day }) })}`;
export function readChallenge(search, today) {
  const q = new URLSearchParams(search), name = clean(q.get('beat')), score = +q.get('score'), day = q.has('day') ? +q.get('day') : null;
  return name.length > 1 && Number.isInteger(score) && score > 0 && score <= 1e8 && (day === null || day === today) ? { name, score, day } : null;
}

/** The chase during one flight. `rows` are the board's, `extra` a challenge or null. */
export function createChase(rows, extra) {
  const left = [...rows.filter(r => !r.me), ...(extra ? [extra] : [])].filter(r => r.score > 0).sort((a, b) => a.score - b.score);
  const any = left.length > 0;
  return {
    next: () => left[0] || null, leading: () => any && !left.length,
    /** Drops everyone `score` has passed and returns the last of them. */
    passed(score) { let who = null; while (left.length && score > left[0].score) who = left.shift(); return who; },
  };
}

/** What changed since `seen` ({ season, rank }): the player now standing in your old place. */
export function overtaken(seen, season, { rows, rank }) {
  if (!seen || seen.season !== season || !rank || rank <= seen.rank) return null;
  const who = rows[seen.rank - 1];
  return who && !who.me ? { name: who.name, score: who.score, place: seen.rank } : null;
}
