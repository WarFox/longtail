// The real page and Worker, run locally by `wrangler dev`.
import { test, expect } from '@playwright/test';
import { createHmac, randomUUID } from 'node:crypto';
import { SEASON } from '../web/board.js';

// A run id as the Worker signs it, for a flight that began `age` ms ago.
const signed = age => { const t = `${Date.now() - age}.${randomUUID()}`; return `${t}.${createHmac('sha256', 'local-only').update(t).digest('hex')}`; };
const post = (request, path, data) => request.post('/api/' + path, { data });
// Listens to what reaches the speakers.
const LISTEN = `{ const c = AudioNode.prototype.connect; AudioNode.prototype.connect = function (d, ...a) { if (d instanceof AudioDestinationNode) { const n = this.context.createAnalyser(); n.fftSize = 32768; c.call(this, n); window.heard = () => { const b = new Float32Array(32768); n.getFloatTimeDomainData(b); return Math.sqrt(b.reduce((s, x) => s + x * x, 0) / b.length); }; window.audio = this.context; } return c.call(this, d, ...a); }; }`;

async function open(page, path = '/') {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  await page.addInitScript(LISTEN);
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction('window.longtail'); await page.evaluate('longtail.manual = true'); // software WebGL is slow: step by hand
  await expect(page.locator('#play')).toBeEnabled({ timeout: 60000 }); await page.evaluate('longtail.level(0)');
  return errors;
}
const crash = page => page.evaluate('for (let i = 0; i < 40000; i++) if (longtail.step(1 / 60).tail <= 0) break');

test('the game draws, plays sound, recovers from an interruption and mutes', async ({ page }) => {
  const errors = await open(page);
  await page.tap('#play');
  await page.evaluate('for (let i = 0; i < 120; i++) longtail.step(1 / 60, 1); longtail.render()');
  await expect(page.locator('#hud')).toBeVisible();
  // More than a few colours on screen: the shaders ran.
  expect(await page.evaluate(`(() => { longtail.render(); const g = document.getElementById('c').getContext('webgl2'), w = g.drawingBufferWidth, h = g.drawingBufferHeight, p = new Uint8Array(w * h * 4); g.readPixels(0, 0, w, h, g.RGBA, g.UNSIGNED_BYTE, p); const s = new Set(); for (let i = 0; i < p.length; i += 4 * 97) s.add(p[i] >> 4 << 8 | p[i + 1] >> 4 << 4 | p[i + 2] >> 4); return s.size; })()`)).toBeGreaterThan(50);
  await expect.poll(() => page.evaluate('heard()'), { timeout: 15000 }).toBeGreaterThan(.02);
  await page.evaluate('audio.suspend()'); await page.touchscreen.tap(100, 300);
  await expect.poll(() => page.evaluate('audio.state')).toBe('running');
  await page.tap('#mute'); await expect.poll(() => page.evaluate('heard()'), { timeout: 15000 }).toBeLessThan(.001);
  expect(errors).toEqual([]);
});

test('the credit opens the Blood site and leaves the game on its title', async ({ page, context }) => {
  await context.route('https://blood-lang.org/**', r => r.fulfill({ body: 'Blood' }));
  const errors = await open(page);
  await expect(page.locator('#made')).toHaveText(/^Written in Blood, \d+ KB of WebAssembly$/);
  const [site] = await Promise.all([page.waitForEvent('popup'), page.tap('#made a')]);
  await expect(site).toHaveURL('https://blood-lang.org/'); await site.close();
  await expect(page.locator('#title')).toBeVisible();
  // By keyboard too: Enter follows the link and doesn't start a flight.
  await page.focus('#made a'); await Promise.all([page.waitForEvent('popup'), page.keyboard.press('Enter')]);
  await expect(page.locator('#title')).toBeVisible();
  expect(errors).toEqual([]);
});

test('either thumb can surge', async ({ page }) => {
  const errors = await open(page);
  await page.tap('#play');
  for (const side of ['.surge.l', '.surge.r']) {
    await page.evaluate('for (let i = 0; i < 9000; i++) { const s = longtail.step(1 / 60, 1); if (s.meter >= 1 && s.surge <= 0) break; }');
    await expect(page.locator('.surge.ready')).toHaveCount(2);
    await page.locator(side).dispatchEvent('pointerdown', { pointerType: 'touch', pointerId: 9 });
    expect(await page.evaluate('longtail.step(1 / 60, 1).surge')).toBeGreaterThan(5);
    await page.evaluate("dispatchEvent(new PointerEvent('pointerup', { pointerId: 9 }))");
  }
  await page.evaluate('for (let i = 0; i < 40; i++) longtail.step(1 / 60, 1); longtail.render()');
  await page.screenshot({ path: 'test-results/surge.png' });
  expect(errors).toEqual([]);
});

