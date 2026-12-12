#!/usr/bin/env node
// Construye los iconos de «Ventana Segura» (TMP-32): normaliza los SVG de Streamline Core Line (free,
// CC BY 4.0) y dibuja los propios en la misma rejilla de 14 px con trazo 1, extremos y uniones redondeados.
// Salida en esta carpeta: un <id>.svg por concepto, sprite.svg (símbolos i-<id>) y catalogo.json.
// Uso: node docs/diseno/iconos/construir.mjs <carpeta-originales>
//   La carpeta guarda los SVG originales por nombre de archivo (p. ej. warning-triangle.svg).
//   Si falta alguno, se descarga del repositorio oficial de Streamline en el commit fijado abajo.
// Sin dependencias. Licencia y atribución: docs/diseno/iconos/LICENCIA.md.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const aqui = dirname(fileURLToPath(import.meta.url));
const originales = process.argv[2];
if (!originales) {
  console.error("Uso: node docs/diseno/iconos/construir.mjs <carpeta-originales>");
  process.exit(2);
}

const REPO = "https://raw.githubusercontent.com/webalys-hq/streamline-vectors";
const COMMIT = "52d750c9ce051e51cb181b7a78932120c48541d0"; // main del 2025-05-26

const SL = "Streamline Core Line (free) · https://streamlinehq.com · CC BY 4.0";
const PROPIO = "Propio de Ventana Segura, dibujado en la rejilla de Streamline Core (14 px, trazo 1)";

// Contorno del octágono y de la hoja: copiados de warning-octagon y new-file (Core Line) para las adaptaciones.
const OCTAGONO =
  "M9.79289 13.2071c-0.18753 0.1875 -0.44189 0.2929 -0.7071 0.2929H4.91421c-0.26521 0 -0.51957 -0.1054 -0.7071 -0.2929L0.792893 9.79289C0.605357 9.60536 0.5 9.351 0.5 9.08579V4.91421c0 -0.26521 0.105357 -0.51957 0.292893 -0.7071L4.20711 0.792893C4.39464 0.605357 4.649 0.5 4.91421 0.5h4.17158c0.26521 0 0.51957 0.105357 0.7071 0.292893L13.2071 4.20711c0.1875 0.18753 0.2929 0.44189 0.2929 0.7071v4.17158c0 0.26521 -0.1054 0.51957 -0.2929 0.7071L9.79289 13.2071Z";
const HOJA =
  "M12.5 12.5c0 0.2652 -0.1054 0.5196 -0.2929 0.7071s-0.4419 0.2929 -0.7071 0.2929h-9c-0.26522 0 -0.51957 -0.1054 -0.70711 -0.2929C1.60536 13.0196 1.5 12.7652 1.5 12.5v-11c0 -0.26522 0.10536 -0.51957 0.29289 -0.707107C1.98043 0.605357 2.23478 0.5 2.5 0.5H9L12.5 4v8.5Z";

