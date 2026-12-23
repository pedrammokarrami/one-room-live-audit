import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  timeout: 900000,
  expect: { timeout: 30000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['json', { outputFile: 'test-results/results.json' }], ['html', { outputFolder: 'test-results/html', open: 'never' }]],
  use: {
    baseURL: process.env.BASE_URL || 'http://127.0.0.1:8080',
    viewport: { width: 393, height: 852 },
    // Screenshot each test's end state; the scenario suite turns video on.
    video: 'off',
    launchOptions: {
      args: [
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--ignore-gpu-blocklist',
        '--disable-dev-shm-usage'
      ]
    }
  },
  webServer: {
    command: 'node tools/serve.mjs 8080',
    url: 'http://127.0.0.1:8080/index.html',
    reuseExistingServer: !process.env.CI,
    timeout: 30000
  }
});
