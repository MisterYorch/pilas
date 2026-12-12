import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import { CABINA, CARA_LIBREA, LETRA_P_GEIST, PARABRISAS } from './geometria';
import GaleriaMarca from './GaleriaMarca';
import { LogoPilas } from './LogoPilas';
import { ESTADOS_MASCOTA, Mascota, type EstadoMascota } from './Mascota';
import { MARCA, MASCOTA_NOMBRE, PALETA_MARCA, variableMarca, type ColorMarca, type TemaMarca } from './paleta';
import { NOMBRE_TREN_TOGGLE, TrenToggle } from './TrenToggle';

const css = readFileSync(new URL('./marca.css', import.meta.url), 'utf8');
const cssGaleria = readFileSync(new URL('./galeria.css', import.meta.url), 'utf8');
const nada = () => undefined;

describe('LogoPilas (BRIEF v4 §3)', () => {
  test('símbolo y logotipo: nombre accesible «Pilas», proporción y alto por defecto de cabecera', () => {
    const simbolo = renderToStaticMarkup(<LogoPilas variante="simbolo" />);
    expect(simbolo).toContain('role="img"');
    expect(simbolo).toContain(`aria-label="${MARCA.nombre}"`);
    expect(simbolo).toContain('viewBox="0 0 48 48"');
    expect(simbolo).toContain('height="32"');
    expect(simbolo).toContain('width="32"');
    const completo = renderToStaticMarkup(<LogoPilas variante="completo" alto={48} />);
    expect(completo).toContain('viewBox="0 0 146 48"');
    expect(completo).toContain('width="146"');
  });

  test('la cara del tren a 16 px conserva silueta, parabrisas, librea y faros, con trazos más gruesos; desde 24, faceta y brillo', () => {
    const chico = renderToStaticMarkup(<LogoPilas variante="simbolo" alto={16} />);
    const grande = renderToStaticMarkup(<LogoPilas variante="simbolo" alto={24} />);
    for (const html of [chico, grande]) {
      expect(html).toContain(`d="${CABINA}"`);
      expect(html).toContain(`<path d="${PARABRISAS}" fill="var(--marca-vidrio, #25313A)"`);
      expect(html.match(/pilas-faro/g)).toHaveLength(2);
    }
    expect(chico).not.toContain('pilas-brillo');
    expect(chico).toContain('stroke-width="2.8"');
    expect(grande).toContain('pilas-brillo');
    expect(grande).toContain('stroke-width="2"');
  });

  test('decorativo se oculta a lectores de pantalla', () => {
    const html = renderToStaticMarkup(<LogoPilas variante="completo" decorativo />);
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain('role="img"');
  });

  test('el rojo Metro solo pinta la librea; «Pilas» va en la tinta del tema', () => {
    const html = renderToStaticMarkup(<LogoPilas variante="completo" />);
    expect(html.match(/var\(--marca-rojo, #E6223D\)/g)).toHaveLength(1);
    expect(html).toContain(`<path d="${CARA_LIBREA}" fill="var(--marca-rojo, #E6223D)"`);
    expect(html).toContain('class="pilas-palabra"');
    expect(html).toContain(`<path d="${LETRA_P_GEIST}" fill-rule="evenodd"`);
  });

  test('el nombre de la mascota es una constante única y distinta del producto', () => {
    expect(MASCOTA_NOMBRE).toBe('Chaski');
    expect(MASCOTA_NOMBRE).not.toBe(MARCA.nombre);
  });
});

describe('Mascota (BRIEF v4 §3)', () => {
  const pintar = (estado: EstadoMascota, extra: Partial<Parameters<typeof Mascota>[0]> = {}) =>
    renderToStaticMarkup(<Mascota estado={estado} tamano={64} {...extra} />);

  test('los siete estados del contrato, cada uno con un dibujo distinto sin contar el movimiento', () => {
    expect(ESTADOS_MASCOTA).toEqual(['reposo', 'trabajando', 'alerta', 'exito', 'sin-senal', 'en-camino', 'sincronizando']);
    const dibujos = ESTADOS_MASCOTA.map((estado) => pintar(estado).replace(/data-estado="[^"]+"|aria-label="[^"]+"|id="[^"]+"|url\(#[^)]+\)/g, ''));
    expect(new Set(dibujos).size).toBe(ESTADOS_MASCOTA.length);
  });

  test('tamaño en px, nombre con la marca y el estado, y decorativa', () => {
    const html = pintar('sin-senal', { tamano: 24 });
    expect(html).toContain('width="24"');
    expect(html).toContain('height="24"');
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Pilas sin señal"');
    expect(pintar('exito', { etiqueta: 'Entrega verificada' })).toContain('aria-label="Entrega verificada"');
    const decorativa = pintar('alerta', { decorativa: true });
    expect(decorativa).toContain('aria-hidden="true"');
    expect(decorativa).not.toContain('role=');
  });

  test('movimiento breve por defecto y por compatibilidad con continuo', () => {
    expect(pintar('reposo')).toContain('data-movimiento="breve"');
    expect(pintar('reposo', { movimiento: 'continuo' })).toContain('data-movimiento="breve"');
    expect(pintar('reposo', { movimiento: 'quieto' })).toContain('data-movimiento="quieto"');
  });

  test('sin señal apaga los faros; los demás estados los encienden con su halo', () => {
    const sin = pintar('sin-senal');
    expect(sin).not.toContain('m-halo');
    expect(sin.match(/class="m-faro"[^>]*fill="var\(--marca-apagado/g)).toHaveLength(2);
    for (const estado of ESTADOS_MASCOTA.filter((e) => e !== 'sin-senal')) expect(pintar(estado).match(/m-halo/g)).toHaveLength(2);
  });

  test('cada estado lleva la insignia que lo nombra', () => {
    expect(pintar('trabajando').match(/m-paso/g)).toHaveLength(3);
    expect(pintar('sincronizando').match(/m-barra /g)).toHaveLength(3);
    expect(pintar('exito')).toContain('m-visto');
    expect(pintar('alerta')).toContain('M57 1L63.2 11.8H50.8Z');
    expect(pintar('reposo')).not.toContain('m-insignia');
    expect(pintar('en-camino')).toContain('m-velocidad');
  });
});

describe('TrenToggle (BRIEF v4 §3)', () => {
  test('botón con aria-pressed y nombre estable «Modo Túnel» en los dos estados', () => {
    for (const activo of [false, true]) {
      const html = renderToStaticMarkup(<TrenToggle activo={activo} onCambio={nada} />);
      expect(html).toContain('type="button"');
      expect(html).toContain(`aria-pressed="${activo}"`);
      expect(html).toContain(`aria-label="${NOMBRE_TREN_TOGGLE}"`);
      expect(html).toMatch(/<svg[^>]*aria-hidden="true"/);
    }
    expect(NOMBRE_TREN_TOGGLE).toBe('Modo Túnel');
  });

  test('se apoya en las primitivas de ui-sdk: Toggle en el tren y Button en la pausa (dictamen MARCA-V3, P2-5)', () => {
    expect(renderToStaticMarkup(<TrenToggle activo={false} onCambio={nada} />)).toMatch(/^<button[^>]* data-slot="toggle"/);
    const galeria = renderToStaticMarkup(<GaleriaMarca />);
    expect(galeria).toMatch(/<button(?=[^>]* data-slot="button")(?=[^>]* class="galeria-marca__accion")/);
    expect(galeria.match(/data-slot="toggle"/g)).toHaveLength(4);
    expect(galeria.match(/<button(?![^>]*data-slot=)/g)).toBeNull();
  });

  test('con etiqueta visible, el nombre sale del texto (sin aria-label duplicado)', () => {
    const html = renderToStaticMarkup(<TrenToggle activo={false} onCambio={nada} conEtiqueta />);
    expect(html).not.toContain('aria-label=');
    expect(html).toContain('>Modo Túnel</span>');
  });
});

test('varias marcas en el mismo documento no comparten recortes y toda referencia existe (dictamen v2, P2-2)', () => {
  const html = renderToStaticMarkup(
    <>
      <LogoPilas variante="completo" />
      <LogoPilas variante="simbolo" />
      {ESTADOS_MASCOTA.map((estado) => <Mascota key={estado} estado={estado} tamano={32} />)}
      <TrenToggle activo={false} onCambio={nada} />
      <TrenToggle activo onCambio={nada} conEtiqueta />
    </>,
  );
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
  expect(ids.length).toBeGreaterThan(10);
  expect(new Set(ids).size).toBe(ids.length);
  for (const [, ref] of html.matchAll(/url\(#([^)]+)\)/g)) expect(ids).toContain(ref);
});

test('marca.css declara los mismos colores que PALETA_MARCA en claro y en Túnel', () => {
  const bloque = (selector: string) => css.slice(css.indexOf(selector), css.indexOf('}', css.indexOf(selector)));
  const bloques: Record<TemaMarca, string> = { claro: bloque(':root,\n[data-tema="claro"]'), tunel: bloque('[data-tema="oscuro"],\n[data-modo="tunel"]') };
  for (const tema of ['claro', 'tunel'] as const) {
    for (const nombre of Object.keys(PALETA_MARCA[tema]) as ColorMarca[]) {
      expect(bloques[tema], `${tema} · ${nombre}`).toContain(`${variableMarca(nombre)}: ${PALETA_MARCA[tema][nombre]};`);
    }
  }
});

describe('movimiento (WCAG 2.2.2 y prefers-reduced-motion)', () => {
  const tokens: Record<string, number> = { '--vueltas': 1, '--vueltas-ciclo': 3, '--vueltas-doble': 6 };
  for (const [, nombre, valor] of css.matchAll(/(--mov-marca-[a-z]+): ([\d.]+)(ms|s);/g)) {
    tokens[nombre!] = Number.parseFloat(valor!) * (css.includes(`${nombre}: ${valor}ms`) ? 0.001 : 1);
  }
  const segundos = (v: string): number | undefined => {
    const t = v.trim();
    const conVar = t.match(/^var\((--[a-z-]+)\)$/);
    if (conVar) return tokens[conVar[1]!];
    const calc = t.match(/^calc\((.+) ([*/]) ([\d.]+)\)$/);
    if (calc) {
      const base = segundos(calc[1]!);
      return base === undefined ? undefined : calc[2] === '*' ? base * Number(calc[3]) : base / Number(calc[3]);
    }
    if (/^[\d.]+ms$/.test(t)) return Number.parseFloat(t) / 1000;
    if (/^[\d.]+s$/.test(t)) return Number.parseFloat(t);
    if (/^[\d.]+$/.test(t)) return Number(t);
    return undefined;
  };
  /** Parte un valor CSS por espacios fuera de paréntesis: «x calc(var(--a) * 2) steps(1, end)» → 3 partes. */
  const partes = (valor: string) => {
    const salida: string[] = [];
    let actual = '';
    let nivel = 0;
    for (const caracter of valor) {
      if (caracter === '(') nivel++;
      if (caracter === ')') nivel--;
      if (caracter === ' ' && nivel === 0) {
        if (actual) salida.push(actual);
        actual = '';
      } else actual += caracter;
    }
    return actual ? [...salida, actual] : salida;
  };
  const esVueltas = (parte: string) => /^\d+$/.test(parte) || parte.includes('--vueltas');

  test('en modo breve cada animación dura 4,1 s o menos y los retrasos sueltos no pasan de 0,9 s (total ≤ 5 s)', () => {
    const declaraciones = [...css.matchAll(/animation: ([^;]+);/g)].map((m) => m[1]!).filter((v) => v !== 'none !important');
    expect(declaraciones.length).toBeGreaterThan(15);
    for (const declaracion of declaraciones) {
      const resto = partes(declaracion).slice(1);
      const tiempos = resto.filter((p) => !esVueltas(p)).map(segundos).filter((v): v is number => v !== undefined);
      const vueltas = resto.find(esVueltas);
      const [duracion = 0, retraso = 0] = tiempos;
      const total = duracion * (vueltas ? segundos(vueltas)! : 1) + retraso;
      expect(duracion, declaracion).toBeGreaterThan(0);
      expect(total, declaracion).toBeLessThanOrEqual(4.1);
    }
    for (const [, retraso] of css.matchAll(/animation-delay: ([^;]+);/g)) expect(segundos(retraso!)).toBeLessThanOrEqual(0.9);
  });

  test('sin bucles infinitos y con animaciones solo si se prefiere el movimiento', () => {
    expect(css).not.toMatch(/\binfinite\b/);
    const bloques: [number, number][] = [];
    for (const m of css.matchAll(/@media \(prefers-reduced-motion: no-preference\) \{/g)) {
      let nivel = 0;
      for (let i = m.index! + m[0].length - 1; i < css.length; i++) {
        if (css[i] === '{') nivel++;
        if (css[i] === '}' && --nivel === 0) { bloques.push([m.index!, i]); break; }
      }
    }
    for (const m of css.matchAll(/animation(-name)?: (?!none)/g)) {
      expect(bloques.some(([desde, hasta]) => m.index! > desde && m.index! < hasta), css.slice(m.index!, m.index! + 60)).toBe(true);
    }
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.pilas-tren-toggle,\s*\.pilas-tren-toggle \* \{ transition: none !important; animation: none !important; \}/);
  });
});

test('las hojas de la marca consumen los tokens sin repetir sus valores ni dejar curvas sueltas (dictamen MARCA-V3, P2-3)', () => {
  for (const hoja of [css, cssGaleria]) {
    expect(hoja).not.toContain('999px');
    // Un respaldo dentro de var() repite el valor del sistema; solo los colores --marca-* llevan el suyo en el TSX.
    expect(hoja).not.toMatch(/var\(--(?:espacio|texto|borde|fuente|mov|objetivo|radio|color)-[a-z0-9-]*,/);
    // Curvas y pasos solo en la definición de tokens; las reglas de animación y transición los nombran con var().
    for (const [, sufijo, valor] of hoja.matchAll(/(?:animation|transition)(-[a-z-]+)?: ([^;]+);/g)) {
      if (sufijo === '-name') continue;
      expect(valor, valor).not.toMatch(/\b(?:ease|ease-in|ease-out|ease-in-out|linear)\b|steps\(|cubic-bezier\(|\d(?:ms|s)\b/);
    }
  }
});
