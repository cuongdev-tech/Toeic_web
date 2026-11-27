import { defineConfig } from '@playwright/test';

const api = 'http://127.0.0.1:5201';
const web = 'http://127.0.0.1:5202';

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  use: { baseURL: web, trace: 'retain-on-failure' },
  webServer: [
    {
      command: 'node dist/server.js',
      url: `${api}/api/health`,
      env: { PORT: '5201', FRONTEND_URL: web },
    },
    {
      command: 'npx --no-install vite preview FE --host 127.0.0.1 --port 5202 --strictPort',
      url: web,
    },
  ],
});
