import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { createApp } from '../src/app.js';
import { RespuestaNoImplementadaSchema, RespuestaV2NoImplementadaSchema } from '../src/rutas/no-implementado.js';

export async function comprobarRutaReservada(metodo: string, ruta: string, corte: string): Promise<void> {
  const db = new Database(':memory:');
  try {
    const respuesta = await createApp(db).request(ruta, { method: metodo });
    assert.equal(respuesta.status, 501);
    assert.match(respuesta.headers.get('content-type') ?? '', /^application\/json/);
    assert.equal(RespuestaNoImplementadaSchema.parse(await respuesta.json()).corte, corte);
  } finally {
    db.close();
  }
}

export async function comprobarRutaV2Reservada(metodo: string, ruta: string, corte: string): Promise<void> {
  const db = new Database(':memory:');
  try {
    const respuesta = await createApp(db).request(ruta, { method: metodo });
    assert.equal(respuesta.status, 501);
    assert.equal(respuesta.headers.get('cache-control'), 'no-store');
    const cuerpo = RespuestaV2NoImplementadaSchema.parse(await respuesta.json());
    assert.equal(cuerpo.error.detalles.corte, corte);
  } finally {
    db.close();
  }
}
