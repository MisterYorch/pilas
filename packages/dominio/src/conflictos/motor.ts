import type { Conflicto, Intervencion, Regla, Zona } from '../contratos/index.js';
import { catalogoReglasV1, type CatalogoReglas, type ReglaCatalogo } from './catalogo.js';
import { horasPendientesDe, viaPendienteDe } from './pendientes.js';
import {
  esHora, horaDe, instanteCivil, MS_MINUTO, resolverIntervalo, rotuloCivil, sumarDias, ventanaPorDefecto,
  type IntervaloResuelto, type VentanaNocturna,
} from './tiempo.js';

export interface OpcionesEvaluacion {
  /** Ventana nocturna para resolver horas que no constan y la apertura de R04. */
  ventana?: VentanaNocturna;
  /** Tope por vecindario activo y por trabajo; recibe las posiciones con cobertura parcial. */
  limitePares?: { maximo: number; omitidos: Set<number> };
}

/** Decisión del motor con las posiciones de entrada implicadas y el tramo de tiempo que la origina. */
export interface DecisionEvaluada {
  conflicto: Conflicto;
  indices: number[];
  desde: number;
  hasta: number;
}

type ReglaAplicable = Regla | ReglaCatalogo;

function esDeCatalogo(regla: ReglaAplicable): regla is ReglaCatalogo {
  return 'severidad' in regla;
}

function rotuloIntervalo(inicio: number, fin: number): string {
  return `${rotuloCivil(inicio).replace('T', ' ')} – ${rotuloCivil(fin).replace('T', ' ')}`;
}

function explicarRelacionDeZona(a: Zona, b: Zona): string | undefined {
  if (a.codigo === b.codigo) return 'ocupan la misma zona';
  if (a.adyacentes !== undefined || b.adyacentes !== undefined) {
    return a.adyacentes?.includes(b.codigo) || b.adyacentes?.includes(a.codigo)
      ? 'son adyacentes según la declaración de zonas'
      : undefined;
  }
  return Math.abs(a.ordenLineal - b.ordenLineal) === 1 ? 'son adyacentes por ordenLineal' : undefined;
}

function completarExplicacion(plantilla: string, campos: Record<string, string>): string {
  return plantilla.replace(/\{(\w+)\}/g, (marcador, campo: string) => campos[campo] ?? marcador);
}

/** Referencia visible por IOT, orden, aviso o posición. */
export function identificador(intervencion: Intervencion, posicion: number): string {
  const { numeroIot, numeroOrden, numeroAviso } = intervencion;
  return numeroIot ?? numeroOrden ?? (numeroAviso ? `Aviso ${numeroAviso}` : `intervencion-${posicion + 1}`);
}

/**
 * Pares candidatos por zona: misma zona, adyacencia declarada en cualquiera de los dos sentidos
 * u `ordenLineal` consecutivo. Evita comparar todos contra todos (3 000 trabajos → millones de pares).
 */
function paresCandidatos(intervenciones: readonly Intervencion[], intervalos: readonly IntervaloResuelto[]): Array<[number, number]> {
  const porCodigo = new Map<string, number[]>();
  const codigosPorOrden = new Map<number, Set<string>>();
  const declaradoPor = new Map<string, Set<string>>();
  for (const [posicion, { zona }] of intervenciones.entries()) {
    const lista = porCodigo.get(zona.codigo) ?? [];
    lista.push(posicion);
    porCodigo.set(zona.codigo, lista);
    const enOrden = codigosPorOrden.get(zona.ordenLineal) ?? new Set<string>();
    enOrden.add(zona.codigo);
    codigosPorOrden.set(zona.ordenLineal, enOrden);
    for (const vecina of zona.adyacentes ?? []) {
      const declarantes = declaradoPor.get(vecina) ?? new Set<string>();
      declarantes.add(zona.codigo);
      declaradoPor.set(vecina, declarantes);
    }
  }

  const pares: Array<[number, number]> = [];
  for (const [i, { zona }] of intervenciones.entries()) {
    const codigos = new Set<string>([zona.codigo, ...(zona.adyacentes ?? []), ...(declaradoPor.get(zona.codigo) ?? [])]);
    for (const desplazamiento of [-1, 1]) for (const codigo of codigosPorOrden.get(zona.ordenLineal + desplazamiento) ?? []) codigos.add(codigo);
    const a = intervalos[i]!;
    const vecinos: number[] = [];
    for (const codigo of codigos) {
      for (const j of porCodigo.get(codigo) ?? []) {
        if (j <= i) continue;
        const b = intervalos[j]!;
        if (Math.max(a.inicio, b.inicio) < Math.min(a.fin, b.fin)) vecinos.push(j);
      }
    }
    vecinos.sort((x, y) => x - y);
    for (const j of vecinos) pares.push([i, j]);
  }
  return pares;
}