test('the steering slider changes the controls and is remembered', async ({ page }) => {
  const errors = await open(page);
  // How far the camera moves sideways for one second of the right arrow key.
  const reach = async v => {
    await page.tap('#pause'); await page.locator('#steer-in').fill(String(v)); await expect(page.locator('#steer-v')).toHaveText(v + '%'); await page.tap('#resume');
    return page.evaluate(`(() => { longtail.start(); const at = () => longtail.state().x; const a = at(); dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight' })); for (let i = 0; i < 9; i++) longtail.step(1 / 60); dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowRight' })); for (let i = 0; i < 60; i++) longtail.step(1 / 60); return at() - a; })()`);
  };
  await page.tap('#play');
  const slow = await reach(50), fast = await reach(150);
  expect(slow).toBeGreaterThan(0); expect(fast / slow).toBeCloseTo(3, 0);
  await page.reload(); await expect(page.locator('#steer-in')).toHaveValue('150');
  expect(errors).toEqual([]);
});

test('a reload in mid-flight offers to carry on, and a finished flight does not', async ({ page }) => {
  const errors = await open(page);
  await page.tap('#play');
  // A flight is saved once a second, so nothing older than that may be lost.
  const before = await page.evaluate('(() => { let s; for (let i = 0; i < 1500; i++) { const now = longtail.step(1 / 60, 1); if (i === 1430) s = now; } return s; })()');
  await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForFunction('window.longtail'); await page.evaluate('longtail.manual = true');
  await expect(page.locator('#play')).toContainText('Carry on from', { timeout: 60000 });
  await page.tap('#play');
  const after = await page.evaluate('longtail.step(1 / 60, 1)');
  expect(after.score).toBeGreaterThanOrEqual(before.score); expect(after.gems).toBeGreaterThanOrEqual(before.gems);
  await crash(page);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#play')).toHaveText('Fly', { timeout: 60000 });
  expect(errors).toEqual([]);
});

test('quality drops until play is smooth, and recovers on a phone capped at 30 fps', async ({ page }) => {
  const errors = await open(page);
  const after = (from, frame, frames) => page.evaluate(`(() => { longtail.level(${from}); for (let i = 0; i < ${frames}; i++) longtail.govern((${frame})(longtail.level())); return longtail.level(); })()`);
  // A card that needs 700 ms at best quality and 14 ms at level 3.
  expect(await after(0, 'q => [700, 500, 200, 14, 10, 8][q]', 200)).toBe(3);
  for (const q of [0, 2, 4, 5]) { await page.evaluate(`longtail.level(${q}); longtail.render()`); expect(await page.evaluate("document.getElementById('c').getContext('webgl2').getError()")).toBe(0); }
  // Low power mode: 33 ms a frame whatever the quality.
  expect(await after(0, 'q => 33.4', 400)).toBe(0);
  expect(errors).toEqual([]);
});

