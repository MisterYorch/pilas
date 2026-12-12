import { serve } from '@hono/node-server';
import { readFileSync } from 'node:fs';
import { createApp } from './app.js';
import { defaultDatabasePath, openDatabase } from './database.js';

const databasePath = process.env.DATABASE_PATH ?? defaultDatabasePath();
const db = openDatabase(databasePath);
const app = createApp(db, { exigirCuentas: process.env.PILAS_SESION_SIMULADA !== '1' });
const eventos = db.prepare('SELECT COUNT(*) AS total FROM eventos').get() as { total: number };
if (eventos.total === 0 && process.env.API_SEMILLA_SINTETICA !== '0') {
  const seed = db.prepare('INSERT OR IGNORE INTO eventos (id, tipo, payload, creado_en) VALUES (?, ?, ?, ?)');
  const fixture = JSON.parse(readFileSync(new URL('../../../fixtures/sinteticos/intervenciones.json', import.meta.url), 'utf8')) as { eventos: Array<{ id: string; tipo: string; creadoEn: string; payload: unknown }> };
  for (const evento of fixture.eventos) seed.run(evento.id, evento.tipo, JSON.stringify(evento.payload), evento.creadoEn);
}
const port = Number(process.env.PORT ?? 8787);
serve({ fetch: app.fetch, hostname: '127.0.0.1', port }, (info) => console.log(`API local en http://localhost:${info.port}`));
