import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'tests', testMatch: '*.e2e.mjs', workers: 1, timeout: 120000, forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:8787', viewport: { width: 375, height: 667 }, hasTouch: true, screenshot: 'only-on-failure',
    launchOptions: { executablePath: process.env.CHROME || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
  },
  // The whole suite comes from one address, so the test server allows more than 60 requests a minute.
  // Its season ends in 2099, so the tests can take off after the end.
  webServer: { command: `sed 's/"limit": 60/"limit": 6000/; s/"SEASON_ENDS": ""/"SEASON_ENDS": "2099-01-01T00:00:00Z"/' wrangler.jsonc > wrangler.test.jsonc && npx wrangler d1 migrations apply DB --local -c wrangler.test.jsonc && npx wrangler dev -c wrangler.test.jsonc --var RUN_SECRET:local-only`, url: 'http://localhost:8787', reuseExistingServer: false, timeout: 60000, gracefulShutdown: { signal: 'SIGTERM', timeout: 3000 } },
});