function seleccionarReglas(reglas: readonly Regla[], catalogo: CatalogoReglas) {
  if (reglas.length) {
    return {
      proximidad: reglas.find((regla) => regla.tipo === 'proximidad') as ReglaAplicable | undefined,
      traccion: reglas.find((regla) => regla.tipo === 'traccion-energia') as ReglaAplicable | undefined,
      apertura: undefined,
    };
  }
  return {
    proximidad: catalogo.reglas.find((regla) => regla.tipo === 'solape_zona_tiempo') as ReglaAplicable | undefined,
    traccion: catalogo.reglas.find((regla) => regla.tipo === 'interferencia_traccion_energia') as ReglaAplicable | undefined,
    apertura: catalogo.reglas.find((regla) => regla.tipo === 'invade_apertura'),
  };
}

function datosPendientesDeProximidad(orden: string, intervalo: IntervaloResuelto, faltaVia: boolean): string[] {
  return [
    ...horasPendientesDe(orden, intervalo),
    ...(faltaVia ? [viaPendienteDe(orden)] : []),
  ];
}

const listaDeDatos = new Intl.ListFormat('es', { type: 'conjunction' });

interface GrupoActivo {
  posiciones: Set<number>;
  ultimoExceso: number;
}

function* paresAcotados(
  intervenciones: readonly Intervencion[], intervalos: readonly IntervaloResuelto[],
  { maximo, omitidos }: NonNullable<OpcionesEvaluacion['limitePares']>,
): Iterable<[number, number]> {
  const posiciones = intervalos.flatMap(({ inicio, fin }, i) => inicio < fin ? [i] : []);
  const porInicio = posiciones.sort((a, b) => intervalos[a]!.inicio - intervalos[b]!.inicio);
  const porFin = [...porInicio].sort((a, b) => intervalos[a]!.fin - intervalos[b]!.fin);
  const grupos = new Map<string, GrupoActivo>();
  const gruposPorTrabajo: GrupoActivo[][] = [];
  const llegadas = new Uint32Array(intervalos.length);
  const paresPorTrabajo = new Uint32Array(intervalos.length);
  let expirado = 0;

  function retirar(i: number) {
    for (const grupo of gruposPorTrabajo[i]!) {
      if (grupo.ultimoExceso > llegadas[i]!) omitidos.add(i);
      grupo.posiciones.delete(i);
    }
  }

  for (const [turno, i] of porInicio.entries()) {
    const { inicio } = intervalos[i]!;
    while (expirado < porFin.length && intervalos[porFin[expirado]!]!.fin <= inicio) {
      retirar(porFin[expirado++]!);
    }

    // Los grupos reproducen R01: código, declaración en ambos sentidos y orden solo si ambos carecen de lista.
    const { codigo, adyacentes, ordenLineal } = intervenciones[i]!.zona;
    const zonaPropia = `zona:${codigo}`;
    const vecindario = new Set([zonaPropia, `declara:${codigo}`]);
    const pertenencias = new Set([zonaPropia]);
    if (adyacentes === undefined) {
      vecindario.add(`orden:${ordenLineal - 1}`);
      vecindario.add(`orden:${ordenLineal + 1}`);
      pertenencias.add(`orden:${ordenLineal}`);
    } else {
      for (const vecina of adyacentes) {
        vecindario.add(`zona:${vecina}`);
        pertenencias.add(`declara:${vecina}`);
      }
    }

    const gruposVecinos: GrupoActivo[] = [];
    for (const clave of vecindario) {
      const grupo = grupos.get(clave);
      if (grupo?.posiciones.size) gruposVecinos.push(grupo);
    }
    const vecinos = new Set<number>();
    contar: for (const grupo of gruposVecinos) {
      for (const j of grupo.posiciones) {
        vecinos.add(j);
        if (vecinos.size >= maximo) break contar;
      }
    }

    if (vecinos.size >= maximo) {
      omitidos.add(i);
      // En la salida se avisa a los miembros que ya estaban activos en este turno del barrido.
      for (const grupo of gruposVecinos) grupo.ultimoExceso = turno;
    } else {
      for (const j of vecinos) {
        if (paresPorTrabajo[i]! >= maximo || paresPorTrabajo[j]! >= maximo) {
          omitidos.add(i);
          omitidos.add(j);
          continue;
        }
        paresPorTrabajo[i]!++;
        paresPorTrabajo[j]!++;
        yield i < j ? [i, j] : [j, i];
      }
    }

    llegadas[i] = turno;
    gruposPorTrabajo[i] = [];
    for (const clave of pertenencias) {
      let grupo = grupos.get(clave);
      if (!grupo) {
        grupo = { posiciones: new Set(), ultimoExceso: -1 };
        grupos.set(clave, grupo);
      }
      grupo.posiciones.add(i);
      gruposPorTrabajo[i]!.push(grupo);
    }
  }
  for (; expirado < porFin.length; expirado++) retirar(porFin[expirado]!);
}

