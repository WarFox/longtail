import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'tests', testMatch: '*.e2e.mjs', workers: 1, timeout: 120000, forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:8787', viewport: { width: 375, height: 667 }, hasTouch: true, screenshot: 'only-on-failure',
    launchOptions: { executablePath: process.env.CHROME || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
  },
  // Never reuse a server: a fresh one has an empty rate limit.
  webServer: { command: 'npm run dev', url: 'http://localhost:8787', reuseExistingServer: false, timeout: 60000, gracefulShutdown: { signal: 'SIGTERM', timeout: 3000 } },
});
