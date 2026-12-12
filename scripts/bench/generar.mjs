import { closeSync, mkdirSync, openSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { performance } from 'node:perf_hooks';
import { openDatabase } from '../../apps/api/src/database.ts';
import { migrar } from '../../apps/api/src/migraciones/index.ts';
import { reducirEventoV2 } from '../../packages/dominio/src/sincronizacion/proyeccion.ts';

const { values } = parseArgs({ options: {
  directorio: { type: 'string', default: '/var/tmp/COMPUFEST/BACKEND-ESCALA' },
  noches: { type: 'string', default: '365' },
  porNoche: { type: 'string', default: '300' },
} });
const noches = Number(values.noches);
const porNoche = Number(values.porNoche);
if (!Number.isInteger(noches) || noches < 1 || noches > 365 ||
    !Number.isInteger(porNoche) || porNoche < 1 || porNoche > 3000) {
  throw new Error('Usa de 1 a 365 noches y de 1 a 3000 intervenciones por noche.');
}
const raiz = '/var/tmp/COMPUFEST/BACKEND-ESCALA';
const directorio = resolve(values.directorio);
if (directorio !== raiz && !directorio.startsWith(`${raiz}/`)) throw new Error(`Usa un directorio dentro de ${raiz}.`);
mkdirSync(directorio, { recursive: true });
if (realpathSync(directorio) !== directorio) throw new Error('Usa un directorio sin enlaces simbólicos.');
const archivo = join(directorio, 'sintetico.db');
// Reservar de forma exclusiva evita modificar por error un fixture de otra corrida.
closeSync(openSync(archivo, 'wx', 0o600));

const fecha = (n) => new Date(Date.UTC(2025, 0, 1 + n)).toISOString().slice(0, 10);
const uuid = (clase, n) => `00000000-0000-4000-8${clase}00-${n.toString(16).padStart(12, '0')}`;
const zonas = Array.from({ length: 30 }, (_, i) => ({
  codigo: `BENCH-Z${i + 1}`, nombre: `Zona sintética ${i + 1}`, tipo: 'estacion', ordenLineal: i + 1,
}));
const empresas = Array.from({ length: 5 }, (_, i) => `Empresa sintética ${i + 1}`);
const actividades = empresas.map((empresa, i) => ({ codigo: `BENCH-A${i}`, empresa, sistema: `Sistema sintético ${i}`, descripcion: 'Revisión sintética de vía' }));
const listas = actividades.map(({ codigo }) => Array.from({ length: 6 }, (_, i) => ({
  codigoActividad: codigo, orden: i + 1, item: `Verificación sintética ${i + 1}`, tipoRespuesta: 'si_no', critico: false,
})));
const supervisor = { id: 'supervisor', rol: 'supervisor' };
const operador = { id: 'operador', rol: 'operador' };
const mantenedores = empresas.map((_, i) => ({ id: `bench-mantenedor-${i}`, rol: 'mantenedor' }));
const inicioGeneracion = performance.now();
let secuencia = 0;
let completada = false;
const db = openDatabase(archivo);
try {
  migrar(db);
  db.pragma('foreign_keys = ON');
  const actor = db.prepare('INSERT INTO actores_v2 (id, rol, empresa_clave) VALUES (?, ?, ?)');
  mantenedores.forEach(({ id, rol }, i) => actor.run(id, rol, empresas[i].toLowerCase()));
  db.prepare('INSERT INTO catalogos_v2 (version, contenido) VALUES (1, ?)').run(JSON.stringify({
    marca: 'Datos inventados', zonas, actividades, checklist: listas.flat(),
  }));
  const identidad = db.prepare('INSERT INTO identidades_v2 (id, empresa_clave) VALUES (?, ?)');
  const alias = db.prepare("INSERT INTO alias_v2 (empresa_clave, tipo, valor, intervencion_id) VALUES (?, 'orden', ?, ?)");
  const guardarEvento = db.prepare(`INSERT INTO eventos_v2 (seq, id, intervencion_id, version, esquema, tipo, actor_id, rol,
    revision_permisos, dispositivo_id, capturado_en, sincronizado_en, huella_solicitud, datos_json, avisos_json)
    VALUES (?, ?, ?, ?, 2, ?, ?, ?, '1', ?, ?, ?, ?, ?, '[]')`);
  const guardarAuditoria = db.prepare(`INSERT INTO auditoria_v2 (fecha_utc, actor_id, rol, peticion_id, accion, objetivo, resultado, evento_seq)
    VALUES (?, ?, ?, ?, ?, ?, 'aceptado', ?)`);
  const guardarProyeccion = db.prepare(`INSERT INTO proyecciones_v2 (intervencion_id, version, ultimo_seq, catalogo_version,
    inicio_utc, fin_utc, zona, sistema_clave, estado, estado_json) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?)`);
  const cargarNoche = db.transaction((noche) => {
    for (let i = 0; i < porNoche; i++) {
      const numero = noche * porNoche + i + 1;
      const id = uuid('1', numero);
      const empresa = empresas[i % 5];
      const zona = zonas[(i + noche) % zonas.length];
      const { codigo, sistema } = actividades[i % 5];
      const mantenedor = mantenedores[i % 5];
      const numeroOrden = `BENCH-${String(numero).padStart(6, '0')}`;
      const sinHorario = i % 47 === 46;
      const inicio = { fecha: fecha(noche), ...(sinHorario ? {} : { hora: `${20 + (i % 4)}:00` }) };
      const fin = sinHorario ? undefined : { hora: `${20 + (i % 4)}:30` };
      const inicioUtc = sinHorario ? null : new Date(`${inicio.fecha}T${inicio.hora}:00-05:00`).toISOString();
      const finUtc = fin ? new Date(`${inicio.fecha}T${fin.hora}:00-05:00`).toISOString() : null;
      const entrada = {
        numeroOrden, empresa, sistema, codigoActividad: codigo, zona: zona.codigo, inicio, fin, tipo: 'mantenimiento',
        via: i % 2 ? '1' : '2', descripcion: `Inspección sintética de vía ${i % 30 + 1}`, confianza: 'alta',
        requiereCorteTraccion: false, requiereEnergia: false, fuente: { documento: 'Datos inventados · TMP-86' },
      };
      identidad.run(id, empresa.toLowerCase());
      alias.run(empresa.toLowerCase(), numeroOrden.toLowerCase(), id);
      let proyeccion;
      function emitir(tipo, actor, datos) {
        secuencia++;
        const fechaEvento = inicioUtc ?? `${inicio.fecha}T23:00:00.000Z`;
        const sincronizadoEnServidor = new Date(Date.parse(fechaEvento) + (proyeccion?.version ?? 0) * 60_000).toISOString();
        const evento = {
          id: uuid('2', secuencia), intervencionId: id, version: (proyeccion?.version ?? 0) + 1, seq: String(secuencia),
          esquema: 2, tipo, actor, revisionPermisos: '1', dispositivoId: uuid('3', i % 5),
          capturadoEnDispositivo: sincronizadoEnServidor, sincronizadoEnServidor, datos, avisos: [], importacionId: null,
        };
        guardarEvento.run(secuencia, evento.id, id, evento.version, tipo, actor.id, actor.rol, evento.dispositivoId,
          sincronizadoEnServidor, sincronizadoEnServidor, secuencia.toString(16).padStart(64, '0'), JSON.stringify(datos));
        guardarAuditoria.run(sincronizadoEnServidor, actor.id, actor.rol, uuid('4', secuencia), tipo, id, secuencia);
        proyeccion = reducirEventoV2(proyeccion, evento);
        return evento.id;
      }
      emitir('intervencion-planificada', supervisor, {
        plan: entrada, planResuelto: { entrada, zona, inicioUtc, finUtc, supuestos: [] }, checklist: listas[i % 5], versionCatalogo: 1,
      });
      if (!sinHorario && i % 31 === 30) emitir('intervencion-cancelada', supervisor, { motivo: 'Cancelación sintética' });
      else if (!sinHorario) {
        emitir('intervencion-iniciada', mantenedor, {});
        for (let orden = 1; orden <= 6; orden++) emitir('respuesta-checklist', mantenedor, { orden, valor: true });
        const hallazgoId = uuid('5', numero);
        const evidencias = [numero.toString(16).padStart(64, '0')];
        if (i % 4 === 1) {
          emitir('hallazgo-registrado', mantenedor, { hallazgoId, clase: 'no_conformidad', severidad: 'menor', descripcion: 'Hallazgo sintético' });
          const correccionEventoId = emitir('hallazgo-corregido', mantenedor, { hallazgoId, descripcion: 'Corrección sintética', evidencias });
          emitir('hallazgo-cerrado', operador, { hallazgoId, correccionEventoId, observacion: 'Cierre sintético' });
        }
        if (i % 5 !== 0) {
          emitir('entrega-registrada', mantenedor, { evidencias });
          emitir('recepcion-registrada', operador, {});
          emitir('verificacion-registrada', operador, {});
          emitir('aprobacion-registrada', supervisor, { evaluacion: { versionCatalogoReglas: '1', decisiones: [] } });
        }
      }
      guardarProyeccion.run(id, proyeccion.version, secuencia, inicioUtc, finUtc, zona.codigo,
        sistema.toLowerCase(), proyeccion.estado, JSON.stringify(proyeccion));
    }
  });
  for (let noche = 0; noche < noches; noche++) cargarNoche.immediate(noche);
  db.pragma('wal_checkpoint(TRUNCATE)');
  const manifest = {
    sintetico: true, formato: 1, noches, porNoche, intervenciones: noches * porNoche, eventos: secuencia,
    zonas: zonas.length, empresas: empresas.length, inicio: fecha(0), fin: fecha(noches),
    nocheConsulta: fecha(noches - 1), proyeccionConsulta: uuid('1', (noches - 1) * porNoche + 1),
    generacionMs: Math.round(performance.now() - inicioGeneracion),
  };
  writeFileSync(join(directorio, 'sintetico.json'), `${JSON.stringify(manifest, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  completada = true;
  console.log(JSON.stringify(manifest, null, 2));
} finally {
  db.close();
  if (!completada) rmSync(archivo);
}