/**
 * Motor de reglas de planificación (R01 solape, R02 tracción frente a energía, R04 invasión de
 * apertura). Devuelve las decisiones con las posiciones de entrada para que la vista de la noche
 * enlace cada conflicto con sus trabajos aunque dos órdenes compartan número.
 */
export function evaluarDecisiones(
  intervenciones: readonly Intervencion[],
  reglas: readonly Regla[] = [],
  catalogo: CatalogoReglas = catalogoReglasV1,
  opciones: OpcionesEvaluacion = {},
): DecisionEvaluada[] {
  const ventana = opciones.ventana ?? ventanaPorDefecto;
  const intervalos = intervenciones.map((intervencion) => resolverIntervalo(intervencion, ventana));
  const { proximidad: reglaProximidad, traccion: reglaTraccion, apertura: reglaApertura } = seleccionarReglas(reglas, catalogo);
  const salida: DecisionEvaluada[] = [];

  const pares = opciones.limitePares
    ? paresAcotados(intervenciones, intervalos, opciones.limitePares)
    : paresCandidatos(intervenciones, intervalos);
  for (const [i, j] of pares) {
    const a = intervenciones[i]!;
    const b = intervenciones[j]!;
    const desde = Math.max(intervalos[i]!.inicio, intervalos[j]!.inicio);
    const hasta = Math.min(intervalos[i]!.fin, intervalos[j]!.fin);
    const horasConstan = intervalos[i]!.inicioConsta && intervalos[i]!.finConsta && intervalos[j]!.inicioConsta && intervalos[j]!.finConsta;
    const intervalo = `${rotuloIntervalo(desde, hasta)}${horasConstan ? '' : ' (horas supuestas con la ventana nocturna)'}`;
    const ordenA = identificador(a, i);
    const ordenB = identificador(b, j);
    const intervencionesImplicadas = [ordenA, ordenB];
    const emitir = (conflicto: Conflicto) => salida.push({ conflicto, indices: [i, j], desde, hasta });
    const relacionDeZona = explicarRelacionDeZona(a.zona, b.zona);
    const mismaZona = a.zona.codigo === b.zona.codigo;
    const faltaVia = a.via === undefined || b.via === undefined;
    const viasDisjuntas = !faltaVia && a.via !== b.via && a.via !== 'ambas' && b.via !== 'ambas';

    if (reglaProximidad && relacionDeZona) {
      const comparaVia = esDeCatalogo(reglaProximidad) && reglaProximidad.parametros.comparar_via === true;
      if (!comparaVia || !viasDisjuntas) {
        const indeterminado = !horasConstan || (comparaVia && faltaVia);
        const lugar = mismaZona ? `la misma zona (${a.zona.nombre})` : `zonas contiguas (${a.zona.nombre} y ${b.zona.nombre})`;
        let explicacion = mismaZona
          ? `Los trabajos coinciden en ${a.zona.nombre} durante el mismo horario.`
          : `${a.zona.nombre} y ${b.zona.nombre} ${relacionDeZona}; los trabajos coinciden en horario.`;
        if (indeterminado) {
          const pendientes = [
            ...datosPendientesDeProximidad(ordenA, intervalos[i]!, comparaVia && a.via === undefined),
            ...datosPendientesDeProximidad(ordenB, intervalos[j]!, comparaVia && b.via === undefined),
          ];
          explicacion = `Cruce potencial entre ${ordenA} y ${ordenB} en ${lugar}. Confirma ${listaDeDatos.format(pendientes)}.`;
        }
        if (esDeCatalogo(reglaProximidad)) {
          emitir({
            tipo: 'proximidad',
            intervenciones: intervencionesImplicadas,
            reglaId: reglaProximidad.id,
            explicacion,
            explicacionCatalogo: indeterminado ? explicacion
              : completarExplicacion(reglaProximidad.explicacion, { orden_a: ordenA, orden_b: ordenB, intervalo }),
            severidad: mismaZona && !indeterminado ? reglaProximidad.severidad : 'alerta',
            decision: indeterminado ? 'indeterminado' : 'conflicto',
            versionCatalogo: catalogo.version,
            parametros: { ...reglaProximidad.parametros },
          });
        } else {
          emitir({
            tipo: 'proximidad', intervenciones: intervencionesImplicadas, reglaId: reglaProximidad.id, explicacion,
            ...(indeterminado ? { decision: 'indeterminado' } : {}),
          });
        }
      }
    }

    if (!reglaTraccion) continue;
    const aRequiereCorte = a.requiereCorteTraccion === true && b.requiereEnergia === true;
    const bRequiereCorte = b.requiereCorteTraccion === true && a.requiereEnergia === true;

    if (esDeCatalogo(reglaTraccion)) {
      const zonaAplica = reglaTraccion.parametros.misma_zona_o_adyacente === true ? relacionDeZona : mismaZona;
      if (!zonaAplica || viasDisjuntas) continue;
      const zona = mismaZona ? a.zona.nombre : `${a.zona.nombre} y ${b.zona.nombre}`;
      if (aRequiereCorte || bRequiereCorte) {
        const explicacion = `En ${zona}, un trabajo requiere corte de tracción y el otro requiere energía durante el mismo horario.`;
        emitir({
          tipo: 'traccion-energia',
          intervenciones: intervencionesImplicadas,
          reglaId: reglaTraccion.id,
          explicacion: faltaVia ? `${explicacion} Falta la vía de al menos un trabajo.` : explicacion,
          explicacionCatalogo: completarExplicacion(reglaTraccion.explicacion, {
            orden_a: aRequiereCorte ? ordenA : ordenB,
            orden_b: aRequiereCorte ? ordenB : ordenA,
            intervalo,
          }),
          severidad: reglaTraccion.severidad,
          decision: faltaVia ? 'indeterminado' : 'conflicto',
          versionCatalogo: catalogo.version,
          parametros: { ...reglaTraccion.parametros },
        });
        continue;
      }
      // Vacío en la plantilla significa desconocido, nunca «no»: con energía pedida enfrente, queda por verificar.
      const corteDesconocido = (a.requiereCorteTraccion === null && b.requiereEnergia === true)
        || (b.requiereCorteTraccion === null && a.requiereEnergia === true);
      const energiaDesconocida = (a.requiereCorteTraccion === true && b.requiereEnergia === null)
        || (b.requiereCorteTraccion === true && a.requiereEnergia === null);
      if (!corteDesconocido && !energiaDesconocida) continue;
      const desconocida = corteDesconocido
        ? (a.requiereCorteTraccion === null ? ordenA : ordenB)
        : (a.requiereEnergia === null ? ordenA : ordenB);
      const explicacion = corteDesconocido
        ? `En ${zona}, un trabajo requiere energía y no consta si ${desconocida} requiere corte de tracción.`
        : `En ${zona}, un trabajo requiere corte de tracción y no consta si ${desconocida} requiere energía.`;
      emitir({
        tipo: 'traccion-energia',
        intervenciones: intervencionesImplicadas,
        reglaId: reglaTraccion.id,
        explicacion,
        // La plantilla afirma corte y energía a la vez; con un dato desconocido, solo se dice lo que consta.
        explicacionCatalogo: `${explicacion} Si se confirma, verificar protección y aislamiento durante ${intervalo}.`,
        severidad: reglaTraccion.severidad,
        decision: 'indeterminado',
        versionCatalogo: catalogo.version,
        parametros: { ...reglaTraccion.parametros },
      });
    } else if (mismaZona && a.zona.tipo === 'interestacion' && b.zona.tipo === 'interestacion' && (aRequiereCorte || bRequiereCorte)) {
      emitir({
        tipo: 'traccion-energia',
        intervenciones: intervencionesImplicadas,
        reglaId: reglaTraccion.id,
        explicacion: `En ${a.zona.nombre}, un trabajo requiere corte de tracción y el otro requiere energía durante el mismo horario.`,
      });
    }
  }

  if (reglaApertura) {
    const margen = Number(reglaApertura.parametros.margen_restitucion_min ?? 0);
    const margenMin = Number.isFinite(margen) && margen > 0 ? margen : 0;
    const porZona = reglaApertura.parametros.horario_servicio_por_zona;
    for (const [i, intervencion] of intervenciones.entries()) {
      const intervalo = intervalos[i]!;
      const configurada = porZona && typeof porZona === 'object' ? (porZona as Record<string, unknown>)[intervencion.zona.codigo] : undefined;
      const apertura = esHora(configurada) ? configurada : ventana.apertura;
      const limite = instanteCivil(sumarDias(intervalo.noche, 1), apertura) - margenMin * MS_MINUTO;
      const orden = identificador(intervencion, i);
      const comun = {
        tipo: 'invade-apertura',
        intervenciones: [orden],
        reglaId: reglaApertura.id,
        severidad: reglaApertura.severidad,
        versionCatalogo: catalogo.version,
        parametros: { ...reglaApertura.parametros, apertura_aplicada: apertura },
      };
      if (!intervalo.finConsta) {
        // Sin hora de fin no hay «termina a … después del límite» que afirmar: la plantilla del catálogo no aplica.
        const faltan = intervalo.inicioConsta ? `La hora de fin de ${orden} no consta` : `No constan la hora de inicio ni la de fin de ${orden}`;
        salida.push({
          conflicto: {
            ...comun,
            explicacion: `${faltan}; no se puede comprobar que termine antes de la apertura de las ${apertura}.`,
            explicacionCatalogo: `${faltan}; no se puede comprobar que termine antes del límite de restitución ${horaDe(limite)} para apertura.`,
            decision: 'indeterminado',
          },
          indices: [i],
          desde: intervalo.inicio,
          hasta: intervalo.fin,
        });
      } else if (intervalo.fin > limite) {
        salida.push({
          conflicto: {
            ...comun,
            explicacion: `${orden} termina a las ${horaDe(intervalo.fin)}, después del límite de restitución de las ${horaDe(limite)}.`,
            explicacionCatalogo: completarExplicacion(reglaApertura.explicacion, { orden, fin_previsto: horaDe(intervalo.fin), limite: horaDe(limite) }),
            decision: 'conflicto',
          },
          indices: [i],
          desde: Math.max(limite, intervalo.inicio),
          hasta: intervalo.fin,
        });
      }
    }
  }
  return salida;
}

