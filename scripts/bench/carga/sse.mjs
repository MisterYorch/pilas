import { get } from 'node:http';
import { setTimeout as esperar } from 'node:timers/promises';

export function conectar(url, headers, cursor) {
  const inicio = performance.now();
  const datos = { listo: null, latidos: 0, eventos: [], fallo: null };
  let buffer = '';
  let cerrando = false;
  let resolver;
  const listo = new Promise((resolve) => { resolver = resolve; });
  const fallar = (mensaje) => {
    if (!cerrando) datos.fallo ??= mensaje;
    resolver();
  };
  const ruta = cursor === undefined ? '/v2/flujo' : `/v2/flujo?despues=${cursor}`;
  const solicitud = get(new URL(ruta, url), { headers, agent: false }, (respuesta) => {
    if (respuesta.statusCode !== 200 || !respuesta.headers['content-type']?.startsWith('text/event-stream')) {
      respuesta.resume();
      fallar(`HTTP ${respuesta.statusCode}`);
      return;
    }
    respuesta.setEncoding('utf8');
    respuesta.on('data', (fragmento) => {
      buffer += fragmento;
      for (let fin = buffer.indexOf('\n\n'); fin !== -1; fin = buffer.indexOf('\n\n')) {
        const ahora = Date.now();
        const cuadro = buffer.slice(0, fin);
        buffer = buffer.slice(fin + 2);
        const tipo = /^event: (.+)$/m.exec(cuadro)?.[1];
        const seq = /^id: (\d+)$/m.exec(cuadro)?.[1];
        try {
          if (tipo === 'listo' && seq && !datos.listo) {
            datos.listo = { seq, ms: performance.now() - inicio };
            resolver();
          } else if (tipo === 'latido') {
            datos.latidos++;
          } else if (tipo === 'message' && seq) {
            const { id, momento } = JSON.parse(/^data: (.+)$/m.exec(cuadro)?.[1]);
            const latencia = ahora - Date.parse(momento);
            if (typeof id !== 'string' || !Number.isFinite(latencia)) throw new Error('Aviso SSE inválido.');
            datos.eventos.push([seq, id, latencia, performance.now() - inicio]);
          } else {
            throw new Error('Cuadro SSE inesperado.');
          }
        } catch (error) {
          fallar(error.message);
          solicitud.destroy();
          return;
        }
      }
    });
    respuesta.on('error', (error) => fallar(error.message));
    respuesta.on('close', () => fallar('El flujo se cerró.'));
  });
  solicitud.on('error', (error) => fallar(error.message));
  solicitud.setTimeout(30_000, () => {
    fallar('El flujo quedó inactivo 30 s.');
    solicitud.destroy();
  });
  return { listo, datos, cerrar: () => { cerrando = true; solicitud.destroy(); } };
}

export async function comprobarEntrega(clientes, esperados) {
  const plazo = performance.now() + 5000;
  while (performance.now() < plazo && clientes.some(({ datos }, i) =>
    !datos.fallo && datos.eventos.length < esperados[i].length)) {
    await esperar(20);
  }
  const resumen = { esperados: 0, recibidos: 0, perdidos: 0, inesperados: 0, desordenados: 0, fallosConexion: 0 };
  for (const [i, { datos }] of clientes.entries()) {
    const faltan = new Map(esperados[i].map(({ seq, id }) => [seq, id]));
    resumen.esperados += faltan.size;
    resumen.recibidos += datos.eventos.length;
    if (datos.fallo || !datos.listo) resumen.fallosConexion++;
    let anterior = BigInt(datos.listo?.seq ?? 0);
    for (const [seq, id] of datos.eventos) {
      if (faltan.get(seq) === id) faltan.delete(seq);
      else resumen.inesperados++;
      const actual = BigInt(seq);
      if (actual <= anterior) resumen.desordenados++;
      anterior = actual;
    }
    resumen.perdidos += faltan.size;
  }
  return resumen;
}