// id, nombre visible, origen. «sl» = archivo de Core Line; «adaptado» = parte de Core Line + trazos propios; «propio» = dibujo nuestro.
const ICONOS = [
  { id: "zona", nombre: "Zona", sl: "map-travel/location-pin-3" },
  { id: "interestacion", nombre: "Interestación", propio: '<circle cx="3" cy="3" r="2.5"/><circle cx="11" cy="11" r="2.5"/><path d="M4.76777 4.76777 9.23223 9.23223"/>' },
  { id: "pozo", nombre: "Pozo", sl: "map-travel/ladder" },
  { id: "tren", nombre: "Tren", propio: '<path d="M3.5 0.5h7a2 2 0 0 1 2 2v6a2 2 0 0 1 -2 2h-7a2 2 0 0 1 -2 -2v-6a2 2 0 0 1 2 -2Z"/><path d="M4 2.5h6c0.27614 0 0.5 0.22386 0.5 0.5v2.5c0 0.27614 -0.22386 0.5 -0.5 0.5H4c-0.27614 0 -0.5 -0.22386 -0.5 -0.5V3c0 -0.27614 0.22386 -0.5 0.5 -0.5Z"/><path d="M4.5 8.25h0.01M9.5 8.25h0.01"/><path d="M4.5 10.5 3 13.5M9.5 10.5l1.5 3"/>' },
  { id: "energia", nombre: "Energía", sl: "images-photography/flash-1" },
  { id: "corte-traccion", nombre: "Corte de tracción", sl: "images-photography/flash-off" },
  { id: "senal", nombre: "Señal", propio: '<path d="M7 0.5c1.38071 0 2.5 1.11929 2.5 2.5v4c0 1.38071 -1.11929 2.5 -2.5 2.5S4.5 8.38071 4.5 7V3c0 -1.38071 1.11929 -2.5 2.5 -2.5Z"/><circle cx="7" cy="3.1" r="1.1"/><circle cx="7" cy="6.9" r="1.1"/><path d="M7 9.5v4M4.5 13.5h5"/>' },
  { id: "bomba", nombre: "Bomba", propio: '<circle cx="6.5" cy="8" r="5.5"/><path d="M6.5 2.5h7M13.5 1v3"/><path d="M6.5 5.75c0 0 -2 2.2 -2 3.5c0 1.10457 0.89543 2 2 2s2 -0.89543 2 -2c0 -1.3 -2 -3.5 -2 -3.5Z"/>' },
  { id: "ventilacion", nombre: "Ventilación", sl: "interface-essential/wind-flow-1" },
  { id: "pci", nombre: "PCI (extintor)", sl: "map-travel/fire-extinguisher-sign" },
  { id: "puerta-emergencia", nombre: "Puerta de emergencia", sl: "map-travel/emergency-exit" },
  { id: "conflicto", nombre: "Conflicto", sl: "interface-essential/warning-triangle", estado: true },
  { id: "hallazgo", nombre: "Hallazgo", sl: "interface-essential/search-visual" },
  { id: "critico", nombre: "Crítico", sl: "interface-essential/warning-octagon" },
  { id: "evidencia", nombre: "Evidencia (foto)", sl: "images-photography/camera-1" },
  { id: "qr", nombre: "QR", sl: "money-shopping/qr-code" },
  { id: "sin-red", nombre: "Sin red", sl: "computer-devices/wifi-disabled" },
  { id: "en-cola", nombre: "En cola", sl: "mail/inbox-tray-1" },
  { id: "sincronizado", nombre: "Sincronizado", sl: "programming/cloud-check" },
  { id: "entregar", nombre: "Entregar", sl: "interface-essential/upload-box-1" },
  { id: "recibir", nombre: "Recibir", sl: "interface-essential/download-box-1" },
  { id: "verificar", nombre: "Verificar", sl: "interface-essential/shield-check" },
  { id: "aprobar", nombre: "Aprobar", sl: "interface-essential/user-check-validate" },
  { id: "bloqueado", nombre: "Bloqueado", adaptado: "interface-essential/warning-octagon", cuerpo: `<path d="${OCTAGONO}"/><path d="M4 7h6"/>`, cambio: "exclamación sustituida por una barra", estado: true },
  { id: "exportar", nombre: "Exportar", sl: "interface-essential/download-file" },
  { id: "excel", nombre: "Excel", adaptado: "interface-essential/new-file", cuerpo: `<path d="${HOJA}"/><path d="M8.5 0.5v4h4"/><path d="M4 6.5h6v5H4Z"/><path d="M4 9h6M7 6.5v5"/>`, cambio: "rejilla de tabla añadida" },
  { id: "filtro", nombre: "Filtro", sl: "interface-essential/filter-2" },
  { id: "rol", nombre: "Rol", sl: "interface-essential/user-identifier-card" },
  { id: "aprobado", nombre: "Aprobado", propio: '<circle cx="7" cy="7" r="6.5"/><path d="M4 7.25 6 9.25 10 4.75"/>', estado: true },
  { id: "pendiente", nombre: "Pendiente", propio: '<circle cx="7" cy="7" r="6.5" pathLength="40" stroke-dasharray="2.5 1.5"/><path d="M7 3.75V7l2.25 1.5"/>', estado: true },
  { id: "sincronizando", nombre: "Sincronizando", sl: "programming/cloud-refresh" },
  { id: "traspaso", nombre: "Traspaso", sl: "money-shopping/business-handshake" },
  { id: "editar", nombre: "Editar", sl: "interface-essential/pencil" },
  { id: "telefono", nombre: "Guardado en el teléfono", sl: "phone/phone-mobile-phone" },
  { id: "hora", nombre: "Hora", sl: "interface-essential/circle-clock" },
  { id: "checklist", nombre: "Checklist", sl: "work-education/task-list" },
  { id: "herramienta", nombre: "Mantenimiento", sl: "interface-essential/wrench" },
  { id: "atras", nombre: "Atrás", propio: '<path d="M13 7H1.5M6.5 2 1.5 7l5 5"/>' },
  { id: "siguiente", nombre: "Siguiente", propio: '<path d="M1 7h11.5M7.5 2l5 5 -5 5"/>' },
];