test('the daily flight keeps its own best and board, and carries on as a daily flight', async ({ page }) => {
  const errors = await open(page);
  await expect(page.locator('#daily-note')).toHaveText('Today only, not for the season');
  await page.tap('#daily'); await expect(page.locator('#pop')).toContainText(/daily flight/i);
  await page.evaluate('for (let i = 0; i < 90; i++) longtail.step(1 / 60, 1)');
  await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForFunction('window.longtail'); await page.evaluate('longtail.manual = true');
  await expect(page.locator('#play')).toContainText('Carry on from', { timeout: 60000 }); await page.tap('#play');
  await crash(page); await expect(page.locator('#verdict')).toContainText('Daily flight');
  await expect(page.locator('#tab-daily')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#daily-rule')).toBeVisible();
  await page.evaluate("navigator.share = d => { window.shared = d; return Promise.resolve(); }");
  await page.tap('#share'); const shared = await page.evaluate('window.shared');
  expect(shared.text).toMatch(/^Longtail daily, \d+ \w+: [\d,]+\. .*Beat me!$/); expect(new URL(shared.url).searchParams.get('day')).toBe(String(Math.floor(Date.now() / 864e5)));
  await page.screenshot({ path: 'test-results/daily.png' });
  await page.tap('#tab-endless'); await expect(page.locator('#daily-rule')).toBeHidden();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#daily-note')).toContainText(/^Best today [\d,]+\. Not for the season$/, { timeout: 60000 });
  await expect(page.locator('#play')).toHaveText('Fly');
  expect(errors).toEqual([]);
});

test('the season follows the calendar, and tapping the title tries on the others', async ({ page }) => {
  const errors = await open(page), at = async date => { await page.clock.setFixedTime(new Date(date)); await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForFunction('window.longtail'); await page.evaluate('longtail.manual = true'); };
  const line = page.locator('#tagline');
  await at('2027-06-15T12:00:00'); await expect(line).toContainText('Grow your tail');
  await at('2026-12-25T12:00:00'); await expect(line).toHaveText('Merry Christmas!');
  await at('2026-12-31T12:00:00'); await expect(line).toHaveText('Happy New Year 2027!');
  await at('2027-01-01T12:00:00'); await expect(line).toHaveText('Happy New Year 2027!');
  for (let i = 0; i < 5; i++) await page.tap('#logo');
  await expect(line).toContainText('Grow your tail');
  expect(errors).toEqual([]);
});

test('a finished flight reaches the leaderboard', async ({ page }) => {
  await page.route('**/api/run', r => r.fulfill({ json: { run: signed(20 * 60e3) } }));
  const errors = await open(page), name = 'P' + Date.now().toString(36);
  await expect(page.locator('#leaders')).toBeVisible();
  await page.tap('#play'); await crash(page);
  expect((await page.inputValue('#name')).length).toBeLessThanOrEqual(14); await expect(page.locator('#name')).not.toHaveValue('');
  await page.screenshot({ path: 'test-results/name.png' });
  await page.fill('#name', name); await page.tap('#sign button:not(#dice)');
  await expect(page.locator('#rank')).toContainText('this season');
  await page.tap('#again'); await expect(page.locator('#over')).toBeHidden();
  expect(errors).toEqual([]);
});

test('the server refuses forged, impossible and rude entries', async ({ request }) => {
  const player = randomUUID(), entry = { season: SEASON, player, name: 'Tester', score: 900, gems: 3, chain: 3 };
  const status = async over => (await post(request, 'score', { ...entry, ...over })).status();
  const { run } = await (await post(request, 'run', {})).json();
  expect(await status({ run, score: 999999 })).toBe(403);
  expect(await status({ run: `${Date.now() - 9e5}.x.${'a'.repeat(64)}` })).toBe(403);
  expect(await status({ run: signed(3 * 3600e3) })).toBe(403);
  expect(await status({ run: signed(60e3), name: 'sh1thead' })).toBe(400);
  expect(await status({ run: signed(60e3), season: SEASON - 1 })).toBe(409);
  expect((await request.post('/api/run', { headers: { origin: 'https://evil.example' } })).status()).toBe(403);
  const once = signed(60e3);
  expect(await status({ run: once, score: 5000 })).toBe(200);
  const again = await (await post(request, 'score', { ...entry, run: once, score: 9000 })).json();
  expect(again.endless.rows.filter(r => r.me).map(r => r.score).every(n => n === 5000)).toBe(true); expect(again.endless.rank).toBeGreaterThan(0);
  // A daily score belongs to the day it took off, and stays off the endless board.
  const day = Math.floor(Date.now() / 864e5), other = randomUUID();
  expect(await status({ player: other, run: signed(60e3), day: day - 3 })).toBe(409);
  const { daily, endless } = await (await post(request, 'score', { ...entry, player: other, run: signed(1e3), score: 1400, day })).json();
  expect(daily.rank).toBeGreaterThan(0); expect(endless.rank).toBe(null); expect(endless.rows.some(r => r.me)).toBe(false);
});

test('equal scores go to the longer chain, then to whoever was first', async ({ request }) => {
  // Higher every ten seconds, so rows left by earlier local runs never crowd these off the board.
  const score = Math.floor(Date.now() / 1e4) - 1.79e8, fly = async (name, chain, player = randomUUID()) => (await post(request, 'score', { season: SEASON, player, name, score, gems: 3, chain, run: signed(6900e3) })).json();
  await fly('Short', 10); await fly('Later', 20); const { endless } = await fly('Longest', 30); const last = await fly('Last', 20);
  const names = last.endless.rows.filter(r => r.score === score).map(r => r.name);
  expect(names).toEqual(['Longest', 'Later', 'Last', 'Short']); expect(endless.rows.find(r => r.me).name).toBe('Longest');
  // The rank agrees with the row, and a player's own longer chain replaces their shorter one.
  expect(last.endless.rank).toBe(1 + last.endless.rows.findIndex(r => r.me));
  const me = randomUUID(), name = 'A' + Date.now().toString(36); await fly(name, 5, me); const again = await fly(name, 25, me);
  expect(again.endless.rows.filter(r => r.name === name).map(r => r.chain)).toEqual([25]);
});

const row = (name, score, chain, me = false) => ({ name, score, chain, me });
const LAST = { season: 1, podium: [{ name: 'Juniper', score: 345678, chain: 409, me: false, crown: true }, { name: 'Otto', score: 123456, chain: 230, me: true }, { name: 'Sample Name', score: 78901, chain: 135, me: false }] };
const boards = (page, rows, rank) => page.route('**/api/board', r => r.fulfill({ json: { daily: { rows: [], rank: null }, endless: { rows, rank }, season: 2, ends: null, last: LAST } }));

test('the title says who took your place, and the board names last season\'s champion', async ({ page }) => {
  await page.addInitScript(`localStorage.setItem('longtail-seen', '{"season":${SEASON},"rank":1}')`);
  await boards(page, [row('Juniper', 90000, 300), row('Otto', 70000, 200, true), row('Pearl', 70000, 90)], 2);
  const errors = await open(page);
  await expect(page.locator('#news')).toHaveText('Juniper took your number 1 spot90,000. Win it back?');
  await page.setViewportSize({ width: 395, height: 648 }); await page.addStyleTag({ content: '#slow{display:none!important}' }); await page.evaluate('longtail.step(1 / 60); longtail.render()');
  await page.screenshot({ path: 'test-results/news.png' });
  await page.tap('#leaders'); await expect(page.locator('#champion')).toHaveText('Season 1 champion: Juniper, 345,678');
  await expect(page.locator('#rows li').nth(1)).toContainText('70,000, chain 200');
  await page.screenshot({ path: 'test-results/board.png' });
  await page.tap('#back'); await expect(page.locator('#news')).toBeHidden();
  expect(errors).toEqual([]);
});

test('a challenge link sets the score to chase, and passing it is announced', async ({ page }) => {
  await boards(page, [], null);
  const errors = await open(page, '/?beat=Otto&score=400');
  await expect(page.locator('#news')).toHaveText('Otto dares you to beat 400Tap Fly to try');
  await page.tap('#play'); await page.evaluate('longtail.step(1 / 60, 1)'); await expect(page.locator('#rival')).toContainText('Otto, ');
  await page.evaluate('for (let i = 0; i < 6000 && longtail.step(1 / 60, 1).score < 401; i++);'); await page.evaluate('longtail.step(1 / 60, 1)');
  await expect(page.locator('#toast')).toContainText('You passed Otto!'); await expect(page.locator('#rival')).toHaveText("You're in the lead");
  expect(errors).toEqual([]);
});

test('missions unlock a dragon that can be chosen and is remembered', async ({ page }) => {
  const errors = await open(page);
  await page.tap('#hangar-open'); await expect(page.locator('#missions li')).toHaveCount(3); await expect(page.locator('#dragons button:enabled')).toHaveCount(1);
  await page.tap('#hangar-back'); await page.tap('#play');
  await page.evaluate('for (let i = 0; i < 6000; i++) longtail.step(1 / 60, 1)');
  await crash(page); await expect(page.locator('#earned')).toContainText('New dragon: Jade'); await expect(page.locator('#share')).toBeVisible();
  await page.screenshot({ path: 'test-results/over.png' });
  await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForFunction('window.longtail'); await page.evaluate('longtail.manual = true');
  await page.tap('#hangar-open'); await page.getByRole('button', { name: 'Jade' }).click();
  await expect(page.getByRole('button', { name: 'Jade' })).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: 'test-results/hangar.png' });
  expect(await page.evaluate("localStorage.getItem('longtail-dragon')")).toBe('1');
  expect(errors).toEqual([]);
  expect(errors).toEqual([]);
});