function instanteDePar(momento: { fecha?: string; hora?: string } | undefined, fechaInicio: string, fin: boolean): number {
  const fecha = momento?.fecha ?? fechaInicio;
  const hora = momento?.hora ?? (fin ? '23:59' : '00:00');
  return Date.parse(`${fecha}T${hora}:00Z`);
}

function intervaloDePar(a: Intervencion, b: Intervencion): string | undefined {
  const inicio = Math.max(instanteDePar(a.inicio, a.inicio.fecha, false), instanteDePar(b.inicio, b.inicio.fecha, false));
  const fin = Math.min(instanteDePar(a.fin, a.inicio.fecha, true), instanteDePar(b.fin, b.inicio.fecha, true));
  if (inicio >= fin) return undefined;
  // La decisión no cambia; el texto no presenta como dato el día completo que se supone cuando falta una hora.
  const supuesto = !a.inicio.hora || !b.inicio.hora || !a.fin?.hora || !b.fin?.hora;
  return `${rotuloIntervalo(inicio, fin)}${supuesto ? ' (hora no consta: se supone el día completo)' : ''}`;
}

/**
 * Contrato de pares que consumen la guarda de aprobación y Entrega: R01 y R02 sobre cada par que se
 * cruza, con la semántica anterior a TMP-34 (sin R04 ni R02 por dato desconocido, horas ausentes como
 * día completo). Congelado hasta que la titular acuerde el cambio; la vista de la noche usa `evaluarDecisiones`.
 */
