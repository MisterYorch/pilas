import { expect, test, type Page } from '@playwright/test';

// TMP-72 (V4-SISTEMA-FIX, P1-4 y P2-2). El borde pastel de v4 es decorativo; los campos que comunican su límite con el
// borde usan --color-linea-control. Aquí se mide el par renderizado de verdad, en claro y en Túnel: color computado
// del borde (o del relleno) contra el fondo efectivo de su ancestro, ≥ 3:1 (WCAG 1.4.11). El informe de tokens solo
// mide pares declarados; esta prueba atrapa el campo que consume otro token.

const pantallas = [
  { nombre: 'Mi turno', ruta: '/trabajos' },
  { nombre: 'Noche', ruta: '/noche?noche=2026-12-10' },
  { nombre: 'Cumplimiento', ruta: '/cumplimiento' },
  { nombre: 'Qué revisar primero', ruta: '/auditar' },
  { nombre: 'Entrega', ruta: '/entrega' },
];

type Medida = { campo: string; borde: number; relleno: number };

async function medirCampos(page: Page): Promise<Medida[]> {
  return page.evaluate(() => {
    const lienzo = document.createElement('canvas');
    lienzo.width = 1;
    lienzo.height = 1;
    const ctx = lienzo.getContext('2d', { willReadFrequently: true })!;
    // El navegador resuelve cualquier formato (hex, rgb, oklch, color-mix) al pintarlo en un píxel.
    const rgba = (color: string): [number, number, number, number] => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = '#000';
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      return [r, g, b, a / 255];
    };
    const sobre = (arriba: [number, number, number, number], abajo: [number, number, number, number]) => {
      const a = arriba[3];
      return [0, 1, 2].map((i) => arriba[i] * a + abajo[i] * (1 - a)).concat(1) as [number, number, number, number];
    };
    // Fondo efectivo: se componen los fondos de los ancestros hasta el primero opaco.
    const fondoDe = (elemento: Element | null): [number, number, number, number] => {
      const capas: Array<[number, number, number, number]> = [];
      for (let actual = elemento; actual; actual = actual.parentElement) {
        const capa = rgba(getComputedStyle(actual).backgroundColor);
        if (capa[3] > 0) capas.push(capa);
        if (capa[3] >= 1) break;
      }
      let resultado = rgba(getComputedStyle(document.documentElement).backgroundColor);
      if (resultado[3] < 1) resultado = [255, 255, 255, 1];
      for (const capa of capas.reverse()) resultado = sobre(capa, resultado);
      return resultado;
    };
    const luminancia = ([r, g, b]: number[]) => {
      const canal = (v: number) => {
        const s = v / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * canal(r) + 0.7152 * canal(g) + 0.0722 * canal(b);
    };
    const contraste = (a: number[], b: number[]) => {
      const [claro, oscuro] = [luminancia(a), luminancia(b)].sort((x, y) => y - x);
      return (claro + 0.05) / (oscuro + 0.05);
    };

    const campos = [...document.querySelectorAll<HTMLElement>([
      'main input:not([type="hidden"], [type="file"], [type="checkbox"], [type="radio"], [type="range"])',
      'main select',
      'main textarea',
      'main [role="combobox"]',
      'main .cumplimiento-fecha',
    ].join(','))].filter((campo) => {
      // Fuera: el campo nativo oculto que ui-sdk añade a sus selectores para el formulario (aria-hidden, 1 px).
      const { width, height } = campo.getBoundingClientRect();
      return campo.checkVisibility() && width > 4 && height > 4 && !campo.closest('[aria-hidden="true"]');
    });

    return campos.map((campo) => {
      const estilo = getComputedStyle(campo);
      // Un campo de ui-sdk puede pintar el borde en su envoltorio: si el propio campo no tiene borde ni relleno, se
      // mide el ancestro que sí lo dibuja.
      let caja: HTMLElement = campo;
      let estiloCaja = estilo;
      while (
        caja.parentElement && caja.parentElement !== document.querySelector('main')
        && (parseFloat(estiloCaja.borderTopWidth) === 0 || estiloCaja.borderTopStyle === 'none')
        && rgba(estiloCaja.backgroundColor)[3] === 0
      ) {
        caja = caja.parentElement;
        estiloCaja = getComputedStyle(caja);
      }
      const exterior = fondoDe(caja.parentElement);
      const relleno = sobre(rgba(estiloCaja.backgroundColor), exterior);
      const conBorde = parseFloat(estiloCaja.borderTopWidth) > 0 && estiloCaja.borderTopStyle !== 'none';
      const conContornoInterior = parseFloat(estiloCaja.outlineWidth) > 0 && estiloCaja.outlineStyle !== 'none'
        && parseFloat(estiloCaja.outlineOffset) < 0;
      const borde = conBorde ? sobre(rgba(estiloCaja.borderTopColor), exterior)
        : conContornoInterior ? sobre(rgba(estiloCaja.outlineColor), exterior) : relleno;
      const nombre = campo.getAttribute('aria-label') ?? campo.id ?? '';
      return {
        campo: `${campo.tagName.toLowerCase()}.${[...caja.classList].join('.')}${nombre ? ` «${nombre}»` : ''}`,
        borde: Math.round(contraste(borde, exterior) * 100) / 100,
        relleno: Math.round(contraste(relleno, exterior) * 100) / 100,
      };
    });
  });
}

