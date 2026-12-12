import { randomUUID } from 'node:crypto';
import { expect, test } from 'vitest';
import type { RespuestaPreventivo } from '../../../packages/dominio/src/preventivo/index.js';
import { columnas } from '../../../packages/dominio/src/importacion/libro.js';
import { LibroExcel } from '../../../fixtures/sinteticos/guion-demo/libro.js';
import { entornoEntrega, fotosEntrega } from './entrega-fixture.js';

// Datos inventados. TMP-153: proyección del plan preventivo, solo lectura.
const actividades = [
  { codigo: 'BOM-M', empresa: 'Empresa Ficticia', sistema: 'Bombeo de prueba', descripcion: 'Revisar la bomba', periodicidadTexto: 'Mensual', periodicidadDias: 30, turno: 'nocturno', duracionMin: 120 },
  { codigo: 'BOM-A', empresa: 'Empresa Ficticia', sistema: 'Bombeo de prueba', descripcion: 'Cambiar el rodete', periodicidadTexto: 'Anual', periodicidadDias: 365 },
  { codigo: 'BOM-X', empresa: 'Empresa Ficticia', sistema: 'Bombeo de prueba', descripcion: 'Limpiar el pozo', periodicidadTexto: 'Según lluvias' },
  { codigo: 'SEN-T', empresa: 'Otra empresa ficticia', sistema: 'Señales de prueba', descripcion: 'Probar la señal', periodicidadDias: 90 },
];

test('P1-2: proyecta desde el fin real verificado, con los permisos del tablero y sin escribir', async () => {
  const entorno = entornoEntrega();
  try {
    const { db, confirmar, cabeceras, propuesta, plan, request, subir } = entorno;
    db.prepare(`UPDATE catalogos_v2 SET contenido = json_set(contenido, '$.actividades', json(?)) WHERE version=1`)
      .run(JSON.stringify(actividades));
    const hecha = randomUUID();
    const alta = await confirmar('supervisor', propuesta(0, { tipo: 'intervencion-planificada', datos: {
      plan: { ...plan, numeroIot: 'IOT-BOM-HECHA', codigoActividad: 'BOM-M', inicio: { fecha: '2026-11-20', hora: '23:30' },
        fin: { fecha: '2026-11-21', hora: '01:00' } },
    } }, hecha));
    const inicio = await confirmar('mantenedor', {
      ...propuesta(alta.version, { tipo: 'intervencion-iniciada', datos: {} }, hecha),
      capturadoEnDispositivo: '2026-12-05T23:30:00-05:00',
    });
    const prueba = await subir('mantenedor', fotosEntrega.despues, hecha);
    const entrega = await confirmar('mantenedor', {
      ...propuesta(inicio.version, { tipo: 'entrega-registrada', datos: { evidencias: [prueba] } }, hecha),
      capturadoEnDispositivo: '2026-12-05T21:00:00-10:00',
    });
    const recepcion = await confirmar('operador', propuesta(entrega.version, { tipo: 'recepcion-registrada', datos: {} }, hecha));
    const lista = async () => (await (await request('/v2/preventivo?desde=2026-12-10&semanas=6', {
      headers: await cabeceras('supervisor'),
    })).json() as RespuestaPreventivo).semanas.flatMap(({ fechas }) => fechas);
    expect((await lista()).find(({ codigoActividad }) => codigoActividad === 'BOM-M')).toMatchObject({ origen: 'plan' });
    await confirmar('supervisor', propuesta(recepcion.version, { tipo: 'verificacion-registrada', datos: {} }, hecha));
    const pendiente = randomUUID();
    await confirmar('supervisor', propuesta(0, { tipo: 'intervencion-planificada', datos: {
      plan: { ...plan, numeroIot: 'IOT-BOM-PENDIENTE', codigoActividad: 'BOM-M', inicio: { fecha: '2026-12-01', hora: '23:30' }, fin: undefined },
    } }, pendiente));
    // Una proyección antigua conserva su horario previsto, pero carece de captura de fin.
    db.prepare(`UPDATE proyecciones_v2 SET estado='aprobada', estado_json=json_set(estado_json, '$.estado', 'aprobada') WHERE intervencion_id=?`).run(pendiente);

    const supervisor = await cabeceras('supervisor');
    const ruta = '/v2/preventivo?desde=2026-12-10&semanas=6';
    expect((await request(ruta)).status).toBe(401);
    expect((await request(ruta, { headers: { ...supervisor, 'X-Revision-Permisos': 'previa' } })).status).toBe(409);
    for (const mala of ['desde=2026-02-30', 'semanas=0', 'semanas=27', 'semanas=dos', 'desde=2026-12-10&desde=2026-12-11', 'otro=1']) {
      expect((await request(`/v2/preventivo?${mala}`, { headers: supervisor })).status, mala).toBe(400);
    }
    const eventos = db.prepare('SELECT COUNT(*) AS n FROM eventos_v2').get();

    const respuesta = await request(ruta, { headers: supervisor });
    expect(respuesta.status).toBe(200);
    expect(respuesta.headers.get('Cache-Control')).toBe('no-store');
    const cuerpo = await respuesta.json() as RespuestaPreventivo;
    expect(cuerpo).toMatchObject({ desde: '2026-12-10', hasta: '2027-01-21', versionCatalogo: 1, inicioPlan: null, actividades: 4 });
    expect(cuerpo.semanas).toHaveLength(6);
    const filas = cuerpo.semanas.flatMap(({ fechas }) => fechas);
    expect(filas.filter(({ codigoActividad }) => codigoActividad === 'BOM-M')).toEqual([
      expect.objectContaining({
        // r3 P1-A: la noche del 5-dic (inicio 23:30, entrega 02:00 del 6) ancla en la noche del 5 y no corre un día.
        fecha: '2027-01-05', origen: 'ultima-intervencion', ancla: '2026-12-05', anclaReferencia: 'IOT-BOM-HECHA',
        inicio: '2027-01-05T23:00', fin: '2027-01-06T01:00', cruzaMedianoche: true, vencida: false,
      }),
    ]);
    expect(filas.find(({ codigoActividad }) => codigoActividad === 'BOM-A')).toMatchObject({ fecha: '2026-12-10', origen: 'plan' });
    expect(cuerpo.sinPeriodicidad).toEqual([expect.objectContaining({ codigoActividad: 'BOM-X', periodicidadTexto: 'Según lluvias' })]);
    expect(filas.some(({ empresa }) => empresa === 'Otra empresa ficticia')).toBe(true);

    const mantenedor = await (await request(ruta, { headers: await cabeceras('mantenedor') })).json() as RespuestaPreventivo;
    expect(mantenedor.actividades).toBe(3);
    expect(mantenedor.semanas.flatMap(({ fechas }) => fechas).every(({ empresa }) => empresa === 'Empresa Ficticia')).toBe(true);
    const operador = await request(ruta, { headers: await cabeceras('operador') });
    expect(operador.status).toBe(200);

    const porDefecto = await (await request('/v2/preventivo', { headers: supervisor })).json() as RespuestaPreventivo;
    expect(porDefecto.semanas).toHaveLength(8);
    expect(db.prepare('SELECT COUNT(*) AS n FROM eventos_v2').get()).toEqual(eventos);
  } finally {
    entorno.cerrar();
  }
});

