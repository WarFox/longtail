// What to say about a season that is about to end. No browser dependencies, so the tests use it too.
const MINUTE = 60e3, HOUR = 60 * MINUTE, DAY = 24 * HOUR, NOTICE = 14 * DAY;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const timeLeft = ms => ms >= 2 * DAY ? plural(Math.floor(ms / DAY), 'day') : ms >= 2 * HOUR ? plural(Math.floor(ms / HOUR), 'hour') : plural(Math.max(1, Math.floor(ms / MINUTE)), 'minute');

/** The line for the title, or '' when there is nothing to announce. `ends` is a time or null. */
export function seasonLine({ season, ends, rows }, now) {
  if (!ends || ends - now > NOTICE) return '';
  const first = rows[0], score = first?.score.toLocaleString('en-GB');
  if (now >= ends) return `Season ${season} is over. ${first ? `${first.me ? 'You' : first.name} won with ${score}! ` : ''}Season ${season + 1} starts soon.`;
  return `Season ${season} ends in ${timeLeft(ends - now)}. ${first ? first.me ? `You lead with ${score}.` : `${first.name} leads with ${score}. Can you take the crown?` : 'The crown is still free.'}`;
}
/** The exact end, in the reader's own time, for the board. */
export function seasonEnds({ season, ends }, now, zone) {
  if (!ends || ends - now > NOTICE) return '';
  // A minute early, so an end at midnight names the day people think of.
  const at = new Date(ends - MINUTE), part = o => at.toLocaleString('en-GB', { ...o, timeZone: zone });
  return `Season ${season} ${now >= ends ? 'ended' : 'ends'} on ${part({ weekday: 'long' })} ${part({ day: 'numeric', month: 'long' })} at ${part({ hour: '2-digit', minute: '2-digit' })}, your time`;
}