for (const tunel of [false, true]) {
  test(`los campos de las pantallas marcan su límite con ≥ 3:1 en ${tunel ? 'Túnel' : 'claro'}`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    let medidos = 0;
    for (const { nombre, ruta } of pantallas) {
      await page.goto(ruta);
      await expect(page.locator('main h1').first()).toBeVisible();
      // Túnel se conserva entre cargas de la pestaña (TMP-52 P2-3): solo se enciende si aún no lo está.
      if (tunel && (await page.locator('html').getAttribute('data-modo')) !== 'tunel') {
        await page.getByRole('banner').getByRole('button', { name: 'Modo Túnel' }).click();
        await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
      }
      // Los campos llegan con la pantalla diferida; se espera al primero cuando la pantalla los tiene.
      await page.waitForLoadState('networkidle');
      const medidas = await medirCampos(page);
      for (const medida of medidas) {
        expect(Math.max(medida.borde, medida.relleno), `${nombre}: ${medida.campo} borde ${medida.borde}:1, relleno ${medida.relleno}:1`).toBeGreaterThanOrEqual(3);
      }
      medidos += medidas.length;
    }
    // Mi turno (fecha y filtros), Noche (selector), Cumplimiento (dos fechas) y Qué revisar primero (fecha), como mínimo.
    expect(medidos).toBeGreaterThanOrEqual(6);
  });
}