test('P1-1: cada alta comienza en su propia importación, aunque antes se cargaran solo zonas', async () => {
  const entorno = entornoEntrega();
  try {
    const { db, cabeceras, request } = entorno;
    const supervisor = await cabeceras('supervisor');
    db.prepare('DELETE FROM catalogos_v2').run();
    const vacio = await (await request('/v2/preventivo?desde=2026-12-10&semanas=1', { headers: supervisor })).json() as RespuestaPreventivo;
    expect(vacio).toMatchObject({ versionCatalogo: 0, actividades: 0, inicioPlan: null, sinPeriodicidad: [] });
    expect(vacio.semanas[0]!.fechas).toEqual([]);

    async function aplicar(fecha: string, actividad?: string) {
      const libro = new LibroExcel();
      for (const [hoja, campos] of Object.entries(columnas)) {
        const h = libro.addWorksheet(hoja);
        h.addRow(campos);
        if (hoja === 'zonas' && !actividad) {
          const zona: Record<string, string | number> = { codigo: 'Z-PRUEBA', nombre: 'Zona inventada', tipo: 'pozo', orden_lineal: 10 };
          h.addRow(campos.map((campo) => zona[campo]));
        }
        if (hoja === 'actividades' && actividad) {
          const fila: Record<string, string | number> = {
            codigo: actividad, empresa: 'Empresa Ficticia', sistema: 'Bombeo de prueba',
            descripcion: 'Cambiar el rodete', periodicidad_texto: 'Anual', periodicidad_dias: 365,
          };
          h.addRow(campos.map((campo) => fila[campo]));
        }
      }
      const id = randomUUID();
      const form = new FormData();
      form.set('id', id);
      form.set('versionPlantilla', '1');
      form.set('archivo', new Blob([new Uint8Array(await libro.xlsx.writeBuffer())]), 'plan-inventado.xlsx');
      const informe = await request('/v2/importaciones', { method: 'POST', headers: supervisor, body: form });
      expect(informe.status, await informe.clone().text()).toBe(201);
      const { revision } = await informe.json() as { revision: string };
      const recibo = await request(`/v2/importaciones/${id}/aplicar`, {
        method: 'POST', headers: { ...supervisor, 'Content-Type': 'application/json' }, body: JSON.stringify({ revision }),
      });
      expect(recibo.status, await recibo.clone().text()).toBe(200);
      db.prepare('UPDATE importaciones_v2 SET aplicado_en = ? WHERE id = ?').run(fecha, id);
    }
    await aplicar('2026-11-15T03:00:00.000Z');
    await aplicar('2026-12-01T03:00:00.000Z', 'BOM-A');
    await aplicar('2026-12-11T03:00:00.000Z', 'BOM-B');
    const conPlan = await (await request('/v2/preventivo?desde=2026-12-10&semanas=1', { headers: supervisor })).json() as RespuestaPreventivo;
    expect(conPlan.inicioPlan).toBe('2026-11-30');
    // r3 P1-B: la primera fecha del 30-nov no se sugiere en el pasado; sale hoy como vencida con su ciclo pendiente.
    expect(conPlan.semanas[0]!.fechas).toEqual([
      expect.objectContaining({
        codigoActividad: 'BOM-A', fecha: '2026-12-10', fechaPrevista: '2026-11-30', primeraFecha: false, vencida: true, ciclosPendientes: 1,
      }),
      expect.objectContaining({ codigoActividad: 'BOM-B', fecha: '2026-12-10', primeraFecha: true, vencida: false, ciclosPendientes: 0 }),
    ]);
  } finally {
    entorno.cerrar();
  }
});
