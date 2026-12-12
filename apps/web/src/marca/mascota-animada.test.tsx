import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import { ESTADOS_ANIMADOS, MascotaAnimada, TAMANOS_MASCOTA, type EstadoAnimado } from './MascotaAnimada';
import { Rieles } from './Rieles';

// OF-MASCOTA (TMP-116): mascota animada con estados y rieles de la cadena de entrega.
const cssMascota = readFileSync(new URL('./mascota-animada.css', import.meta.url), 'utf8');
const cssRieles = readFileSync(new URL('./rieles.css', import.meta.url), 'utf8');

/** Quita los bloques `@media (prefers-reduced-motion: no-preference) { … }` (con llaves anidadas). */
function sinBloquesDeMovimiento(css: string) {
  const marca = '@media (prefers-reduced-motion: no-preference)';
  let resto = css;
  for (let inicio = resto.indexOf(marca); inicio !== -1; inicio = resto.indexOf(marca)) {
    let profundidad = 0;
    let fin = resto.indexOf('{', inicio);
    for (; fin < resto.length; fin += 1) {
      if (resto[fin] === '{') profundidad += 1;
      if (resto[fin] === '}' && --profundidad === 0) break;
    }
    resto = resto.slice(0, inicio) + resto.slice(fin + 1);
  }
  return resto;
}

const declaraciones = (css: string, propiedad: RegExp) =>
  [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([a-z-]+)\s*:\s*([^;{}]+);/g)]
    .filter(([, nombre]) => propiedad.test(nombre))
    .map(([, nombre, valor]) => `${nombre}: ${valor.trim()}`);

const pintar = (estado: EstadoAnimado, extra: Partial<Parameters<typeof MascotaAnimada>[0]> = {}) =>
  renderToStaticMarkup(<MascotaAnimada estado={estado} {...extra} />);

