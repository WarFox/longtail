# Longtail

A 3D browser game written in [Blood](https://blood-lang.org). You fly a sky dragon down a river, collect gems in time with the music to grow its tail, and dodge thorns.

**[Play it in your browser](https://longtail.warfox.workers.dev)**

<img src="docs/title.jpg" width="300" alt="The title screen: a red dragon in a Santa hat flies towards you over blue water, above buttons for Fly and Daily flight"> <img src="docs/flight.jpg" width="300" alt="In flight: seen from behind, the pink dragon weaves between purple thorns on a river lined with trees, with the score and Surge buttons on screen">

Blood runs the rules, builds every 3D model and makes all the music and sound effects, in about 100 KB of WebAssembly. A thin layer of JavaScript puts it on the screen with WebGL and plays the sound.

## How it's built

| File | What it does |
|---|---|
| `src/math.blood` | Sine, exp2, vectors, noise, land height |
| `src/mesh.blood` | All fifteen 3D models, built from code |
| `src/game.blood` | The rules: flight, course patterns, worlds, collisions, score |
| `src/draw.blood` | Camera, palettes, instances, the dragon's skin, sparks |
| `src/synth.blood` | The soundtrack (seven stems) and eight sound effects |
| `web/engine.js` | The only file that knows Blood's memory and field order. Tests use it too |
| `web/renderer.js`, `web/shaders.js` | WebGL drawing and quality levels |
| `web/sound.js`, `web/controls.js` | Audio playback; touch, mouse and keys |
| `web/main.js`, `web/board.js` | Screens and saved flights; the leaderboard panel |
| `web/quests.js`, `web/rivals.js` | Missions and dragons; who to beat, who beat you, challenge links |
| `server/worker.js` | The leaderboard API |

The rules never touch the browser, and the browser never decides a rule. If you change the order of anything in `lt_state`, `lt_step` or `resume`, change the matching list in `web/engine.js`.

A course is a seed: each pattern draws its random numbers from the seed and its own number, so nothing a player does changes what comes next. The daily flight uses today's date (UTC) as its seed.

## Work on it

You need Clang and `wasm-ld`: `sudo apt install clang lld` on Ubuntu 24.04, or `brew install llvm lld` on a Mac. On Linux x86-64, `npm run toolchain` then installs the pinned Blood compiler into `.toolchain/`. On a Mac, [install Blood](https://github.com/anomalyco/blood#get-started) 0.0.23 or newer.

```sh
npm ci
npm run toolchain   # Linux only
npm run build       # src/*.blood -> longtail.wasm -> web/longtail-wasm.js
npm run dev         # game and leaderboard on http://localhost:8787
```

| Command | What it checks |
|---|---|
| `npm run check` | Blood types, ownership and lint |
| `npm test` | Blood unit tests, then whole games flown by the autopilot and every sound rendered |
| `npm run e2e` | The real page and Worker in Chromium: drawing, sound, saving a score, refusing cheats |

The built module isn't committed. CI builds it once, tests that build, and deploys the same files.

## CI and deploys

`.github/workflows/ci.yml` runs on every pull request and on `main`. A green `main` deploys to Cloudflare with `scripts/deploy.sh`, which:

1. finds the `longtail` D1 database, or creates it the first time
2. applies new files in `migrations/`
3. deploys the page and Worker
4. creates `RUN_SECRET`, the key that signs flights, the first time
5. checks that the live site answers

It needs `CLOUDFLARE_API_TOKEN` (Workers Scripts and D1: edit) and `CLOUDFLARE_ACCOUNT_ID` as repository secrets. Without them the deploy is skipped with a warning.

Migrations run before the new Worker goes live, so keep each one compatible with the Worker it replaces. To roll back, revert the pull request.

For your own domain, uncomment `routes` in `wrangler.jsonc`. The token then also needs Workers Routes: edit and DNS: edit on that zone.

## Seasons

From 18 December the game dresses for Christmas, and from 31 December to 3 January for New Year, by the player's own calendar. It changes only looks and sounds: a test checks that the same flight scores the same in every season. Tap the title five times to try them on at any time of year.

## Things to chase

- **Power-ups** come in pairs, one on each side of the river, and you can only reach one: fire breath, a bubble that takes a hit, or a gem magnet. They thin out as you go and stop at 12 km, so every flight still ends.
- **Moments** come every five patterns: a comet to catch, a leaping whale, or a slipstream of hoops. All three come round before one repeats.
- **Rivals:** a flight shows the next score above yours. The title says who has taken your place since you last looked, and a finished flight can be shared as a challenge link.
- **Missions** open three at a time, and unlock seven more dragons. They live in the player's browser and carry over between seasons. Add one to `MISSIONS` in `web/quests.js`, and keep the last dragon's `at` equal to the number of missions.

## Difficulty

`npm run balance` flies four kinds of player, from a child to an ace, over 15 courses and prints how long each lasts. They see gems and thorns as they are drawn, react late and aim badly. The numbers to turn are at the top of `src/game.blood` and in `cruise`, `heat`, `pace` and `gap`. `pace` matters most: going faster isn't harder by itself, because the gaps stretch with speed.

To end a season, set `SEASON_ENDS` in `wrangler.jsonc`. The title counts down to it for the last two weeks, and flights that take off later aren't ranked.

The new season opens with a ceremony for last season's top three, once for each returning player. The winner has a crown beside their name, and on their dragon, until the season after. Clear `SEASON_ENDS` when you raise `SEASON`.

The number players see is one less than `SEASON`, because the first was the game's opening hour. If a change makes old scores unfair, raise `SEASON` in both `web/board.js` and `server/worker.js`. Boards and personal bests start again, and old runs stay in the database.

## Leaderboard

Each player's best flight is ranked by score. Equal scores go to the longer chain, then to whoever got there first.

The server signs each flight's start time, scores a flight once, and rejects scores earned faster than the game allows. That stops casual cheating, not a determined one. The database keeps a chosen name, scores, flight times and a hashed random browser id, and no IP addresses.

Remove a player's scores:

```sh
npx wrangler d1 execute longtail --remote --command "DELETE FROM runs WHERE name = 'Name here'"
```

## Contributing

Bug reports and ideas are welcome: please open an issue. I'm not taking code contributions for now, so please don't send pull requests. Keeping one owner lets me release Longtail in places the AGPL doesn't fit, such as app stores.

## Licence

Copyright © 2026 Deepu Mohan Puthrote.

The code is under the [GNU Affero General Public License, version 3 only](LICENSE). You can use, change and share it, including commercially. If you share a changed version, or let people play one online, you must offer them its source under the same licence.

The licence doesn't cover the Longtail name or logo. If you publish your own version, please give it a different name and don't suggest it's the official game.

If you'd like to use the code under other terms, open an issue.
