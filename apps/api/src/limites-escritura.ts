import { randomUUID } from 'node:crypto';
import type { Context } from 'hono';
import type { EntornoApi } from './entorno.js';

export function enteroDeEntorno(nombre: string, porDefecto: number): number {
  const valor = process.env[nombre];
  if (valor === undefined) return porDefecto;
  const numero = Number(valor);
  if (!/^\d+$/.test(valor) || !Number.isSafeInteger(numero) || numero < 1) {
    throw new Error(`${nombre} debe ser un entero positivo.`);
  }
  return numero;
}

const politicas = {
  eventos: { actor: 120, instalacion: 600, ventanaMs: 1_000 },
  importaciones: { actor: 30, instalacion: 100, ventanaMs: 60_000 },
  evidencias: { actor: 20, instalacion: 100, ventanaMs: 1_000 },
  riesgo: { actor: 15, instalacion: 50, ventanaMs: 60_000 },
  legado: { instalacion: 120, ventanaMs: 10_000 },
  ia: { actor: 10, instalacion: 40, ventanaMs: 60_000 },
};

const MAX_CLAVES_FALLOS = 10_000;

/**
 * Solo cuentan los fallos del par (IP, usuario). La cola scrypt limita el trabajo total
 * sin trasladar los fallos acumulados de un par a otros usuarios.
 */
function limiteFallosSesion() {
  const maxPar = enteroDeEntorno('API_TASA_SESION_ACTOR', 8);
  const ventanaMs = 60_000;
  const pares = new Map<string, { fallos: number; vence: number }>();
  return {
    bloqueo(par: string) {
      const ahora = performance.now();
      const propio = pares.get(par);
      if (propio && propio.vence > ahora && propio.fallos >= maxPar) {
        return Math.ceil((propio.vence - ahora) / 1_000);
      }
    },
    fallo(par: string) {
      const ahora = performance.now();
      let registro = pares.get(par);
      if (!registro || registro.vence <= ahora) {
        if (pares.size >= MAX_CLAVES_FALLOS) for (const [clave, viejo] of pares) if (viejo.vence <= ahora) pares.delete(clave);
        if (pares.size >= MAX_CLAVES_FALLOS) pares.delete(pares.keys().next().value!);
        registro = { fallos: 0, vence: ahora + ventanaMs };
        pares.set(par, registro);
      }
      registro.fallos++;
    },
    acierto(par: string) {
      pares.delete(par);
    },
  };
}

type Escritura = keyof typeof politicas;

function contador(tipo: Escritura) {
  const politica = politicas[tipo];
  const prefijo = `API_TASA_${tipo.toUpperCase()}`;
  const maxActor = 'actor' in politica ? enteroDeEntorno(`${prefijo}_ACTOR`, politica.actor) : Infinity;
  const maxInstalacion = enteroDeEntorno(`${prefijo}_INSTALACION`, politica.instalacion);
  const actores = new Map<string, number>();
  let vence = 0;
  let total = 0;
  return (actorId?: string) => {
    const ahora = performance.now();
    if (ahora >= vence) {
      vence = ahora + politica.ventanaMs;
      total = 0;
      actores.clear();
    }
    const usadas = actorId === undefined ? 0 : actores.get(actorId) ?? 0;
    const ambito = total >= maxInstalacion ? 'de esta instalación' : usadas >= maxActor ? 'de este actor' : null;
    if (ambito) return { ambito, segundos: Math.ceil((vence - ahora) / 1_000) };
    if (actorId !== undefined) actores.set(actorId, usadas + 1);
    total++;
    return null;
  };
}

export function crearLimitesEscritura() {
  return {
    eventos: contador('eventos'),
    importaciones: contador('importaciones'),
    evidencias: contador('evidencias'),
    riesgo: contador('riesgo'),
    legado: contador('legado'),
    ia: contador('ia'),
    sesion: limiteFallosSesion(),
    auditoriaImportacion: contador('importaciones'),
  };
}

export function limitarEscritura(
  c: Pick<Context<EntornoApi>, 'get' | 'header' | 'json'>,
  tipo: Escritura,
  actorId?: string,
  peticionId?: string,
) {
  const rechazo = c.get('limitesEscritura')[tipo](actorId);
  if (!rechazo) return;
  const { ambito, segundos } = rechazo;
  c.header('Retry-After', String(segundos));
  return c.json({
    error: { codigo: 'TASA_EXCEDIDA', mensaje: `Se alcanzó el límite de escrituras ${ambito}. Reintenta en ${segundos} s.` },
    peticionId: peticionId ?? randomUUID(),
  }, 429);
}
