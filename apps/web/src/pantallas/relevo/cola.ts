import { abrirBaseLocal } from '../../datos/base-local.js';
import type { AlcanceLocal, CapturaPendiente, EventoPropuestoV2 } from '../../datos/contrato-v2.js';
import { claveDeAlcance, leerAck } from '../../sincronizacion/transporte.js';

/** Lo que el teléfono recuerda de cada captura que mostró por QR, hasta que la cola la confirme por la vía normal. */
export interface MarcaRelevo {
  sobre: string;
  en: string;
  /** Orden local de captura: la lista sigue el orden en que se registró en campo. */
  orden: number;
  tipo: EventoPropuestoV2['tipo'];
  intervencionId: string;
}
export type EstadoRelevado = 'esperando-acuse' | 'confirmado' | 'fuera-de-cola';
export interface Relevada extends MarcaRelevo { id: string; estado: EstadoRelevado }

const prefijo = (alcance: AlcanceLocal) => `relevo:${claveDeAlcance(alcance)}:`;

/**
 * Lee la cola del alcance actual sin tocarla: la cola sigue siendo la dueña del envío y del acuse (TMP-128).
 * Devuelve las capturas pendientes, los predecesores ya confirmados y las capturas mostradas por QR.
 */
export async function leerColaDeRelevo(alcance: AlcanceLocal): Promise<{
  capturas: CapturaPendiente[]; confirmadas: Set<string>; relevadas: Relevada[];
}> {
  const db = await abrirBaseLocal();
  const clave = claveDeAlcance(alcance);
  const capturas = (await db.getAll('outbox')).filter((captura) => captura.alcance === clave)
    .sort((a, b) => a.ordenLocal - b.ordenLocal);
  const enCola = new Set(capturas.map(({ propuesta }) => propuesta.id));
  const confirmadas = new Set<string>();
  for (const id of new Set(capturas.flatMap(({ predecesores }) => predecesores))) {
    if (await leerAck(alcance, id)) confirmadas.add(id);
  }
  const inicio = prefijo(alcance);
  const lectura = db.transaction('meta');
  const claves = await lectura.store.getAllKeys(IDBKeyRange.bound(inicio, `${inicio}￿`));
  const valores = await Promise.all(claves.map((llave) => lectura.store.get(llave)));
  await lectura.done;
  const relevadas: Relevada[] = [];
  const antiguas: Array<{ llave: string; valor: string; limpia: MarcaRelevo }> = [];
  for (const [i, llave] of claves.entries()) {
    const valor = valores[i];
    if (typeof valor !== 'string') continue;
    const id = llave.slice(inicio.length);
    const estado: EstadoRelevado = enCola.has(id) ? 'esperando-acuse' : await leerAck(alcance, id) ? 'confirmado' : 'fuera-de-cola';
    const marca = JSON.parse(valor) as MarcaRelevo & { datos?: unknown };
    const { en, orden, tipo, intervencionId, sobre } = marca;
    const limpia = { en, orden, tipo, intervencionId, sobre };
    if ('datos' in marca) antiguas.push({ llave, valor, limpia });
    relevadas.push({ ...limpia, id, estado });
  }
  if (antiguas.length) {
    const escritura = db.transaction('meta', 'readwrite');
    for (const { llave, valor, limpia } of antiguas) {
      if (await escritura.store.get(llave) === valor) await escritura.store.put(JSON.stringify(limpia), llave);
    }
    await escritura.done;
  }
  relevadas.sort((a, b) => a.en.localeCompare(b.en) || a.orden - b.orden);
  return { capturas, confirmadas, relevadas };
}

/** Marca las capturas como «relevadas por QR · esperando acuse». No cambia la cola: al volver la red se envían igual. */
export async function marcarRelevadas(alcance: AlcanceLocal, capturas: readonly CapturaPendiente[], sobre: string) {
  const db = await abrirBaseLocal();
  const escritura = db.transaction('meta', 'readwrite');
  const en = new Date().toISOString();
  await Promise.all([
    ...capturas.map(({ ordenLocal: orden, propuesta: { id, tipo, intervencionId } }) => escritura.store.put(
      JSON.stringify({ sobre, en, orden, tipo, intervencionId } satisfies MarcaRelevo), `${prefijo(alcance)}${id}`,
    )),
    escritura.done,
  ]);
}
