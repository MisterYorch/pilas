/** @jsxRuntime automatic */
/** @jsxImportSource react */
/**
 * Construye la marca Pilas v3 (TMP-73) desde los componentes de apps/web/src/marca: una sola geometría
 * para la app, los SVG sueltos, el favicon y los iconos PWA. Mide el contraste (WCAG 2.2) y falla si un
 * par no llega.
 *
 *   npx tsx --tsconfig apps/web/tsconfig.json --import ./docs/diseno/marca/v3/ignorar-css.mjs docs/diseno/marca/v3/construir.tsx [--png]
 *
 * --png además rasteriza los iconos de apps/web/public con el Chromium de Playwright.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { CABINA, CARA_FAROS, PARABRISAS } from '../../../../apps/web/src/marca/geometria';
import { LogoPilas } from '../../../../apps/web/src/marca/LogoPilas';
import { ESTADOS_MASCOTA, Mascota } from '../../../../apps/web/src/marca/Mascota';
import { MARCA, PALETA_MARCA, type ColorMarca, type TemaMarca } from '../../../../apps/web/src/marca/paleta';
import { TrenToggle } from '../../../../apps/web/src/marca/TrenToggle';

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = join(aqui, '../../../..');
const publico = join(raiz, 'apps/web/public');
const escritos: string[] = [];

function escribir(ruta: string, contenido: string | Buffer) {
  mkdirSync(dirname(ruta), { recursive: true });
  writeFileSync(ruta, contenido);
  escritos.push(relative(raiz, ruta));
}

const camello = (nombre: string) => nombre.replace(/-([a-z])/g, (_, letra: string) => letra.toUpperCase()) as ColorMarca;

/** Cambia cada var(--marca-x, respaldo) por el color literal del tema: el SVG suelto no depende de la app. */
function literal(svg: string, tema: TemaMarca) {
  return svg.replace(/var\(--marca-([a-z-]+), #[0-9A-Fa-f]{3,8}\)/g, (_, nombre: string) => PALETA_MARCA[tema][camello(nombre)]);
}

/** SVG suelto válido como XML: un solo xmlns y un <title> con el nombre. */
const conXml = (svg: string, titulo: string) =>
  (svg.includes('xmlns=') ? svg : svg.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ')).replace(/(<svg[^>]*>)/, `$1<title>${titulo}</title>`) + '\n';

// 1. Logo y símbolo, en claro y en Túnel.
for (const tema of ['claro', 'tunel'] as const) {
  escribir(join(aqui, `logo/pilas-completo-${tema}.svg`), conXml(literal(renderToStaticMarkup(<LogoPilas variante="completo" alto={96} />), tema), MARCA.nombre));
  escribir(join(aqui, `logo/pilas-simbolo-${tema}.svg`), conXml(literal(renderToStaticMarkup(<LogoPilas variante="simbolo" alto={96} />), tema), MARCA.nombre));
}

// 2. Símbolo a una tinta (logo v5, la cara del tren): el parabrisas, los faros y la junta de la librea quedan huecos.
const mascaraUnaTinta = `<mask id="una-tinta"><path d="${CABINA}" fill="#fff"/><path d="${PARABRISAS}" fill="#000"/>${CARA_FAROS.map(({ cx, cy }) => `<circle cx="${cx}" cy="${cy}" r="3" fill="#000"/>`).join('')}<path d="M0 29.5L13 33.5H35L48 29.5" fill="none" stroke="#000" stroke-width="2"/></mask>`;
for (const [nombre, color] of [['tinta', PALETA_MARCA.claro.tinta], ['blanco', '#FFFFFF']] as const) {
  escribir(
    join(aqui, `logo/pilas-simbolo-una-tinta-${nombre}.svg`),
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="96" height="96" role="img" aria-label="${MARCA.nombre}"><title>${MARCA.nombre}</title><defs>${mascaraUnaTinta}</defs><rect width="48" height="48" fill="${color}" mask="url(#una-tinta)"/></svg>\n`,
  );
}

// 3. Mascota: siete estados en pose quieta, claro y Túnel.
for (const tema of ['claro', 'tunel'] as const) {
  for (const estado of ESTADOS_MASCOTA) {
    const svg = renderToStaticMarkup(<Mascota estado={estado} tamano={128} movimiento="quieto" />);
    escribir(join(aqui, `mascota/pilas-${estado}-${tema}.svg`), conXml(literal(svg, tema), `${MARCA.nombre} ${estado}`));
  }
}

// 4. Tren-toggle: apagado (claro, con vapor) y encendido (Túnel, ventanas en rojo cálido).
const superficie = { claro: { alta: '#F2F1EC', base: '#FFFFFF', linea: '#E5E4DE' }, tunel: { alta: '#282A2E', base: '#1F2023', linea: '#3A3C40' } } as const;
for (const tema of ['claro', 'tunel'] as const) {
  const activo = tema === 'tunel';
  const colores = PALETA_MARCA[tema];
  const pastilla = superficie[tema];
  const html = literal(renderToStaticMarkup(<TrenToggle activo={activo} onCambio={() => undefined} />), tema);
  const dibujo = html.match(/<svg[\s\S]*<\/svg>/)?.[0] ?? '';
  const estilo = `<style>.t-portal{fill:${pastilla.alta};stroke:${colores.apagado};stroke-width:1}.t-ventana{fill:${activo ? colores.ventanaEncendida : colores.vidrio}}.t-haz{opacity:0}.t-vapor circle{opacity:${activo ? 0 : 0.85}}${activo ? '.t-tren{transform:translateX(19px)}' : ''}</style>`;
  const fondoPastilla = `<rect x="4.5" y="5" width="63" height="26" rx="13" fill="${activo ? pastilla.alta : pastilla.base}" stroke="${pastilla.linea}"/>`;
  escribir(
    join(aqui, `toggle/tren-toggle-${tema}.svg`),
    dibujo
      .replace(/<svg[^>]*>/, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="4 4.5 64 27" width="156" height="66" role="img" aria-label="Modo Túnel ${activo ? 'encendido' : 'apagado'}"><title>Modo Túnel ${activo ? 'encendido' : 'apagado'}</title>${estilo}${fondoPastilla}`),
  );
}

// 5. Favicon e iconos PWA (logo v5): la cara del tren. El favicon es la versión de 16 px (trazos gruesos, sin
//    faceta ni brillo): el cuerpo claro con su contorno se lee sobre pestañas claras y oscuras.
const claro = PALETA_MARCA.claro;
const interior = (svg: string) => svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">${interior(literal(renderToStaticMarkup(<LogoPilas variante="simbolo" alto={16} decorativo />), 'claro'))}</svg>\n`;
const simboloSobreGrafito = (escala: number) => {
  const desplazamiento = 24 - 24 * escala;
  const cara = interior(literal(renderToStaticMarkup(<LogoPilas variante="simbolo" alto={96} decorativo />), 'claro'));
  return `<g transform="translate(${desplazamiento} ${desplazamiento}) scale(${escala})">${cara}</g>`;
};
const icono = (esquinas: number, escala: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><title>${MARCA.nombre}</title><rect width="48" height="48" rx="${esquinas}" fill="${claro.tinta}"/>${simboloSobreGrafito(escala)}</svg>\n`;
const iconoNormal = icono(10.5, 0.8);
const iconoMaskable = icono(0, 0.64); // zona segura: el símbolo cabe en el círculo del 80 %
const iconoApple = icono(0, 0.72);

escribir(join(aqui, 'iconos/favicon.svg'), favicon);
escribir(join(aqui, 'iconos/icono.svg'), iconoNormal);
escribir(join(aqui, 'iconos/icono-maskable.svg'), iconoMaskable);
escribir(join(publico, 'favicon.svg'), favicon);
// icon.svg es el que ya declara el manifiesto («any maskable»): va a sangre para que ningún recorte lo corte.
escribir(join(publico, 'icon.svg'), iconoMaskable);

// 6. Contraste WCAG 2.2: gráficos 3:1 (los adornos no cuentan). Falla si un par no llega.
const canal = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const luminancia = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => canal(parseInt(hex.slice(i, i + 2), 16) / 255));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const razon = (a: string, b: string) => {
  const [x, y] = [luminancia(a), luminancia(b)].sort((m, n) => n - m);
  return (x! + 0.05) / (y! + 0.05);
};
const tunel = PALETA_MARCA.tunel;
/** minimo 0 = adorno: se mide y se publica, pero no lleva información (el estado lo dice la posición del tren). */
const pares: { que: string; frente: string; fondo: string; minimo: number }[] = [
  { que: 'Claro · P sobre el fondo crema', frente: claro.tinta, fondo: claro.fondo, minimo: 3 },
  { que: 'Claro · librea roja sobre el fondo crema', frente: claro.rojo, fondo: claro.fondo, minimo: 3 },
  { que: 'Claro · librea roja sobre superficie blanca', frente: claro.rojo, fondo: '#FFFFFF', minimo: 3 },
  { que: 'Claro · contorno de la mascota sobre el fondo', frente: claro.contorno, fondo: claro.fondo, minimo: 3 },
  { que: 'Claro · ojos sobre el parabrisas', frente: claro.ojos, fondo: claro.vidrio, minimo: 3 },
  { que: 'Claro · insignia de alerta (trazo) sobre su relleno', frente: claro.ambar, fondo: claro.ambarFondo, minimo: 3 },
  { que: 'Claro · insignia de alerta (trazo) sobre el fondo', frente: claro.ambar, fondo: claro.fondo, minimo: 3 },
  { que: 'Claro · visto de éxito sobre su relleno', frente: claro.verde, fondo: claro.verdeFondo, minimo: 3 },
  { que: 'Claro · barras de señal sobre superficie', frente: claro.tinta, fondo: '#FFFFFF', minimo: 3 },
  { que: 'Claro · tren del toggle (contorno) sobre la pastilla', frente: claro.contorno, fondo: '#FFFFFF', minimo: 3 },
  { que: 'Icono · cuerpo de la cara sobre grafito', frente: claro.cuerpo, fondo: claro.tinta, minimo: 3 },
  { que: 'Claro · parabrisas sobre el cuerpo de la cara', frente: claro.vidrio, fondo: claro.cuerpo, minimo: 3 },
  { que: 'Túnel · parabrisas sobre el cuerpo de la cara', frente: tunel.vidrio, fondo: tunel.cuerpo, minimo: 3 },
  { que: 'Icono · librea roja sobre grafito', frente: claro.rojo, fondo: claro.tinta, minimo: 3 },
  { que: 'Túnel · P sobre el fondo', frente: tunel.tinta, fondo: tunel.fondo, minimo: 3 },
  { que: 'Túnel · librea roja sobre el fondo', frente: tunel.rojo, fondo: tunel.fondo, minimo: 3 },
  { que: 'Túnel · librea roja sobre superficie', frente: tunel.rojo, fondo: '#1F2023', minimo: 3 },
  { que: 'Túnel · cuerpo de la mascota sobre el fondo', frente: tunel.cuerpo, fondo: tunel.fondo, minimo: 3 },
  { que: 'Túnel · ojos sobre el parabrisas', frente: tunel.ojos, fondo: tunel.vidrio, minimo: 3 },
  { que: 'Túnel · insignia de alerta sobre su relleno', frente: tunel.ambar, fondo: tunel.ambarFondo, minimo: 3 },
  { que: 'Túnel · visto de éxito sobre su relleno', frente: tunel.verde, fondo: tunel.verdeFondo, minimo: 3 },
  { que: 'Túnel · barras de señal sobre superficie', frente: tunel.tinta, fondo: '#1F2023', minimo: 3 },
  { que: 'Túnel · ventanas encendidas sobre el cuerpo del tren (adorno)', frente: tunel.ventanaEncendida, fondo: tunel.cuerpo, minimo: 0 },
  { que: 'Túnel · tren dentro del túnel: cuerpo sobre la boca (el estado)', frente: tunel.cuerpo, fondo: tunel.boca, minimo: 3 },
  { que: 'Claro · tren fuera del túnel: contorno sobre la pastilla (el estado)', frente: claro.contorno, fondo: superficie.claro.base, minimo: 3 },
  { que: 'Túnel · cuerpo del tren-toggle sobre la pastilla pulsada', frente: tunel.cuerpo, fondo: superficie.tunel.alta, minimo: 3 },
];
const fallos = pares.filter((par) => razon(par.frente, par.fondo) < par.minimo);
const tabla = pares
  .map((par) => `| ${par.que} | \`${par.frente}\` / \`${par.fondo}\` | ${razon(par.frente, par.fondo).toFixed(2).replace('.', ',')}:1 | ${par.minimo ? `${par.minimo}:1` : 'adorno'} |`)
  .join('\n');
escribir(join(aqui, 'contraste.md'), `# Contraste de la marca v3 (generado por construir.tsx)\n\n| Par | Colores | Razón | Mínimo |\n| --- | --- | --- | --- |\n${tabla}\n`);

if (process.argv.includes('--png')) {
  const { chromium } = await import('@playwright/test');
  const navegador = await chromium.launch();
  const pagina = await navegador.newPage();
  for (const [nombre, svg, lado] of [
    ['pilas-icono-192.png', iconoNormal, 192],
    ['pilas-icono-512.png', iconoNormal, 512],
    ['pilas-icono-maskable-512.png', iconoMaskable, 512],
    ['apple-touch-icon.png', iconoApple, 180],
    ['favicon-32.png', favicon, 32],
  ] as const) {
    await pagina.setViewportSize({ width: lado, height: lado });
    await pagina.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${lado}px;height:${lado}px}</style>${svg}`);
    escribir(join(publico, nombre), await pagina.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: lado, height: lado } }));
  }
  await navegador.close();
}

console.log(`${escritos.length} archivos:\n  ${escritos.join('\n  ')}`);
const exigidos = pares.filter((par) => par.minimo > 0).length;
console.log(`Contraste: ${exigidos - fallos.length}/${exigidos} pares exigidos cumplen (más ${pares.length - exigidos} de adorno, medidos).`);
if (fallos.length) {
  console.error(fallos.map((par) => `FALLA ${par.que}: ${razon(par.frente, par.fondo).toFixed(2)}:1 < ${par.minimo}:1`).join('\n'));
  process.exit(1);
}
