import { bytesSobreFirmado, LIMITES_RELEVO, TIPOS_RELEVO, VERSION_SOBRE, type CabeceraSobre } from '../../../../../packages/dominio/src/relevo/sobre.js';
import type { AlcanceLocal, CapturaPendiente } from '../../datos/contrato-v2.js';
import { cuerpoDeRegistro } from '../../sincronizacion/transporte.js';

export interface SeleccionRelevo {
  incluidas: CapturaPendiente[];
  siguiente: CapturaPendiente[];
  esperanWifi: CapturaPendiente[];
}

/** Mantiene el orden local y aparta las cadenas bloqueadas por una captura que requiere Wi-Fi. */
export function elegirParaRelevo(
  alcance: AlcanceLocal, receptor: CabeceraSobre['receptor'], capturas: readonly CapturaPendiente[],
  confirmadas: ReadonlySet<string>, lotesPrevios: ReadonlySet<string> = new Set(),
): SeleccionRelevo {
  const incluidas: CapturaPendiente[] = [];
  const siguiente: CapturaPendiente[] = [];
  const esperanWifi: CapturaPendiente[] = [];
  const detenidos = new Set<string>();
  const elegibles = new Set([...confirmadas, ...lotesPrevios]);
  const cabecera = armarCabecera(alcance, receptor, []);
  for (const captura of [...capturas].sort((a, b) => a.ordenLocal - b.ordenLocal)) {
    const { id, intervencionId } = captura.propuesta;
    if (lotesPrevios.has(id)) continue;
    const conFoto = captura.fotos.length > 0 || ('evidencias' in captura.propuesta.datos
      && Array.isArray(captura.propuesta.datos.evidencias) && captura.propuesta.datos.evidencias.length > 0);
    const predecesorFuera = captura.predecesores.some((previo) => !elegibles.has(previo));
    if (conFoto || !TIPOS_RELEVO.has(captura.propuesta.tipo) || predecesorFuera || detenidos.has(intervencionId)) {
      detenidos.add(intervencionId);
      esperanWifi.push(captura);
      continue;
    }
    elegibles.add(id);
    const evento = paraRegistro(captura);
    const eventos = [...cabecera.eventos, evento];
    if (siguiente.length > 0 || incluidas.length >= LIMITES_RELEVO.eventos
      || bytesSobreFirmado({ ...cabecera, eventos }) > LIMITES_RELEVO.bytesSobre) {
      siguiente.push(captura);
    } else {
      cabecera.eventos = eventos;
      incluidas.push(captura);
    }
  }
  return { incluidas, siguiente, esperanWifi };
}

const paraRegistro = ({ propuesta }: CapturaPendiente) => JSON.parse(JSON.stringify(cuerpoDeRegistro(propuesta)));

export function armarCabecera(alcance: AlcanceLocal, receptor: CabeceraSobre['receptor'],
  incluidas: readonly CapturaPendiente[], creado = new Date()): CabeceraSobre {
  return {
    v: VERSION_SOBRE,
    servidorId: alcance.servidorId,
    revisionPermisos: alcance.revisionPermisos,
    dispositivoId: alcance.dispositivoId,
    actorId: alcance.actorId,
    receptor: { actorId: receptor.actorId, dispositivoId: receptor.dispositivoId },
    creado: creado.toISOString(),
    eventos: incluidas.map(paraRegistro),
  };
}
