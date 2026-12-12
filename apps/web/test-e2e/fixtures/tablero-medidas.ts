import { expect, type Page } from '@playwright/test';

/*
 * Tablero sintético de las medidas del inicio «Trabajos» (CRITICA-FIX-A, TMP-105): 36 trabajos inventados servidos con
 * page.route, compartidos por tablero-medidas.spec.ts y tablero-barra-clasica.spec.ts.
 */

type Estado = 'planificada' | 'en_curso' | 'entregada' | 'recibida' | 'verificada' | 'aprobada';
const ESTADOS: Estado[] = ['planificada', 'en_curso', 'entregada', 'recibida', 'verificada', 'aprobada'];
const EMPRESAS = ['Empresa Vía', 'Empresa Señales', 'Empresa Energía', 'Empresa Catenaria', 'Empresa Estaciones'];
const TAREAS = ['Inspección de catenaria', 'Ajuste de fijaciones', 'Prueba de la bomba de drenaje', 'Limpieza de drenaje',
  'Revisión de alimentación auxiliar', 'Cambio de balizas', 'Medición de aislamiento', 'Engrase de desvío'];
const PRIORIDADES = ['critica', 'alta', 'media', 'baja', null] as const;
export const NOCHE = '2026-12-10';
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export function generar(total: number, plan: string) {
  return Array.from({ length: total }, (_, i) => {
    const n = i + 1;
    const estado = ESTADOS[i % ESTADOS.length]!;
    const inicio = new Date(Date.UTC(2026, 11, 11, 3, 0) + ((i * 17) % 360) * 60_000);
    const fin = new Date(inicio.getTime() + (45 + (i % 4) * 30) * 60_000);
    const horaConsta = i % 12 !== 6;
    const conflicto = i === 0 || i === 1 || i % 11 === 3;
    return {
      id: uuid(n), version: 3, referencia: `IOT-S-${String(n).padStart(4, '0')}`,
      titulo: `${TAREAS[i % TAREAS.length]} sintética ${n}`, descripcion: null, estado,
      prioridad: PRIORIDADES[i % PRIORIDADES.length]!, puntajeRiesgo: null, empresa: EMPRESAS[i % EMPRESAS.length]!,
      cuadrilla: i % 2 ? `Cuadrilla ${(i % 3) + 1}` : null, sistema: 'Vía', zona: `Estación ${String.fromCharCode(65 + (i % 12))}`,
      zonaOrden: i % 12, via: '1', fecha: NOCHE,
      inicio: horaConsta ? inicio.toISOString() : null, fin: horaConsta ? fin.toISOString() : null, horaConsta,
      estimadoMin: horaConsta ? 45 : null, venceA: '2026-12-11T10:30:00.000Z',
      etiquetas: ['vía', ...(conflicto ? ['conflicto'] : []), ...(horaConsta ? [] : ['dato-pendiente'])],
      conflictos: conflicto ? [{
        codigo: `C-${(i % 4) + 1}`, severidad: i < 2 ? 'bloquea' : 'alerta',
        regla: 'Corte de tracción y energía en la misma zona.', con: uuid(i === 0 ? 2 : 1),
      }] : [],
      checklistPendiente: estado === 'en_curso' ? 3 : null, hallazgosAbiertos: 0, criticosAbiertos: 0, comentarios: 0,
      actualizadoEn: new Date(Date.UTC(2026, 11, 11, 2, 0) + i * 60_000).toISOString(),
      fuente: { plan, pagina: (i % 5) + 1 }, necesitaMiAccion: estado === 'recibida' || estado === 'verificada',
    };
  });
}

export async function montarApi(page: Page, plan = 'Plan semanal sintético · Datos inventados') {
  const trabajos = generar(36, plan);
  await page.route('**/api/v2/tablero**', (route) => route.fulfill({
    json: { desde: NOCHE, hasta: '2026-12-11', rol: 'supervisor', generadoEn: '2026-12-11T03:00:00.000Z', trabajos },
  }));
}

export async function tunel(page: Page) {
  await page.getByRole('button', { name: /modo t[uú]nel/i }).first().click();
  await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
}

/** Cabeceras de columna del tablero y lo que se ve del panel desplazable (sin su barra vertical), en px de la página. */
export async function medirColumnas(page: Page) {
  // Tras plegar la lateral o recargar, la rejilla puede no estar pintada aún.
  await expect(page.locator('.tb-tablero-desplazable [role="columnheader"]').first()).toBeVisible();
  return page.evaluate(() => {
    const caja = document.querySelector<HTMLElement>('.tb-tablero-desplazable')!;
    const r = caja.getBoundingClientRect();
    const derecha = Math.min(r.left + caja.clientWidth, document.documentElement.clientWidth);
    const cabeceras = [...caja.querySelectorAll<HTMLElement>('[role="columnheader"]')].map((c) => {
      const b = c.getBoundingClientRect();
      return { texto: c.textContent ?? '', izquierda: b.left, derecha: b.right };
    });
    const entregada = cabeceras.findIndex((c) => c.texto.startsWith('Entregada'));
    const tarjeta = caja.querySelector(`[role="gridcell"][aria-colindex="${entregada + 1}"] .tb-tarjeta`)?.getBoundingClientRect();
    return {
      izquierda: r.left, derecha, abajo: r.bottom, alto: window.innerHeight, desplazaDeLado: caja.scrollWidth > caja.clientWidth,
      cabeceras, entregada, tarjetaEntregada: { derecha: tarjeta?.right ?? Infinity, abajo: tarjeta?.bottom ?? Infinity },
      enteras: cabeceras.filter((c) => c.izquierda >= r.left - 1 && c.derecha <= derecha + 1).length,
      documento: document.documentElement.scrollWidth, cliente: document.documentElement.clientWidth,
    };
  });
}
