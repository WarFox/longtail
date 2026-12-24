# Longtail

A 3D browser game written in [Blood](https://blood-lang.org). You fly a sky dragon down a river, collect gems in time with the music to grow its tail, and dodge thorns.

| File | What it does |
|---|---|
| `src/math.blood` | Sine, exp2, vectors, noise, land height |
| `src/mesh.blood` | All eleven 3D models, built from code |
| `src/game.blood` | Flight, course patterns, collisions, score |
| `src/draw.blood` | Camera, five palettes, instances, the dragon's skin, sparks |
| `src/synth.blood` | The soundtrack (seven stems) and eight sound effects |
| `web/shaders.js` | GLSL: sky, land and water, models, bloom |
| `web/host.js` | Input, buffer uploads, audio playback, menus |

## Work on it

On Linux x86-64, `npm run toolchain` installs the pinned Blood compiler and a Clang that works with it into `.toolchain/`. On a Mac, [install Blood](https://github.com/anomalyco/blood#get-started) and Clang 19 or newer with `wasm-ld`, and point `BLOOD_CC` at that Clang if it isn't the default.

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

## Leaderboard

The server signs each flight's start time, scores a flight once, and rejects scores earned faster than the game allows. That stops casual cheating, not a determined one. The database keeps a chosen name, scores, times and a hashed random browser id, and no IP addresses.

Remove a player's scores:

```sh
npx wrangler d1 execute longtail --remote --command "DELETE FROM runs WHERE name = 'Name here'"
```
