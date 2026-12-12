import { Drawer, DrawerBackdrop, DrawerClose, DrawerContent, DrawerDescription, DrawerTitle } from '@ui-sdk/react/drawer';
import { useEffect, useState } from 'react';
import { leerEstadoCola, type AlcanceLocal, type EstadoCola } from '../../datos/outbox.js';
import { describirEstado, estadoVisual } from '../../sincronizacion/estado-visual.js';
import type { Asiento, ItemChecklist } from './campo';
import { veredictoDe } from './dominio';
import { creditoIconos, Icono } from './iconos';
import { Tecla } from './tecla';
import { formatoHora, formatoMedida, TEXTO_VEREDICTO, textoHallazgo } from './texto';
import type { ResultadoEnvio } from './transporte';

export interface EstadoEnvio extends ResultadoEnvio {
  fase: 'quieto' | 'enviando';
}

const capturas = (n: number) => `${n} ${n === 1 ? 'captura' : 'capturas'}`;
const guardadas = (n: number) => (n === 1 ? '1 captura guardada' : `${n} capturas guardadas`);
const siguen = (n: number) => (n === 1 ? '1 captura sigue' : `${n} capturas siguen`);

// El nombre accesible empieza por el texto visible (WCAG 2.5.3) y añade la explicación.
function textoIndicador(enLinea: boolean, envio: EstadoEnvio, cola?: EstadoCola, error?: string): {
  corto: string; completo?: string; detalle: string; tono: 'sin-red' | 'enviando' | 'pendiente' | 'al-dia';
} {
  const pendientes = cola?.pendientes ?? envio.pendientes;
  if (!enLinea) {
    return pendientes > 0
      ? { corto: `Sin red · ${pendientes} en cola`, detalle: `${guardadas(pendientes)} en este teléfono.`, tono: 'sin-red' }
      : { corto: 'Sin red', detalle: 'Nada en cola.', tono: 'sin-red' };
  }
  // Durante la reconexión, la falta de contacto anterior todavía no describe la red actual.
  const colaVigente = envio.fallo === 'sin_red' && cola?.estadoServidor === 'sin-contacto'
    ? { ...cola, estadoServidor: 'pendiente' as const } : cola;
  const entrada = { enLinea, cola: colaVigente, error, sincronizando: envio.fase === 'enviando' && pendientes > 0 };
  const estado = estadoVisual(entrada);
  if (estado === 'error' || estado === 'con-avisos' || estado === 'consultando') {
    const { corto, completo, detalle } = describirEstado(estado, entrada);
    return { corto, completo: completo?.startsWith(corto) ? completo : undefined, detalle: detalle ?? '', tono: 'pendiente' };
  }
  if (estado === 'sincronizando') {
    return { corto: `Enviando ${pendientes}`, detalle: `Con red, enviando ${capturas(pendientes)}.`, tono: 'enviando' };
  }
  if (pendientes > 0) {
    return { corto: `Con red · ${pendientes} en cola`, detalle: `${siguen(pendientes)} en este teléfono.`, tono: 'pendiente' };
  }
  return { corto: 'Con red · al día', detalle: 'Nada pendiente de envío.', tono: 'al-dia' };
}

export function IndicadorRed({ alcance, enLinea, envio, onAbrir }: {
  alcance: AlcanceLocal; enLinea: boolean; envio: EstadoEnvio; onAbrir(): void;
}) {
  const [lectura, setLectura] = useState<{ alcance: AlcanceLocal; cola?: EstadoCola; error?: string }>();
  const { fase, pendientes } = envio;

  useEffect(() => {
    let activa = true;
    async function revisar() {
      try {
        const cola = await leerEstadoCola(alcance);
        if (activa) setLectura({ alcance, cola });
      } catch {
        if (activa) setLectura({ alcance, error: 'No se pudo leer la cola' });
      }
    }
    void revisar();
    const intervalo = window.setInterval(() => {
      if (!document.hidden) void revisar();
    }, 3_000);
    return () => {
      activa = false;
      window.clearInterval(intervalo);
    };
  }, [alcance, enLinea, fase, pendientes]);

  const vigente = lectura?.alcance === alcance ? lectura : undefined;
  const texto = textoIndicador(enLinea, envio, vigente?.cola, vigente?.error);
  const nombre = [`${texto.completo ?? texto.corto}.`, texto.detalle, 'Abrir la cola.'].filter(Boolean).join(' ');
  return (
    <>
      <button type="button" className="tecla indicador-red" data-tono={texto.tono} aria-label={nombre} onClick={onAbrir}>
        <span className="tecla-icono"><Icono nombre={enLinea ? (texto.tono === 'al-dia' ? 'recibido' : 'cola') : 'sinRed'} /></span>
        <span className="tecla-rotulo"><span className="tecla-accion">{texto.corto}</span></span>
      </button>
      <span className="solo-lector" role="status">{enLinea ? 'Con red.' : 'Sin red. Lo que guardes queda en este teléfono.'}</span>
    </>
  );
}

