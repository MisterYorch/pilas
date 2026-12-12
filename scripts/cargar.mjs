import { randomUUID } from 'node:crypto';
import { openAsBlob } from 'node:fs';
import { basename, extname } from 'node:path';

async function obtenerJson(respuesta) {
  const datos = await respuesta.json();
  if (!respuesta.ok) {
    throw new Error(datos?.error?.mensaje ?? `La API devolvió HTTP ${respuesta.status}.`);
  }
  return datos;
}

async function cargar() {
  const [ruta, ...extras] = process.argv.slice(2);
  if (!ruta || extras.length || extname(ruta).toLowerCase() !== '.xlsx') {
    throw new Error('Uso: npm run cargar -- <ruta.xlsx>');
  }

  const puerto = Number(process.env.PORT ?? 8787);
  if (!Number.isInteger(puerto) || puerto < 1 || puerto > 65535) {
    throw new Error('PORT debe ser un puerto entre 1 y 65535.');
  }

  let archivo;
  try {
    archivo = await openAsBlob(ruta, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
  } catch {
    throw new Error('No se pudo abrir el archivo .xlsx. Comprueba la ruta y el permiso de lectura.');
  }

  const base = `http://127.0.0.1:${puerto}/v2`;
  const headers = new Headers({ 'X-Actor-Id': process.env.IMPORTACION_ACTOR_ID ?? 'supervisor' });
  const sesion = await obtenerJson(await fetch(`${base}/sesion`, { headers, redirect: 'error' }));
  headers.set('X-Servidor-Id', sesion.servidorId);
  headers.set('X-Revision-Permisos', sesion.revisionPermisos);

  const formulario = new FormData();
  formulario.set('archivo', archivo, basename(ruta));
  formulario.set('id', randomUUID());
  formulario.set('versionPlantilla', '1');
  const informe = await obtenerJson(await fetch(`${base}/importaciones`, {
    method: 'POST', headers, body: formulario, redirect: 'error',
  }));
  headers.set('Content-Type', 'application/json');
  const recibo = await obtenerJson(await fetch(`${base}/importaciones/${informe.id}/aplicar`, {
    method: 'POST', headers, body: JSON.stringify({ revision: informe.revision }), redirect: 'error',
  }));
  console.log(JSON.stringify(recibo));
}

cargar().catch((error) => {
  console.error(error instanceof TypeError ? 'No se pudo conectar con la API local. Comprueba que esté en ejecución.' : error.message);
  process.exitCode = 1;
});