test('the title counts down to the end of the season and keeps the dragon\'s face clear', async ({ page }) => {
  await page.route('**/api/board', r => r.fulfill({ json: { daily: { rows: [], rank: null }, endless: { rows: [{ name: 'Fourteen Chars', score: 345678, me: false }], rank: null }, season: 1, ends: Date.now() + 5.5 * 864e5 } }));
  // An iPhone in Safari, with its bars showing.
  await page.setViewportSize({ width: 395, height: 648 });
  const errors = await open(page);
  await expect(page.locator('#news b')).toHaveText('Season 1 ends in 5 days'); await expect(page.locator('#news span')).toHaveText('Fourteen Chars leads, 345,678');
  await expect(page.locator('#tagline')).toBeHidden();
  // This browser has no graphics card, so it shows a note that phones don't.
  await page.addStyleTag({ content: '#slow{display:none!important}' });
  await page.evaluate('longtail.step(1 / 60); longtail.render()'); await page.screenshot({ path: 'test-results/season.png' });
  const box = id => page.locator(id).boundingBox(), news = await box('#news'), play = await box('#play');
  expect(play.y - news.y - news.height).toBeGreaterThan(140);
  await page.tap('#news'); await expect(page.locator('#ends')).toContainText('your time'); await page.screenshot({ path: 'test-results/ends.png' });
  expect(errors).toEqual([]);
});