function describir(asiento: Asiento, checklist: readonly ItemChecklist[]): string {
  const orden = Number(asiento.tipo === 'respuesta-checklist' ? asiento.datos.orden : asiento.datos.ordenChecklist);
  const posicion = checklist.findIndex((item) => item.orden === orden) + 1;
  const punto = posicion > 0 ? `Punto ${posicion}` : 'Intervención';
  if (asiento.tipo === 'respuesta-checklist') {
    const veredicto = veredictoDe(checklist[posicion - 1], asiento.datos.valor);
    const medida = typeof asiento.datos.valor === 'number' ? `Medida ${formatoMedida(asiento.datos.valor)}` : null;
    return [punto, medida, veredicto ? TEXTO_VEREDICTO[veredicto] : null].filter(Boolean).join(' · ');
  }
  const clase = asiento.datos.clase === 'observacion' ? String(asiento.datos.descripcion ?? 'Observación') : textoHallazgo(asiento.datos.severidad);
  return `${punto} · ${clase}${asiento.fotos.length ? ' · con foto' : ''}`;
}

interface PropsCola {
  abierta: boolean;
  onCambio(abierta: boolean): void;
  asientos: readonly Asiento[];
  checklist: readonly ItemChecklist[];
  enLinea: boolean;
  envio: EstadoEnvio;
  onReintentar(): void;
}

export function Cola({ abierta, onCambio, asientos, checklist, enLinea, envio, onReintentar }: PropsCola) {
  const enCola = asientos.filter(({ acuse }) => acuse === null).length;
  const explicacion = !enLinea
    ? 'Lo guardado se queda en este teléfono y se envía solo cuando vuelva la red.'
    : envio.fallo === 'servidor'
      ? 'Hay red, pero el servidor no recibió el envío. Tus datos siguen en este teléfono.'
      : envio.fallo === 'rechazado'
        ? 'El servidor no aceptó una captura. Sigue en este teléfono para revisarla.'
        : 'Con red, lo guardado se envía al servidor en orden.';
  return (
    <Drawer open={abierta} onOpenChange={onCambio}>
      <DrawerBackdrop className="cola-fondo" />
      <DrawerContent className="cola-hoja">
        <div className="cola-cabecera">
          <DrawerTitle>Cola de este teléfono</DrawerTitle>
          <DrawerDescription>{explicacion}</DrawerDescription>
        </div>
        <div className="cola-lista">
          {asientos.length === 0 ? (
            <p>Todavía no guardaste nada en esta intervención.</p>
          ) : (
            <ol>
              {[...asientos].reverse().map((asiento) => (
                <li key={asiento.id} data-recibido={asiento.acuse ? '' : undefined}>
                  <span className="dato">{formatoHora(asiento.capturadoEnDispositivo)}</span>
                  <span>{describir(asiento, checklist)}</span>
                  <span className="cola-estado">
                    <Icono nombre={asiento.acuse ? 'recibido' : 'telefono'} />
                    {asiento.acuse
                      ? `Recibido en el servidor ${formatoHora(asiento.acuse.sincronizadoEnServidor)}`
                      : 'En cola en este teléfono'}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
        <div className="acciones">
          {enLinea && enCola > 0 && (
            <Tecla
              principal
              accion="Reintentar envío"
              consecuencia="Mismo identificador: no se duplica"
              icono="recibido"
              aria-disabled={envio.fase === 'enviando'}
              onClick={() => { if (envio.fase !== 'enviando') onReintentar(); }}
            />
          )}
          <DrawerClose className="tecla"><span className="tecla-rotulo"><span className="tecla-accion">Cerrar</span></span></DrawerClose>
        </div>
        <p className="credito">{creditoIconos}</p>
      </DrawerContent>
    </Drawer>
  );
}