async function original(ruta) {
  const archivo = join(originales, ruta.split("/").pop() + ".svg");
  if (!existsSync(archivo)) {
    const url = `${REPO}/${COMMIT}/core/line/${ruta}.svg`;
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url} respondió ${r.status}`);
    mkdirSync(originales, { recursive: true });
    writeFileSync(archivo, await r.text());
  }
  return readFileSync(archivo, "utf8");
}

// Deja solo las formas: sin <desc>, <g>, ids ni atributos de trazo (el color y el grosor los pone el contenedor).
function cuerpoDe(svg) {
  const dentro = svg.replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
  return dentro
    .replace(/<desc>[\s\S]*?<\/desc>/g, "")
    .replace(/<\/?g[^>]*>/g, "")
    .replace(/\s(id|stroke|stroke-width|stroke-linecap|stroke-linejoin)="[^"]*"/g, "")
    .replace(/><\/path>/g, "/>")
    .replace(/>\s+</g, "><")
    .trim();
}

const RAIZ = 'xmlns="http://www.w3.org/2000/svg" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"';

const catalogo = [];
const simbolos = [];
for (const icono of ICONOS) {
  let cuerpo, origen, licencia, cambios;
  if (icono.sl) {
    cuerpo = cuerpoDe(await original(icono.sl));
    origen = `core/line/${icono.sl}.svg`;
    licencia = "CC BY 4.0";
    cambios = "trazo a currentColor; sin ids, grupos ni atributos de trazo por forma";
  } else if (icono.adaptado) {
    await original(icono.adaptado); // fija el original en la carpeta como evidencia de la adaptación
    cuerpo = icono.cuerpo;
    origen = `core/line/${icono.adaptado}.svg`;
    licencia = "CC BY 4.0 (adaptación)";
    cambios = icono.cambio;
  } else {
    cuerpo = icono.propio;
    origen = "propio";
    licencia = "propio";
    cambios = "";
  }
  const desc = icono.propio ? `${icono.nombre} · ${PROPIO}` : `${icono.nombre} · ${SL} · modificado: ${cambios}`;
  writeFileSync(join(aqui, `${icono.id}.svg`), `<svg ${RAIZ}><desc>${desc}</desc>${cuerpo}</svg>\n`);
  simbolos.push(`  <symbol id="i-${icono.id}" viewBox="0 0 14 14">${cuerpo}</symbol>`);
  catalogo.push({ id: icono.id, nombre: icono.nombre, origen, licencia, cambios, estado: Boolean(icono.estado) });
}

writeFileSync(
  join(aqui, "sprite.svg"),
  `<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" style="display:none">\n` +
    `  <!-- Streamline Core Line (free) de Streamline, https://streamlinehq.com, CC BY 4.0: https://creativecommons.org/licenses/by/4.0/ . Modificados; ver LICENCIA.md. -->\n` +
    simbolos.join("\n") +
    `\n</svg>\n`,
);
writeFileSync(join(aqui, "catalogo.json"), JSON.stringify(catalogo, null, 2) + "\n");

// Si existe muestra.html (artifact «CompuFest · Iconos y botones»), le inyecta el sprite y el catálogo.
const muestra = join(aqui, "muestra.html");
if (existsSync(muestra)) {
  const sprite = readFileSync(join(aqui, "sprite.svg"), "utf8").trim();
  const etiqueta = (c) => (c.licencia === "propio" ? ["propio", "propio"] : c.licencia.includes("adapt") ? ["adaptado", "adaptado"] : ["Streamline", "sl"]);
  const lista =
    '<ul class="catalogo">\n' +
    catalogo
      .map((c) => {
        const [texto, clase] = etiqueta(c);
        return `          <li><svg class="icono" aria-hidden="true"><use href="#i-${c.id}"/></svg><span>${c.nombre}</span><small class="${clase}">${texto}</small></li>`;
      })
      .join("\n") +
    "\n        </ul>";
  const html = readFileSync(muestra, "utf8")
    .replace(/<!-- sprite:inicio -->[\s\S]*?<!-- sprite:fin -->/, `<!-- sprite:inicio -->\n${sprite}\n<!-- sprite:fin -->`)
    .replace(/<!-- catalogo:inicio -->[\s\S]*?<!-- catalogo:fin -->/g, `<!-- catalogo:inicio -->\n        ${lista}\n        <!-- catalogo:fin -->`);
  writeFileSync(muestra, html);
}

const n = (l) => catalogo.filter((c) => c.licencia.startsWith(l)).length;
console.log(`${catalogo.length} iconos: ${n("CC BY 4.0")} de Streamline Core Line (${n("CC BY 4.0 (")} adaptados), ${n("propio")} propios.`);