test('a flight that takes off after the season ends is not ranked', async ({ request }) => {
  const after = Date.parse('2099-01-01T00:00:00Z') + 1000, r = await post(request, 'score', { season: SEASON, player: randomUUID(), name: 'Late', score: 5, gems: 0, chain: 0, run: signed(Date.now() - after) });
  expect(r.status()).toBe(409); expect((await r.json()).error).toContain(`Season ${SEASON - 1} is over`);
  expect((await (await post(request, 'board', {})).json()).season).toBe(SEASON - 1);
});

test('a new season opens by honouring the last champion, once', async ({ page }) => {
  await page.addInitScript(`localStorage.setItem('longtail-best-${SEASON - 1}', '123456')`);
  await boards(page, [{ ...row('Juniper', 5000, 20), crown: true }, row('Otto', 900, 9, true)], 2);
  const errors = await open(page);
  await expect(page.locator('#finale-name')).toHaveText('Juniper'); await expect(page.locator('#finale-title')).toHaveText('Season 1 champion');
  await expect(page.locator('#finale-next')).toContainText('2. Otto, 123,456'); await expect(page.locator('#title')).toBeHidden();
  await page.evaluate('for (let i = 0; i < 60; i++) longtail.step(1 / 60); longtail.render()'); await page.screenshot({ path: 'test-results/finale.png' });
  await page.tap('#finale-go'); await expect(page.locator('#title')).toBeVisible();
  await page.tap('#leaders'); await expect(page.locator('#rows .crown')).toHaveCount(1); await page.screenshot({ path: 'test-results/crowned.png' });
  await page.reload({ waitUntil: 'domcontentloaded' }); await expect(page.locator('#play')).toHaveText('Fly', { timeout: 60000 }); await expect(page.locator('#finale')).toBeHidden();
  expect(errors).toEqual([]);
});

test('the champion is told so, and a newcomer is not interrupted', async ({ page }) => {
  await page.route('**/api/board', r => r.fulfill({ json: { daily: { rows: [], rank: null }, endless: { rows: [], rank: null }, season: 2, ends: null, last: { ...LAST, podium: [{ ...LAST.podium[0], me: true }] } } }));
  const errors = await open(page); await expect(page.locator('#leaders')).toBeVisible(); await expect(page.locator('#finale')).toBeHidden();
  await page.evaluate(`localStorage.clear(); localStorage.setItem('longtail-best-${SEASON - 1}', '345678')`); await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#finale-title')).toHaveText("You're the Season 1 champion!", { timeout: 60000 }); await expect(page.locator('#finale-note')).toContainText('Your dragon wears the crown');
  expect(errors).toEqual([]);
});

test('without 3D graphics the page still shows the game, and shared links have a picture', async ({ page, request }) => {
  await page.addInitScript("HTMLCanvasElement.prototype.getContext = () => null");
  await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  const picture = page.waitForResponse('**/preview.jpg'); await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#fail')).toContainText('Longtail is a 3D game'); expect((await picture).ok()).toBe(true);
  await page.screenshot({ path: 'test-results/no3d.png' });
  const image = new URL(await page.locator('meta[property="og:image"]').getAttribute('content')), r = await request.get(image.pathname);
  expect(r.headers()['content-type']).toBe('image/jpeg');
});
