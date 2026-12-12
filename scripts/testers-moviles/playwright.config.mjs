import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

const ronda = process.env.PILAS_RONDA;
if (!ronda) throw new Error('Inicia la pasada con scripts/testers-moviles/ejecutar.sh.');
const manifiesto = readFileSync(join(ronda, 'manifiesto'), 'utf8').trim();
const { base, evidencias, noche } = JSON.parse(readFileSync(manifiesto, 'utf8'));
if (!/^\d{4}-\d{2}-\d{2}$/.test(noche)) throw new Error('Fecha inválida en el manifiesto sintético.');

const raiz = fileURLToPath(new URL('../..', import.meta.url));
const baseURL = 'http://127.0.0.1:15140';
const perfiles = [
  ['iPhone SE', 'iPhone SE', 'webkit'],
  ['Android Pixel 7', 'Pixel 7', 'chromium'],
  ['Escritorio', 'Desktop Chrome', 'chromium'],
];

export default defineConfig({
  testMatch: 'recorrido.spec.mjs',
  outputDir: join(ronda, 'resultados'),
  metadata: { noche },
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 8_000 },
  use: {
    baseURL,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
    screenshot: 'only-on-failure',
  },
  reporter: [['list'], ['json', { outputFile: join(ronda, 'informe.json') }]],
  projects: perfiles.flatMap(([nombre, dispositivo, browserName]) =>
    ['es-EC', 'en-US'].map((locale) => ({
      name: `${nombre} ${locale}`,
      use: { ...devices[dispositivo], locale, timezoneId: 'America/Guayaquil', browserName },
    }))),
  webServer: [
    {
      command: 'npm run start -w apps/api',
      cwd: raiz,
      env: {
        DATABASE_PATH: base, EVIDENCIAS_DIR: evidencias, PORT: '19140',
        API_SEMILLA_SINTETICA: '0', MODELO_DIR: join(ronda, 'modelos'),
      },
      url: 'http://127.0.0.1:19140/salud',
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: 'npm run preview -w apps/web -- --host 127.0.0.1 --port 15140 --strictPort',
      cwd: raiz,
      env: { API_PORT: '19140', TLS_CERT: '', TLS_KEY: '', PILAS_DEMO_ORIGEN: '' },
      url: baseURL,
      reuseExistingServer: false,
      timeout: 30_000,
    },
  ],
});