test('las pantallas no usan rayas laterales de color en avisos ni estados (v4, P2-2)', async ({ page }) => {
  await page.goto('/trabajos');
  await expect(page.locator('main h1').first()).toBeVisible();
  // Se recorren las reglas cargadas de las pantallas (las del CSS diferido se piden antes) y se busca un borde de
  // un solo lado de 2 px o más. Quedan fuera la unifilar (vía y línea «Ahora» son funcionales), el riel neutro de
  // Entrega y los pseudo-elementos que dibujan iconos (visto, flechas).
  for (const ruta of ['/noche?noche=2026-12-10', '/importar', '/entrega', '/cumplimiento', '/auditar']) {
    await page.goto(ruta);
    await expect(page.locator('main h1').first()).toBeVisible();
  }
  const rayas = await page.evaluate(() => {
    const pantallas = /\.(importar|noche|entrega|busqueda|trabajos|cumplimiento|auditar|inspeccion|asistente)[\w-]*/;
    const excluidas = /unifilar|riel|::?(before|after)/;
    const ancho = (valor: string) => parseFloat(valor) || 0;
    const encontradas: string[] = [];
    const recorrer = (reglas: CSSRuleList) => {
      for (const regla of reglas) {
        if (regla instanceof CSSGroupingRule) recorrer(regla.cssRules);
        if (!(regla instanceof CSSStyleRule)) continue;
        const { selectorText, style } = regla;
        if (!pantallas.test(selectorText) || excluidas.test(selectorText)) continue;
        const lados = [
          ['inicio', style.borderInlineStartWidth || style.borderLeftWidth, style.borderInlineEndWidth || style.borderRightWidth],
          ['arriba', style.borderBlockStartWidth || style.borderTopWidth, style.borderBlockEndWidth || style.borderBottomWidth],
        ] as const;
        for (const [lado, propio, opuesto] of lados) {
          if (ancho(propio) >= 2 && ancho(opuesto) < ancho(propio)) encontradas.push(`${selectorText} (${lado} ${propio})`);
        }
        // Un borde de 2 px o más declarado con una variable (p. ej. var(--borde-foco)) no se resuelve en la regla.
        const texto = style.cssText;
        if (/border-(inline-start|left|block-start|top)\s*:\s*var\(--borde/.test(texto)) encontradas.push(`${selectorText} (${texto})`);
      }
    };
    for (const hoja of document.styleSheets) {
      try {
        recorrer(hoja.cssRules);
      } catch {
        // Hojas de otro origen: no son de las pantallas.
      }
    }
    return encontradas;
  });
  expect(rayas).toEqual([]);
});

// Enmienda de ADR 0010 (titular, 10-dic 03:00): la línea «Ahora» es un trazo fino de rojo Metro, ≥ 3:1 sobre la
// superficie y el fondo, en claro y en Túnel. El rótulo conserva --color-ahora (AA como texto).
test('la línea «Ahora» de la unifilar es un trazo fino de rojo Metro con ≥ 3:1 en claro y en Túnel', async ({ page }) => {
  await page.goto('/noche?noche=2026-12-10');
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
  for (const tunel of [false, true]) {
    if (tunel) await page.getByRole('button', { name: 'Modo Túnel' }).click();
    const medida = await page.evaluate(() => {
      const linea = document.createElement('span');
      linea.className = 'unifilar-ahora';
      document.querySelector('main')!.append(linea);
      const estilo = getComputedStyle(linea);
      const raiz = getComputedStyle(document.documentElement);
      const resultado = { ancho: estilo.borderInlineStartWidth, color: estilo.borderInlineStartColor, marca: raiz.getPropertyValue('--color-marca').trim(),
        fondos: [raiz.getPropertyValue('--color-superficie').trim(), raiz.getPropertyValue('--color-fondo').trim()] };
      linea.remove();
      const lienzo = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
      const rgb = (color: string) => { lienzo.clearRect(0, 0, 1, 1); lienzo.fillStyle = color; lienzo.fillRect(0, 0, 1, 1); return [...lienzo.getImageData(0, 0, 1, 1).data].slice(0, 3); };
      const lum = (color: string) => { const [r, g, b] = rgb(color).map((v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!; };
      const contraste = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x! + 0.05) / (y! + 0.05); };
      return { ...resultado, igualMarca: rgb(resultado.color).join() === rgb(resultado.marca).join(), contrastes: resultado.fondos.map((f) => contraste(resultado.color, f)) };
    });
    expect(medida.ancho).toBe('1px');
    expect(medida.igualMarca, `trazo ${medida.color} = rojo Metro ${medida.marca}`).toBe(true);
    for (const c of medida.contrastes) expect(c, tunel ? 'Túnel' : 'claro').toBeGreaterThanOrEqual(3);
  }
});

// Dictamen REV2-V4 P2-1: la compuerta de Entrega no lleva raya superior de estado. La prueba anterior recorría reglas
// y no veía un ancho escrito en un shorthand con variable; esta mide los cuatro bordes computados con la hoja real de
// Entrega cargada, en sus tres estados y en claro y Túnel: iguales y de 1 px como mucho.
test('la compuerta de Entrega tiene los cuatro bordes iguales, sin raya de estado, en claro y en Túnel (REV2 P2-1)', async ({ page }) => {
  await page.goto('/entrega');
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
  for (const tunel of [false, true]) {
    if (tunel) await page.getByRole('banner').getByRole('button', { name: 'Modo Túnel' }).click();
    const medidas = await page.locator('main').evaluate((principal) => ['bloqueada', 'lista', 'sellada'].map((estado) => {
      const caja = document.createElement('section');
      caja.className = 'entrega-compuerta';
      caja.dataset.estado = estado;
      caja.textContent = 'Compuerta sintética';
      principal.append(caja);
      const estilo = getComputedStyle(caja);
      const bordes = [estilo.borderTopWidth, estilo.borderRightWidth, estilo.borderBottomWidth, estilo.borderLeftWidth].map(parseFloat);
      const reglaCargada = estilo.borderRadius !== '0px';
      caja.remove();
      return { estado, bordes, reglaCargada };
    }));
    for (const { estado, bordes, reglaCargada } of medidas) {
      expect(reglaCargada, 'la hoja de Entrega está cargada').toBe(true);
      expect(Math.max(...bordes), `${estado}: bordes ${bordes.join('/')} ${tunel ? 'en Túnel' : 'en claro'}`).toBeLessThanOrEqual(1);
      expect(new Set(bordes).size, `${estado}: los cuatro lados iguales`).toBe(1);
    }
  }
});