describe('MascotaAnimada', () => {
  test('seis estados, cada uno con un dibujo distinto aunque esté quieto', () => {
    expect(ESTADOS_ANIMADOS).toEqual(['reposo', 'marcha', 'alerta', 'pensando', 'celebra', 'sin-red']);
    const dibujos = ESTADOS_ANIMADOS.map((estado) =>
      pintar(estado).replace(/data-[a-z-]+="[^"]+"|id="[^"]+"|url\(#[^)]+\)/g, ''));
    expect(new Set(dibujos).size).toBe(ESTADOS_ANIMADOS.length);
    for (const estado of ESTADOS_ANIMADOS) expect(pintar(estado)).toContain(`data-estado="${estado}"`);
  });

  test('reúne la mascota de la marca: cada estado usa su cara de MARCA-V3', () => {
    const cara: Record<EstadoAnimado, string> = {
      reposo: 'reposo', marcha: 'en-camino', alerta: 'alerta', pensando: 'trabajando', celebra: 'exito', 'sin-red': 'sin-senal',
    };
    for (const estado of ESTADOS_ANIMADOS) {
      const html = pintar(estado);
      expect(html).toContain('class="pilas-mascota"');
      expect(html).toContain(`data-estado="${cara[estado]}"`);
      // La mascota de la marca no anima por su cuenta: el movimiento lo pone este componente.
      expect(html).toContain('data-movimiento="quieto"');
    }
  });

  test('cada estado lleva su capa propia: humo y chispas, aviso, puntos y señal', () => {
    expect(pintar('marcha')).toMatch(/pa-humo[\s\S]*pa-chispa/);
    expect(pintar('alerta')).toContain('m-insignia');
    expect(pintar('pensando').match(/m-paso/g)).toHaveLength(3);
    expect(pintar('sin-red')).toContain('m-barra');
    expect(pintar('reposo')).not.toMatch(/pa-humo|pa-chispa|m-paso/);
  });

  test('tamaños sm, md y lg en px; md por defecto', () => {
    expect(TAMANOS_MASCOTA).toEqual({ sm: 24, md: 40, lg: 72 });
    expect(pintar('reposo')).toContain('data-tamano="md"');
    expect(pintar('reposo')).toMatch(/width="40" height="40"/);
    expect(pintar('reposo', { tamano: 'sm' })).toMatch(/width="24" height="24"/);
    expect(pintar('reposo', { tamano: 'lg' })).toMatch(/width="72" height="72"/);
  });

  test('decorativa por defecto; con etiqueta es una imagen con ese nombre', () => {
    const decorativa = pintar('alerta');
    expect(decorativa).toMatch(/^<span[^>]*aria-hidden="true"/);
    expect(decorativa).not.toContain('role="img"');
    const nombrada = pintar('pensando', { etiqueta: 'Pilas está pensando' });
    expect(nombrada).toMatch(/^<span[^>]*role="img"[^>]*aria-label="Pilas está pensando"/);
    expect(nombrada.match(/aria-hidden="true"/g)?.length).toBeGreaterThanOrEqual(1);
    expect(nombrada).not.toMatch(/^<span[^>]*aria-hidden/);
  });

  test('todos los estados limitan el movimiento a un gesto breve, incluso con la opción continua anterior', () => {
    for (const estado of ESTADOS_ANIMADOS) {
      expect(pintar(estado)).toContain('data-movimiento-animado="breve"');
      expect(pintar(estado, { movimiento: 'continuo' })).toContain('data-movimiento-animado="breve"');
    }
    expect(pintar('pensando', { movimiento: 'quieto' })).toContain('data-movimiento-animado="quieto"');
  });

  test('pasa la clase de quien la usa', () => {
    expect(pintar('reposo', { className: 'aviso-mascota' })).toMatch(/class="pilas-animada aviso-mascota"/);
  });
});

describe('Movimiento reducido y tokens', () => {
  for (const [nombre, css] of [['mascota-animada.css', cssMascota], ['rieles.css', cssRieles]] as const) {
    test(`${nombre}: animaciones y transiciones solo con prefers-reduced-motion: no-preference`, () => {
      expect(declaraciones(sinBloquesDeMovimiento(css), /^(animation|animation-name|transition|transition-property)$/)).toEqual([]);
      expect(css).toContain('@media (prefers-reduced-motion: no-preference)');
    });

    test(`${nombre}: tiempos y curvas solo de tokens (--mov-*), sin literales`, () => {
      const usos = declaraciones(css, /^(animation|animation-duration|animation-delay|animation-timing-function|transition|transition-duration|transition-delay)$/);
      expect(usos.length).toBeGreaterThan(0);
      for (const uso of usos) {
        const sinTokens = uso.replace(/var\(--mov-[a-z-]+\)/g, '');
        expect(sinTokens, uso).not.toMatch(/\d(ms|s)\b|cubic-bezier|ease|linear|steps\(/);
      }
      // Ningún token nuevo con literales: se derivan de movimiento.css y de los gestos de MARCA-V3.
      expect(css).not.toMatch(/--mov-[a-z-]+\s*:\s*[^;]*\d(ms|s)\b/);
    });
  }

  test('con movimiento reducido el humo queda visible y quieto, y las chispas se apagan', () => {
    const quieto = sinBloquesDeMovimiento(cssMascota);
    expect(quieto).toMatch(/\.pa-humo[^{]*\{[^}]*opacity:\s*var\(--pa-humo-quieto\)/);
    expect(quieto).toMatch(/\.pa-chispa[^{]*\{[^}]*opacity:\s*0/);
  });
});

describe('Rieles', () => {
  const pasos = ['Planificada', 'En curso', 'Entregada', 'Recibida', 'Verificada', 'Aprobada'] as const;
  const pintarRieles = (actual: number, extra: Partial<Parameters<typeof Rieles>[0]> = {}) =>
    renderToStaticMarkup(<Rieles pasos={pasos} actual={actual} etiqueta="Estado de la entrega" {...extra} />);

  test('lista ordenada con nombre, paso actual marcado y los anteriores hechos', () => {
    const html = pintarRieles(2);
    expect(html).toMatch(/<ol[^>]*aria-label="Estado de la entrega"/);
    expect(html.match(/<li/g)).toHaveLength(6);
    expect(html.match(/aria-current="step"/g)).toHaveLength(1);
    expect(html).toMatch(/<li[^>]*data-estado="actual"[^>]*aria-current="step"[\s\S]*?Entregada/);
    expect(html.match(/data-estado="hecho"/g)).toHaveLength(2);
    expect(html.match(/data-estado="pendiente"/g)).toHaveLength(3);
    expect(html.match(/\(hecho\)/g)).toHaveLength(2);
  });

  test('la vía y la mascota son decorativas y la mascota va en marcha en el paso actual', () => {
    const html = pintarRieles(3);
    expect(html).toMatch(/class="pilas-rieles__via"[^>]*aria-hidden="true"/);
    expect(html).toContain('data-estado="marcha"');
    expect(html).toMatch(/--pasos:\s*6/);
    expect(html).toMatch(/--actual:\s*3/);
  });

  test('el estado de la mascota se puede cambiar (celebra al aprobar)', () => {
    expect(pintarRieles(5, { estadoMascota: 'celebra' })).toContain('data-estado="celebra"');
  });

  test('pedir movimiento continuo en los rieles también da un gesto breve', () => {
    expect(pintarRieles(3, { movimiento: 'continuo' })).toContain('data-movimiento-animado="breve"');
  });

  test('acota el paso actual dentro de la lista', () => {
    expect(pintarRieles(99)).toMatch(/--actual:\s*5/);
    expect(pintarRieles(-3)).toMatch(/--actual:\s*0/);
  });

  test('admite pasos con detalle debajo del rótulo', () => {
    const html = renderToStaticMarkup(
      <Rieles pasos={[{ rotulo: 'Entregada', detalle: 'hora no consta' }, 'Recibida']} actual={0} etiqueta="Cadena" />,
    );
    expect(html).toMatch(/pilas-rieles__rotulo[^>]*>Entregada[\s\S]*pilas-rieles__detalle[^>]*>hora no consta/);
  });
});