export function evaluarConflictos(
  intervenciones: readonly Intervencion[],
  reglas: readonly Regla[] = [],
  catalogo: CatalogoReglas = catalogoReglasV1,
): Conflicto[] {
  const salida: Conflicto[] = [];
  const { proximidad: reglaProximidad, traccion: reglaTraccion } = seleccionarReglas(reglas, catalogo);

  for (const [i, a] of intervenciones.entries()) {
    for (let j = i + 1; j < intervenciones.length; j++) {
      const b = intervenciones[j]!;
      const intervalo = intervaloDePar(a, b);
      if (!intervalo) continue;

      const ordenA = identificador(a, i);
      const ordenB = identificador(b, j);
      const intervencionesImplicadas = [ordenA, ordenB];
      const relacionDeZona = explicarRelacionDeZona(a.zona, b.zona);
      const mismaZona = a.zona.codigo === b.zona.codigo;
      const faltaVia = a.via === undefined || b.via === undefined;
      const viasDisjuntas = !faltaVia && a.via !== b.via && a.via !== 'ambas' && b.via !== 'ambas';

      if (reglaProximidad && relacionDeZona) {
        const explicacion = mismaZona
          ? `Los trabajos coinciden en ${a.zona.nombre} durante el mismo horario.`
          : `${a.zona.nombre} y ${b.zona.nombre} ${relacionDeZona}; los trabajos coinciden en horario.`;
        if (esDeCatalogo(reglaProximidad)) {
          const comparaVia = reglaProximidad.parametros.comparar_via === true;
          if (!comparaVia || !viasDisjuntas) {
            const indeterminado = comparaVia && faltaVia;
            salida.push({
              tipo: 'proximidad',
              intervenciones: intervencionesImplicadas,
              reglaId: reglaProximidad.id,
              explicacion: `${explicacion}${indeterminado ? ' Falta la vía de al menos un trabajo.' : ''}`,
              explicacionCatalogo: completarExplicacion(reglaProximidad.explicacion, { orden_a: ordenA, orden_b: ordenB, intervalo }),
              severidad: mismaZona && !indeterminado ? reglaProximidad.severidad : 'alerta',
              decision: indeterminado ? 'indeterminado' : 'conflicto',
              versionCatalogo: catalogo.version,
              parametros: { ...reglaProximidad.parametros },
            });
          }
        } else {
          salida.push({ tipo: 'proximidad', intervenciones: intervencionesImplicadas, reglaId: reglaProximidad.id, explicacion });
        }
      }

      const mismoTramo = mismaZona && a.zona.tipo === 'interestacion' && b.zona.tipo === 'interestacion';
      const aRequiereCorte = a.requiereCorteTraccion === true && b.requiereEnergia === true;
      const bRequiereCorte = b.requiereCorteTraccion === true && a.requiereEnergia === true;
      if (!reglaTraccion || (!aRequiereCorte && !bRequiereCorte)) continue;

      if (esDeCatalogo(reglaTraccion)) {
        const zonaAplica = reglaTraccion.parametros.misma_zona_o_adyacente === true ? relacionDeZona : mismaZona;
        if (!zonaAplica || viasDisjuntas) continue;
        const zona = mismaZona ? a.zona.nombre : `${a.zona.nombre} y ${b.zona.nombre}`;
        const explicacion = `En ${zona}, un trabajo requiere corte de tracción y el otro requiere energía durante el mismo horario.`;
        salida.push({
          tipo: 'traccion-energia',
          intervenciones: intervencionesImplicadas,
          reglaId: reglaTraccion.id,
          explicacion: faltaVia ? `${explicacion} Falta la vía de al menos un trabajo.` : explicacion,
          explicacionCatalogo: completarExplicacion(reglaTraccion.explicacion, {
            orden_a: aRequiereCorte ? ordenA : ordenB,
            orden_b: aRequiereCorte ? ordenB : ordenA,
            intervalo,
          }),
          severidad: reglaTraccion.severidad,
          decision: faltaVia ? 'indeterminado' : 'conflicto',
          versionCatalogo: catalogo.version,
          parametros: { ...reglaTraccion.parametros },
        });
      } else if (mismoTramo) {
        salida.push({
          tipo: 'traccion-energia',
          intervenciones: intervencionesImplicadas,
          reglaId: reglaTraccion.id,
          explicacion: `En ${a.zona.nombre}, un trabajo requiere corte de tracción y el otro requiere energía durante el mismo horario.`,
        });
      }
    }
  }
  return salida;
}
