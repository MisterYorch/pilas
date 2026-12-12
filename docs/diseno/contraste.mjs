#!/usr/bin/env node
// Mide el contraste WCAG 2 de cada par texto/fondo y control/fondo de docs/diseno/tokens.css, en claro y en
// oscuro (Modo Túnel usa los valores del oscuro). Sale con 1 si algún par falla.
// v4 (TMP-72): chips suaves (texto del estado y tinta sobre su fondo; los bordes de chip son decorativos), activo
// pastel, acción principal, Línea 1 por tema, marca, icono activo (visto del indicador y relleno del progreso) y
// vidrio compuesto sobre el peor contenido. Además vigila la paleta: ningún token puede ser
// ciruela, amarillo chaleco ni un saturado chillón (croma OKLCH alta), salvo el rojo de marca.
// --color-linea y --color-linea-suave son bordes decorativos: los controles se reconocen por su texto o su
// relleno, y los campos de texto llevan --color-linea-control, que sí se mide a 3:1 (WCAG 1.4.11).
// Uso: node docs/diseno/contraste.mjs   (sin dependencias)
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const aqui = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(aqui, "tokens.css"), "utf8");

function bloque(selectorInicio) {
  const i = css.indexOf(selectorInicio);
  if (i < 0) throw new Error(`No encuentro el bloque ${selectorInicio}`);
  const abre = css.indexOf("{", i);
  const cierra = css.indexOf("}", abre);
  const vars = {};
  for (const m of css.slice(abre + 1, cierra).matchAll(/--(color-[\w-]+):\s*(#[0-9a-fA-F]{6})/g)) {
    vars[m[1]] = m[2];
  }
  const vidrio = /--vidrio-fondo:\s*rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)/.exec(css.slice(abre + 1, cierra));
  if (vidrio) vars.vidrio = { rgb: vidrio.slice(1, 4).map(Number), alfa: Number(vidrio[4]) };
  return vars;
}

const temas = {
  claro: bloque(':root,\n[data-tema="claro"]'),
  oscuro: bloque('[data-tema="oscuro"],\n[data-modo="tunel"]'),
};

const canales = (hex) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255);
const lineal = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
function lum(hex) {
  const l = canales(hex).map(lineal);
  return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2];
}
function ratio(a, b) {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
// OKLCH (Björn Ottosson): para vigilar que la paleta siga siendo pastel.
function oklch(hex) {
  const [r, g, b] = canales(hex).map(lineal);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const C = Math.hypot(A, B);
  const H = ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360;
  return { L, C, H };
}

const TEXTO = 4.5;
const UI = 3;
const fondos = ["fondo", "superficie", "superficie-alta"];
const estados = ["conflicto", "bloqueado", "aprobado", "pendiente"];
const pares = [];
for (const f of fondos) {
  pares.push(["tinta", f, TEXTO], ["tinta-suave", f, TEXTO], ["tinta-tenue", f, TEXTO], ["acento-texto", f, TEXTO]);
  for (const e of estados) pares.push([e, f, TEXTO]);
  pares.push(["linea-control", f, UI], ["foco", f, UI], ["via", f, UI], ["ahora", f, UI], ["linea-1", f, UI], ["acento-borde", f, UI]);
}
for (const f of ["fondo", "superficie"]) pares.push(["marca", f, UI]);
// Acción principal y alias del acento
pares.push(["sobre-principal", "principal", TEXTO], ["sobre-principal", "principal-hover", TEXTO]);
pares.push(["sobre-acento", "acento", TEXTO], ["sobre-acento", "acento-hover", TEXTO]);
pares.push(["principal", "fondo", UI], ["principal", "superficie", UI]);
// Activo pastel: texto e icono sobre su fondo; el texto sin elegir y el foco sobre el carril
pares.push(["activo-texto", "activo-fondo", TEXTO], ["activo-icono", "activo-fondo", UI], ["foco", "activo-fondo", UI]);
pares.push(["activo-icono", "superficie", UI], ["activo-icono", "superficie-hundida", UI], ["activo-icono", "fondo", UI]);
pares.push(["tinta", "superficie-hundida", TEXTO], ["tinta-suave", "superficie-hundida", TEXTO], ["foco", "superficie-hundida", UI]);
// Chips suaves: texto del estado y tinta sobre el fondo del estado
for (const e of estados) pares.push([e, `${e}-fondo`, TEXTO], ["tinta", `${e}-fondo`, TEXTO], ["tinta-suave", `${e}-fondo`, TEXTO]);

// Vidrio: color del vidrio compuesto (alfa) sobre lo que pase por debajo; el desenfoque solo promedia,
// así que el peor caso es el contenido más contrario al texto.
const bajoVidrio = ["fondo", "superficie", "superficie-alta", "tinta", "principal", "conflicto-fondo", "bloqueado", "linea-1"];
function componer({ rgb, alfa }, hexDebajo) {
  const debajo = [1, 3, 5].map((k) => parseInt(hexDebajo.slice(k, k + 2), 16));
  return "#" + rgb.map((c, i) => Math.round(alfa * c + (1 - alfa) * debajo[i]).toString(16).padStart(2, "0")).join("");
}

// Paleta pastel: nada de ciruela (morado oscuro saturado), amarillo chaleco (amarillo vivo y claro) ni croma alta.
const CROMA_MAX = 0.17;
function vigilarPaleta(tema, v) {
  const problemas = [];
  for (const [nombre, hex] of Object.entries(v)) {
    if (typeof hex !== "string" || nombre === "color-marca") continue;
    const { L, C, H } = oklch(hex);
    if (C > CROMA_MAX) problemas.push(`${nombre} ${hex}: croma ${C.toFixed(3)} > ${CROMA_MAX} (chillón)`);
    if (C > 0.06 && (H >= 300 || H < 15) && L < 0.6) problemas.push(`${nombre} ${hex}: ciruela (H ${H.toFixed(0)}°, L ${L.toFixed(2)})`);
    if (C > 0.11 && H >= 85 && H < 112 && L > 0.7) problemas.push(`${nombre} ${hex}: amarillo chaleco (H ${H.toFixed(0)}°)`);
  }
  for (const p of problemas) console.log(`| paleta ${tema} | ${p} | FALLA |`);
  return problemas.length;
}

let fallos = 0;
let medidos = 0;
for (const [tema, v] of Object.entries(temas)) {
  console.log(`\n## Tema ${tema}${tema === "oscuro" ? " (y Modo Túnel)" : ""}`);
  console.log("| Primer plano | Fondo | Ratio | Mínimo | Resultado |\n| --- | --- | --- | --- | --- |");
  for (const [fg, bg, min] of pares) {
    const a = v[`color-${fg}`];
    const b = v[`color-${bg}`];
    if (!a || !b) throw new Error(`Falta --color-${!a ? fg : bg} en ${tema}`);
    const r = ratio(a, b);
    const ok = r >= min;
    medidos++;
    if (!ok) fallos++;
    console.log(`| ${fg} ${a} | ${bg} ${b} | ${r.toFixed(2)}:1 | ${min}:1 | ${ok ? "pasa" : "FALLA"} |`);
  }
  if (!v.vidrio) throw new Error(`Falta --vidrio-fondo en ${tema}`);
  for (const debajo of bajoVidrio) {
    const compuesto = componer(v.vidrio, v[`color-${debajo}`]);
    for (const [fg, min] of [["tinta", TEXTO], ["tinta-suave", TEXTO], ["foco", UI], ["activo-icono", UI]]) {
      const a = v[`color-${fg}`];
      const r = ratio(a, compuesto);
      const ok = r >= min;
      medidos++;
      if (!ok) fallos++;
      console.log(`| ${fg} ${a} | vidrio sobre ${debajo} ${compuesto} | ${r.toFixed(2)}:1 | ${min}:1 | ${ok ? "pasa" : "FALLA"} |`);
    }
  }
  fallos += vigilarPaleta(tema, v);
}
console.log(`\nPares medidos: ${medidos}. Fallos: ${fallos}`);
process.exit(fallos ? 1 : 0);
