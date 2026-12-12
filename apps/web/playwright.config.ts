import { defineConfig, devices } from '@playwright/test';

const apiPort = Number(process.env.TEST_API_PORT ?? 18787);
const webPort = Number(process.env.TEST_WEB_PORT ?? 14173);
const baseURL = `http://127.0.0.1:${webPort}`;

export default defineConfig({
  testDir: './test-e2e',
  // En CI se repite una prueba fallida hasta dos veces; el informe la marca como inestable.
  retries: process.env.CI ? 2 : 0,
  use: { baseURL, ...devices['Desktop Chrome'] },
  webServer: [
    {
      command: 'npm run start -w apps/api',
      cwd: '../..',
      env: {
        DATABASE_PATH: ':memory:',
        PILAS_SESION_SIMULADA: '1',
        PORT: String(apiPort),
        API_TASA_LEGADO_INSTALACION: '3500',
      },
      url: `http://127.0.0.1:${apiPort}/salud`,
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: `npm run preview -w apps/web -- --host 127.0.0.1 --port ${webPort} --strictPort`,
      cwd: '../..',
      env: { API_PORT: String(apiPort) },
      url: baseURL,
      reuseExistingServer: false,
      timeout: 30_000,
    },
  ],
  reporter: 'list',
});
