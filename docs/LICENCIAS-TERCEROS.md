# Licencias de terceros de Pilas

Inventario del 10 de diciembre de 2026 para el Track 3 de CompuFest.

## Avisos de licencia

- **`buffers@0.1.1` · sin licencia declarada en npm.** Llega por `exceljs → unzipper → binary → buffers`. El autor añadió MIT/X11 al repositorio de origen después de publicar el paquete. El `index.js` instalado coincide byte por byte con el de ese commit. Conservamos la marca de revisión por la ausencia de declaración en el paquete publicado. [Ficha npm](https://www.npmjs.com/package/buffers/v/0.1.1) · [Commit de James Halliday](https://github.com/bitpay/node-buffers/commit/1b745ee35d33eb166e15ef1866073a07c6d7de87).
- **`jszip@3.10.2` · licencia dual MIT o GPL-3.0-or-later.** El proyecto permite escoger MIT. El árbol npm inventariado carece de paquetes que declaren GPL o AGPL como única opción. [Licencia de JSZip 3.10.2](https://github.com/Stuk/jszip/blob/v3.10.2/LICENSE.markdown).
- **Binarios libvips de Sharp · LGPL-3.0-or-later.** Las variantes Linux x64 glibc y musl empaquetan libvips 8.17.3 y otras bibliotecas, entre ellas componentes LGPL y MPL. Si se redistribuyen los binarios, hay que verificar los avisos, las fuentes correspondientes y las condiciones de sustitución o reenlace aplicables. [Avisos de glibc](https://www.npmjs.com/package/@img/sharp-libvips-linux-x64/v/1.2.4) · [Avisos de musl](https://www.npmjs.com/package/@img/sharp-libvips-linuxmusl-x64/v/1.2.4).
- **`Xenova/multilingual-e5-small` · licencia propia sin declarar.** El origen del modelo está identificado como MIT. La licencia del archivo ONNX se infiere de ese origen y queda pendiente de confirmación explícita para la conversión. [Ficha de la revisión ONNX](https://huggingface.co/Xenova/multilingual-e5-small/tree/761b726dd34fb83930e26aab4e9ac3899aa1fa78) · [Ficha del modelo original](https://huggingface.co/intfloat/multilingual-e5-small).

## Tipografías, iconos, modelo y otros activos

| Activo | Versión o revisión | Licencia y uso | Fuente |
| --- | --- | --- | --- |
| Geist Variable y Geist Mono Variable | Fontsource 5.3.1 | SIL Open Font License 1.1 (OFL-1.1). Subconjuntos latinos WOFF2 incluidos en la PWA. | [Geist de Vercel](https://github.com/vercel/geist-font) · [CSS de las fuentes](../apps/web/src/carcasa/fuentes.css) |
| Newsreader Variable | Fontsource 5.3.1 | OFL-1.1. Sigue en la PWA como tipografía de titulares con eje óptico. | [Newsreader de Production Type](https://github.com/productiontype/Newsreader) · [CSS de las fuentes](../apps/web/src/carcasa/fuentes.css) |
| Atkinson Hyperlegible Next, Atkinson Hyperlegible Mono y Barlow Condensed | Next en npm 5.3.1. Maquetas y diapositivas mediante Google Fonts, sin versión fijada. | OFL-1.1. La hoja de fuentes de la PWA carga Geist, Geist Mono y Newsreader. | [Next](https://github.com/googlefonts/atkinson-hyperlegible-next) · [OFL de Mono](https://raw.githubusercontent.com/google/fonts/main/ofl/atkinsonhyperlegiblemono/OFL.txt) · [OFL de Barlow Condensed](https://raw.githubusercontent.com/google/fonts/main/ofl/barlowcondensed/OFL.txt) |
| Streamline Core Line (free) | `52d750c` | CC BY 4.0. 31 iconos con cambios de color y normalización SVG. «Bloqueado» y «Excel» tienen trazos adaptados. | [Free icons from Streamline](https://streamlinehq.com) · [Licencia CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) · [Licencia de Core](https://github.com/webalys-hq/streamline-vectors/blob/52d750c9ce051e51cb181b7a78932120c48541d0/core/README.md) · [Ficha de atribución](diseno/iconos/LICENCIA.md) |
| Lucide, Phosphor y Tabler | 1.89.0, 2.1.1 y 3.56.0, respectivamente | Lucide ISC (iconos procedentes de Feather bajo MIT), Phosphor MIT y Tabler MIT. Figuran en la muestra comparativa de diseño. | [Lucide](https://lucide.dev/license) · [Phosphor](https://github.com/phosphor-icons/core/blob/main/LICENSE) · [Tabler](https://github.com/tabler/tabler-icons/blob/main/LICENSE) · [Muestra](diseno/iconos/muestra.html) |
| @phosphor-icons/react | 2.1.10 | MIT. Iconos del tablero de trabajos (Lista, Tablero, Línea, secciones, menús y ficha), importados icono a icono. Conservar el aviso de copyright y la licencia al redistribuir. | [Licencia](https://github.com/phosphor-icons/react/blob/v2.1.10/LICENSE) |
| `Xenova/multilingual-e5-small` | `761b726dd34fb83930e26aab4e9ac3899aa1fa78`, ONNX cuantizado q8 | **Revisar.** Conversión del modelo de intfloat. Se descarga por separado y se ejecuta localmente. | [Ficha en Hugging Face](https://huggingface.co/Xenova/multilingual-e5-small/tree/761b726dd34fb83930e26aab4e9ac3899aa1fa78) · [ADR de búsqueda](adr/0007-busqueda-semantica-local.md) |
| `intfloat/multilingual-e5-small` | `614241f622f53c4eeff9890bdc4f31cfecc418b3` (ficha consultada) | MIT, declarado por el publicador. Modelo base, atribuido a Liang Wang y coautores. | [Ficha en Hugging Face](https://huggingface.co/intfloat/multilingual-e5-small/tree/614241f622f53c4eeff9890bdc4f31cfecc418b3) |
| ExcelJS | 4.4.0 | MIT. Dependencia npm para leer y exportar libros `.xlsx`. Figura también en la tabla de producción. | [Licencia de ExcelJS 4.4.0](https://github.com/exceljs/exceljs/blob/v4.4.0/LICENSE) |
| jsQR y uqr (relevo QR) | 1.4.0 y 0.1.3 | jsQR: Apache-2.0, decodificador QR en JavaScript sin dependencias; el paquete no trae archivo NOTICE. uqr: MIT, codificador basado en el generador de Project Nayuki. Ambos van empaquetados en la PWA y funcionan sin red en `/relevo` (TMP-128). Conservar LICENSE de cada uno al redistribuir. | [Licencia de jsQR 1.4.0](https://github.com/cozmo/jsQR/blob/1.4.0/LICENSE) · [Licencia de uqr 0.1.3](https://github.com/unjs/uqr/blob/v0.1.3/LICENSE) |
| SQLite | 3.54.1 | Dominio público. Motor nativo incluido en `better-sqlite3@13.2.0`, cuyo wrapper es MIT. | [Declaración de SQLite](https://sqlite.org/copyright.html) |
| ONNX Runtime | Node 1.21.0 y Web 1.22.0-dev.20250409-89f8206ba4 | MIT para el runtime. Los binarios incluyen componentes con avisos propios. | [Avisos de ONNX Runtime 1.21.0](https://github.com/microsoft/onnxruntime/blob/v1.21.0/ThirdPartyNotices.txt) |
| Workbox | 7.4.1 | MIT. `workbox-precaching` y `workbox-routing` son dependencias de desarrollo que ya estaban en el lockfile. Se declaran directamente para compilar la precaché y la navegación sin red en el service worker de Pilas. | [Licencia de Workbox 7.4.1](https://github.com/GoogleChrome/workbox/blob/v7.4.1/LICENSE) · [Configuración Vite](../apps/web/vite.config.ts) |
| mkcert y openpyxl | 1.4.4 y 3.1.5 | BSD-3-Clause y MIT, respectivamente. Herramientas para HTTPS de la demo y generación de fixtures sintéticos. | [Licencia de mkcert 1.4.4](https://github.com/FiloSottile/mkcert/blob/v1.4.4/LICENSE) · [Ficha de openpyxl 3.1.5](https://pypi.org/project/openpyxl/3.1.5/) |
| Skills de Jakub Krehel | `60bf140e43c98b248e6594487384ec967e89d98a` | MIT. Documentación de desarrollo incluida en el repositorio. | [Licencia incorporada](../.agents/skills/LICENSE-jakubkrehel-skills) · [Origen de las skills](../.agents/skills/SOURCES.md) |
| Playwright (`@playwright/test`) | 1.65.2 (lockfile de CompuFest) | Apache-2.0. Dependencia de pruebas existente, reutilizada por la pasada móvil. Chromium y WebKit se instalan aparte. | [Licencia](https://github.com/microsoft/playwright/blob/main/LICENSE) |
| mobile-agent-testers | `c4401fe44c791928b3e5e9f5fa5432756e27665e` | MIT, © 2026 Pierre Raffalli. Referencia de la auditoría externa. | [Licencia](https://github.com/pierridotite/mobile-agent-testers/blob/c4401fe44c791928b3e5e9f5fa5432756e27665e/LICENSE) |

El sprite también incorpora [ocho iconos propios del equipo](diseno/iconos/LICENCIA.md). Los dos JPEG de `apps/api/test/entrega/` pertenecen a un recorrido sintético de pruebas. **Procedencia por confirmar**: el historial del repositorio registra su incorporación, sin identificar la autoría o licencia de las imágenes.

## Dependencias npm de producción

La tabla contiene 255 pares paquete y versión del árbol instalado en Linux x64 desde [el lockfile](../package-lock.json). Incluye dependencias directas, transitivas y los opcionales instalados. Los workspaces en **negrita** declaran el paquete directamente. `@compufest/dominio` es un workspace del equipo y sus dependencias aparecen en el inventario. Las variantes opcionales ausentes pueden cambiar al instalar en otra plataforma.

Para regenerar la tabla, ejecuta `node scripts/licencias.mjs` después de `npm ci`. El script consulta el árbol npm en modo sin conexión y lee la licencia declarada en el `package.json` instalado de cada paquete. Conserva los archivos de licencia y los avisos originales al redistribuir los componentes.

| Paquete | Versión | Licencia declarada | Workspaces | URL |
| --- | --- | --- | --- | --- |
| `@fast-csv/format` | 4.3.5 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/@fast-csv/format/v/4.3.5) |
| `@fast-csv/parse` | 4.3.6 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/@fast-csv/parse/v/4.3.6) |
| `@fontsource-variable/geist` | 5.3.1 | OFL-1.1 | **apps/web** | [npm](https://www.npmjs.com/package/@fontsource-variable/geist/v/5.3.1) |
| `@fontsource-variable/geist-mono` | 5.3.1 | OFL-1.1 | **apps/web** | [npm](https://www.npmjs.com/package/@fontsource-variable/geist-mono/v/5.3.1) |
| `@fontsource-variable/newsreader` | 5.3.1 | OFL-1.1 | **apps/web** | [npm](https://www.npmjs.com/package/@fontsource-variable/newsreader/v/5.3.1) |
| `@fontsource/atkinson-hyperlegible-next` | 5.3.1 | OFL-1.1 | **apps/web** | [npm](https://www.npmjs.com/package/@fontsource/atkinson-hyperlegible-next/v/5.3.1) |
| `@hono/node-server` | 2.1.11 | MIT | **apps/api** | [npm](https://www.npmjs.com/package/@hono/node-server/v/2.1.11) |
| `@huggingface/jinja` | 0.5.13 | MIT | apps/api | [npm](https://www.npmjs.com/package/@huggingface/jinja/v/0.5.13) |
| `@huggingface/transformers` | 3.8.1 | Apache-2.0 | **apps/api** | [npm](https://www.npmjs.com/package/@huggingface/transformers/v/3.8.1) |
| `@img/colour` | 1.1.0 | MIT | apps/api | [npm](https://www.npmjs.com/package/@img/colour/v/1.1.0) |
| `@img/sharp-libvips-linux-x64` | 1.2.4 | LGPL-3.0-or-later · **Revisar** | apps/api | [npm](https://www.npmjs.com/package/@img/sharp-libvips-linux-x64/v/1.2.4) |
| `@img/sharp-libvips-linuxmusl-x64` | 1.2.4 | LGPL-3.0-or-later · **Revisar** | apps/api | [npm](https://www.npmjs.com/package/@img/sharp-libvips-linuxmusl-x64/v/1.2.4) |
| `@img/sharp-linux-x64` | 0.34.5 | Apache-2.0 | apps/api | [npm](https://www.npmjs.com/package/@img/sharp-linux-x64/v/0.34.5) |
| `@img/sharp-linuxmusl-x64` | 0.34.5 | Apache-2.0 | apps/api | [npm](https://www.npmjs.com/package/@img/sharp-linuxmusl-x64/v/0.34.5) |
| `@isaacs/fs-minipass` | 4.0.1 | ISC | apps/api | [npm](https://www.npmjs.com/package/@isaacs/fs-minipass/v/4.0.1) |
| `@phosphor-icons/react` | 2.1.10 | MIT | **apps/web** | [npm](https://www.npmjs.com/package/@phosphor-icons/react/v/2.1.10) |
| `@protobufjs/aspromise` | 1.1.2 | BSD-3-Clause | apps/api | [npm](https://www.npmjs.com/package/@protobufjs/aspromise/v/1.1.2) |
| `@protobufjs/base64` | 1.1.2 | BSD-3-Clause | apps/api | [npm](https://www.npmjs.com/package/@protobufjs/base64/v/1.1.2) |
| `@protobufjs/codegen` | 2.0.5 | BSD-3-Clause | apps/api | [npm](https://www.npmjs.com/package/@protobufjs/codegen/v/2.0.5) |
| `@protobufjs/eventemitter` | 1.1.1 | BSD-3-Clause | apps/api | [npm](https://www.npmjs.com/package/@protobufjs/eventemitter/v/1.1.1) |
| `@protobufjs/fetch` | 1.1.1 | BSD-3-Clause | apps/api | [npm](https://www.npmjs.com/package/@protobufjs/fetch/v/1.1.1) |
| `@protobufjs/float` | 1.0.2 | BSD-3-Clause | apps/api | [npm](https://www.npmjs.com/package/@protobufjs/float/v/1.0.2) |
| `@protobufjs/path` | 1.1.2 | BSD-3-Clause | apps/api | [npm](https://www.npmjs.com/package/@protobufjs/path/v/1.1.2) |
| `@protobufjs/pool` | 1.1.0 | BSD-3-Clause | apps/api | [npm](https://www.npmjs.com/package/@protobufjs/pool/v/1.1.0) |
| `@protobufjs/utf8` | 1.1.2 | BSD-3-Clause | apps/api | [npm](https://www.npmjs.com/package/@protobufjs/utf8/v/1.1.2) |
| `@types/node` | 14.18.63 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/@types/node/v/14.18.63) |
| `@types/node` | 22.20.7 | MIT | apps/api | [npm](https://www.npmjs.com/package/@types/node/v/22.20.7) |
| `@types/react` | 19.3.3 | MIT | apps/web | [npm](https://www.npmjs.com/package/@types/react/v/19.3.3) |
| `@ui-sdk/core` | 0.1.0-beta.24 | Apache-2.0 | **apps/web** | [npm](https://www.npmjs.com/package/@ui-sdk/core/v/0.1.0-beta.24) |
| `@ui-sdk/react` | 0.1.0-beta.24 | Apache-2.0 | **apps/web** | [npm](https://www.npmjs.com/package/@ui-sdk/react/v/0.1.0-beta.24) |
| `archiver` | 5.3.2 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/archiver/v/5.3.2) |
| `archiver-utils` | 2.1.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/archiver-utils/v/2.1.0) |
| `archiver-utils` | 3.0.4 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/archiver-utils/v/3.0.4) |
| `array-buffer-byte-length` | 1.0.2 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/array-buffer-byte-length/v/1.0.2) |
| `arraybuffer.prototype.slice` | 1.0.4 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/arraybuffer.prototype.slice/v/1.0.4) |
| `async` | 3.2.6 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/async/v/3.2.6) |
| `async-function` | 1.0.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/async-function/v/1.0.0) |
| `available-typed-arrays` | 1.0.7 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/available-typed-arrays/v/1.0.7) |
| `balanced-match` | 1.0.2 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/balanced-match/v/1.0.2) |
| `base64-js` | 1.5.1 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/base64-js/v/1.5.1) |
| `better-sqlite3` | 13.2.0 | MIT | **apps/api** | [npm](https://www.npmjs.com/package/better-sqlite3/v/13.2.0) |
| `big-integer` | 1.6.52 | Unlicense | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/big-integer/v/1.6.52) |
| `binary` | 0.3.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/binary/v/0.3.0) |
| `bl` | 4.1.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/bl/v/4.1.0) |
| `bluebird` | 3.4.7 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/bluebird/v/3.4.7) |
| `boolean` | 3.2.0 | MIT | apps/api | [npm](https://www.npmjs.com/package/boolean/v/3.2.0) |
| `brace-expansion` | 1.1.22 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/brace-expansion/v/1.1.22) |
| `brace-expansion` | 2.1.8 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/brace-expansion/v/2.1.8) |
| `buffer` | 5.7.1 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/buffer/v/5.7.1) |
| `buffer-crc32` | 0.2.13 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/buffer-crc32/v/0.2.13) |
| `buffer-indexof-polyfill` | 1.0.2 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/buffer-indexof-polyfill/v/1.0.2) |
| `buffers` | 0.1.1 | **Revisar: sin licencia declarada** | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/buffers/v/0.1.1) |
| `call-bind` | 1.0.9 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/call-bind/v/1.0.9) |
| `call-bind-apply-helpers` | 1.0.2 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/call-bind-apply-helpers/v/1.0.2) |
| `call-bound` | 1.0.4 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/call-bound/v/1.0.4) |
| `chainsaw` | 0.1.0 | MIT/X11 | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/chainsaw/v/0.1.0) |
| `chownr` | 3.0.0 | BlueOak-1.0.0 | apps/api | [npm](https://www.npmjs.com/package/chownr/v/3.0.0) |
| `compress-commons` | 4.1.2 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/compress-commons/v/4.1.2) |
| `concat-map` | 0.0.1 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/concat-map/v/0.0.1) |
| `cookie` | 1.1.1 | MIT | apps/web | [npm](https://www.npmjs.com/package/cookie/v/1.1.1) |
| `core-util-is` | 1.0.3 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/core-util-is/v/1.0.3) |
| `crc-32` | 1.2.2 | Apache-2.0 | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/crc-32/v/1.2.2) |
| `crc32-stream` | 4.0.3 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/crc32-stream/v/4.0.3) |
| `csstype` | 3.2.4 | MIT | apps/web | [npm](https://www.npmjs.com/package/csstype/v/3.2.4) |
| `data-view-buffer` | 1.0.2 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/data-view-buffer/v/1.0.2) |
| `data-view-byte-length` | 1.0.2 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/data-view-byte-length/v/1.0.2) |
| `data-view-byte-offset` | 1.0.1 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/data-view-byte-offset/v/1.0.1) |
| `dayjs` | 1.11.23 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/dayjs/v/1.11.23) |
| `define-data-property` | 1.1.4 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/define-data-property/v/1.1.4) |
| `define-properties` | 1.2.1 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/define-properties/v/1.2.1) |
| `detect-libc` | 2.1.2 | Apache-2.0 | apps/api | [npm](https://www.npmjs.com/package/detect-libc/v/2.1.2) |
| `detect-node` | 2.1.0 | MIT | apps/api | [npm](https://www.npmjs.com/package/detect-node/v/2.1.0) |
| `dunder-proto` | 1.0.1 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/dunder-proto/v/1.0.1) |
| `duplexer2` | 0.1.4 | BSD-3-Clause | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/duplexer2/v/0.1.4) |
| `end-of-stream` | 1.4.5 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/end-of-stream/v/1.4.5) |
| `es-abstract` | 1.24.2 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/es-abstract/v/1.24.2) |
| `es-abstract-get` | 1.0.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/es-abstract-get/v/1.0.0) |
| `es-define-property` | 1.0.1 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/es-define-property/v/1.0.1) |
| `es-errors` | 1.3.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/es-errors/v/1.3.0) |
| `es-object-atoms` | 1.1.2 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/es-object-atoms/v/1.1.2) |
| `es-set-tostringtag` | 2.1.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/es-set-tostringtag/v/2.1.0) |
| `es-to-primitive` | 1.3.4 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/es-to-primitive/v/1.3.4) |
| `es6-error` | 4.1.1 | MIT | apps/api | [npm](https://www.npmjs.com/package/es6-error/v/4.1.1) |
| `escape-string-regexp` | 4.0.0 | MIT | apps/api | [npm](https://www.npmjs.com/package/escape-string-regexp/v/4.0.0) |
| `exceljs` | 4.4.0 | MIT | apps/web, **apps/api**, **packages/dominio** | [npm](https://www.npmjs.com/package/exceljs/v/4.4.0) |
| `fast-csv` | 4.3.6 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/fast-csv/v/4.3.6) |
| `flatbuffers` | 25.9.23 | Apache-2.0 | apps/api | [npm](https://www.npmjs.com/package/flatbuffers/v/25.9.23) |
| `for-each` | 0.3.5 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/for-each/v/0.3.5) |
| `framer-motion` | 15.0.2 | MIT | apps/web | [npm](https://www.npmjs.com/package/framer-motion/v/15.0.2) |
| `fs-constants` | 1.0.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/fs-constants/v/1.0.0) |
| `fs.realpath` | 1.0.0 | ISC | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/fs.realpath/v/1.0.0) |
| `fstream` | 1.0.12 | ISC | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/fstream/v/1.0.12) |
| `function-bind` | 1.1.2 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/function-bind/v/1.1.2) |
| `function.prototype.name` | 1.2.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/function.prototype.name/v/1.2.0) |
| `functions-have-names` | 1.2.3 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/functions-have-names/v/1.2.3) |
| `generator-function` | 2.0.1 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/generator-function/v/2.0.1) |
| `get-intrinsic` | 1.3.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/get-intrinsic/v/1.3.0) |
| `get-proto` | 1.0.1 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/get-proto/v/1.0.1) |
| `get-symbol-description` | 1.1.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/get-symbol-description/v/1.1.0) |
| `glob` | 7.2.3 | ISC | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/glob/v/7.2.3) |
| `global-agent` | 3.0.0 | BSD-3-Clause | apps/api | [npm](https://www.npmjs.com/package/global-agent/v/3.0.0) |
| `globalthis` | 1.0.4 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/globalthis/v/1.0.4) |
| `gopd` | 1.2.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/gopd/v/1.2.0) |
| `graceful-fs` | 4.2.12 | BlueOak-1.0.0 | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/graceful-fs/v/4.2.12) |
| `guid-typescript` | 1.0.9 | ISC | apps/api | [npm](https://www.npmjs.com/package/guid-typescript/v/1.0.9) |
| `has-bigints` | 1.1.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/has-bigints/v/1.1.0) |
| `has-property-descriptors` | 1.0.2 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/has-property-descriptors/v/1.0.2) |
| `has-proto` | 1.2.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/has-proto/v/1.2.0) |
| `has-symbols` | 1.1.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/has-symbols/v/1.1.0) |
| `has-tostringtag` | 1.0.2 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/has-tostringtag/v/1.0.2) |
| `hasown` | 2.0.4 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/hasown/v/2.0.4) |
| `hono` | 5.0.0 | MIT | **apps/api** | [npm](https://www.npmjs.com/package/hono/v/5.0.0) |
| `idb` | 8.0.4 | ISC | **apps/web** | [npm](https://www.npmjs.com/package/idb/v/8.0.4) |
| `ieee754` | 1.2.1 | BSD-3-Clause | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/ieee754/v/1.2.1) |
| `immediate` | 3.0.6 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/immediate/v/3.0.6) |
| `inflight` | 1.0.6 | ISC | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/inflight/v/1.0.6) |
| `inherits` | 2.0.4 | ISC | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/inherits/v/2.0.4) |
| `internal-slot` | 1.1.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/internal-slot/v/1.1.0) |
| `is-array-buffer` | 3.0.5 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/is-array-buffer/v/3.0.5) |
| `is-async-function` | 2.1.1 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/is-async-function/v/2.1.1) |
| `is-bigint` | 1.1.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/is-bigint/v/1.1.0) |
| `is-boolean-object` | 1.2.2 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/is-boolean-object/v/1.2.2) |
| `is-callable` | 1.2.7 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/is-callable/v/1.2.7) |
| `is-data-view` | 1.0.2 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/is-data-view/v/1.0.2) |
| `is-date-object` | 1.1.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/is-date-object/v/1.1.0) |
| `is-document.all` | 1.0.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/is-document.all/v/1.0.0) |
| `is-finalizationregistry` | 1.1.1 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/is-finalizationregistry/v/1.1.1) |
| `is-generator-function` | 1.1.2 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/is-generator-function/v/1.1.2) |
| `is-map` | 2.0.3 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/is-map/v/2.0.3) |
| `is-negative-zero` | 2.0.3 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/is-negative-zero/v/2.0.3) |
| `is-number-object` | 1.1.1 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/is-number-object/v/1.1.1) |
| `is-regex` | 1.2.1 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/is-regex/v/1.2.1) |
| `is-set` | 2.0.3 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/is-set/v/2.0.3) |
| `is-shared-array-buffer` | 1.0.4 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/is-shared-array-buffer/v/1.0.4) |
| `is-string` | 1.1.1 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/is-string/v/1.1.1) |
| `is-symbol` | 1.1.1 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/is-symbol/v/1.1.1) |
| `is-typed-array` | 1.1.15 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/is-typed-array/v/1.1.15) |
| `is-weakmap` | 2.0.2 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/is-weakmap/v/2.0.2) |
| `is-weakref` | 1.1.1 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/is-weakref/v/1.1.1) |
| `is-weakset` | 2.0.4 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/is-weakset/v/2.0.4) |
| `isarray` | 1.0.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/isarray/v/1.0.0) |
| `isarray` | 2.0.5 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/isarray/v/2.0.5) |
| `json-stringify-safe` | 5.0.1 | ISC | apps/api | [npm](https://www.npmjs.com/package/json-stringify-safe/v/5.0.1) |
| `jsqr` | 1.4.0 | Apache-2.0 | **apps/web** | [npm](https://www.npmjs.com/package/jsqr/v/1.4.0) |
| `jszip` | 3.10.2 | (MIT OR GPL-3.0-or-later) · **Revisar** | apps/web, apps/api, **packages/dominio** | [npm](https://www.npmjs.com/package/jszip/v/3.10.2) |
| `lazystream` | 1.0.1 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/lazystream/v/1.0.1) |
| `lie` | 3.3.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/lie/v/3.3.0) |
| `listenercount` | 1.0.1 | ISC | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/listenercount/v/1.0.1) |
| `lodash.defaults` | 4.2.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/lodash.defaults/v/4.2.0) |
| `lodash.difference` | 4.5.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/lodash.difference/v/4.5.0) |
| `lodash.escaperegexp` | 4.1.2 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/lodash.escaperegexp/v/4.1.2) |
| `lodash.flatten` | 4.4.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/lodash.flatten/v/4.4.0) |
| `lodash.groupby` | 4.6.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/lodash.groupby/v/4.6.0) |
| `lodash.isboolean` | 3.0.3 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/lodash.isboolean/v/3.0.3) |
| `lodash.isequal` | 4.5.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/lodash.isequal/v/4.5.0) |
| `lodash.isfunction` | 3.0.9 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/lodash.isfunction/v/3.0.9) |
| `lodash.isnil` | 4.0.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/lodash.isnil/v/4.0.0) |
| `lodash.isplainobject` | 4.0.6 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/lodash.isplainobject/v/4.0.6) |
| `lodash.isundefined` | 3.0.1 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/lodash.isundefined/v/3.0.1) |
| `lodash.union` | 4.6.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/lodash.union/v/4.6.0) |
| `lodash.uniq` | 4.5.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/lodash.uniq/v/4.5.0) |
| `long` | 5.3.2 | Apache-2.0 | apps/api | [npm](https://www.npmjs.com/package/long/v/5.3.2) |
| `matcher` | 3.0.0 | MIT | apps/api | [npm](https://www.npmjs.com/package/matcher/v/3.0.0) |
| `math-intrinsics` | 1.1.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/math-intrinsics/v/1.1.0) |
| `minimatch` | 3.1.5 | ISC | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/minimatch/v/3.1.5) |
| `minimatch` | 5.1.9 | ISC | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/minimatch/v/5.1.9) |
| `minimist` | 1.2.8 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/minimist/v/1.2.8) |
| `minipass` | 7.1.3 | BlueOak-1.0.0 | apps/api | [npm](https://www.npmjs.com/package/minipass/v/7.1.3) |
| `minizlib` | 3.1.0 | MIT | apps/api | [npm](https://www.npmjs.com/package/minizlib/v/3.1.0) |
| `mkdirp` | 0.5.6 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/mkdirp/v/0.5.6) |
| `motion` | 15.0.2 | MIT | **apps/web** | [npm](https://www.npmjs.com/package/motion/v/15.0.2) |
| `motion-dom` | 15.0.2 | MIT | apps/web | [npm](https://www.npmjs.com/package/motion-dom/v/15.0.2) |
| `motion-utils` | 15.0.0 | MIT | apps/web | [npm](https://www.npmjs.com/package/motion-utils/v/15.0.0) |
| `node-addon-api` | 8.9.2 | MIT | apps/api | [npm](https://www.npmjs.com/package/node-addon-api/v/8.9.2) |
| `normalize-path` | 3.0.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/normalize-path/v/3.0.0) |
| `object-inspect` | 1.14.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/object-inspect/v/1.14.0) |
| `object-keys` | 1.1.1 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/object-keys/v/1.1.1) |
| `object.assign` | 4.1.7 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/object.assign/v/4.1.7) |
| `once` | 1.4.0 | ISC | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/once/v/1.4.0) |
| `onnxruntime-common` | 1.21.0 | MIT | apps/api | [npm](https://www.npmjs.com/package/onnxruntime-common/v/1.21.0) |
| `onnxruntime-common` | 1.22.0-dev.20250409-89f8206ba4 | MIT | apps/api | [npm](https://www.npmjs.com/package/onnxruntime-common/v/1.22.0-dev.20250409-89f8206ba4) |
| `onnxruntime-node` | 1.21.0 | MIT | apps/api | [npm](https://www.npmjs.com/package/onnxruntime-node/v/1.21.0) |
| `onnxruntime-web` | 1.22.0-dev.20250409-89f8206ba4 | MIT | apps/api | [npm](https://www.npmjs.com/package/onnxruntime-web/v/1.22.0-dev.20250409-89f8206ba4) |
| `own-keys` | 1.0.2 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/own-keys/v/1.0.2) |
| `pako` | 1.0.11 | (MIT AND Zlib) | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/pako/v/1.0.11) |
| `path-is-absolute` | 1.0.1 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/path-is-absolute/v/1.0.1) |
| `pend` | 1.2.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/pend/v/1.2.0) |
| `platform` | 1.3.6 | MIT | apps/api | [npm](https://www.npmjs.com/package/platform/v/1.3.6) |
| `possible-typed-array-names` | 1.1.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/possible-typed-array-names/v/1.1.0) |
| `process-nextick-args` | 2.0.1 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/process-nextick-args/v/2.0.1) |
| `protobufjs` | 7.6.6 | BSD-3-Clause | apps/api | [npm](https://www.npmjs.com/package/protobufjs/v/7.6.6) |
| `react` | 19.3.1 | MIT | **apps/web** | [npm](https://www.npmjs.com/package/react/v/19.3.1) |
| `react-dom` | 19.3.1 | MIT | **apps/web** | [npm](https://www.npmjs.com/package/react-dom/v/19.3.1) |
| `react-router` | 7.18.7 | MIT | **apps/web** | [npm](https://www.npmjs.com/package/react-router/v/7.18.7) |
| `readable-stream` | 2.3.8 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/readable-stream/v/2.3.8) |
| `readable-stream` | 3.6.2 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/readable-stream/v/3.6.2) |
| `readdir-glob` | 1.1.3 | Apache-2.0 | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/readdir-glob/v/1.1.3) |
| `reflect.getprototypeof` | 1.0.10 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/reflect.getprototypeof/v/1.0.10) |
| `regexp.prototype.flags` | 1.5.4 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/regexp.prototype.flags/v/1.5.4) |
| `rimraf` | 2.7.1 | ISC | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/rimraf/v/2.7.1) |
| `roarr` | 2.15.4 | BSD-3-Clause | apps/api | [npm](https://www.npmjs.com/package/roarr/v/2.15.4) |
| `safe-array-concat` | 1.1.4 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/safe-array-concat/v/1.1.4) |
| `safe-buffer` | 5.1.2 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/safe-buffer/v/5.1.2) |
| `safe-buffer` | 5.2.1 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/safe-buffer/v/5.2.1) |
| `safe-push-apply` | 1.0.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/safe-push-apply/v/1.0.0) |
| `safe-regex-test` | 1.1.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/safe-regex-test/v/1.1.0) |
| `saxes` | 5.0.1 | ISC | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/saxes/v/5.0.1) |
| `saxes` | 6.0.0 | ISC | apps/web, apps/api, **packages/dominio** | [npm](https://www.npmjs.com/package/saxes/v/6.0.0) |
| `scheduler` | 0.28.0 | MIT | apps/web | [npm](https://www.npmjs.com/package/scheduler/v/0.28.0) |
| `semver` | 7.8.6 | ISC | apps/api | [npm](https://www.npmjs.com/package/semver/v/7.8.6) |
| `semver-compare` | 1.0.0 | MIT | apps/api | [npm](https://www.npmjs.com/package/semver-compare/v/1.0.0) |
| `serialize-error` | 7.0.1 | MIT | apps/api | [npm](https://www.npmjs.com/package/serialize-error/v/7.0.1) |
| `set-cookie-parser` | 2.7.3 | MIT | apps/web | [npm](https://www.npmjs.com/package/set-cookie-parser/v/2.7.3) |
| `set-function-length` | 1.2.2 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/set-function-length/v/1.2.2) |
| `set-function-name` | 2.0.2 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/set-function-name/v/2.0.2) |
| `set-proto` | 1.0.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/set-proto/v/1.0.0) |
| `setimmediate` | 1.0.5 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/setimmediate/v/1.0.5) |
| `sharp` | 0.34.5 | Apache-2.0 | apps/api | [npm](https://www.npmjs.com/package/sharp/v/0.34.5) |
| `side-channel` | 1.1.1 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/side-channel/v/1.1.1) |
| `side-channel-list` | 1.0.1 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/side-channel-list/v/1.0.1) |
| `side-channel-map` | 1.0.1 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/side-channel-map/v/1.0.1) |
| `side-channel-weakmap` | 1.0.2 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/side-channel-weakmap/v/1.0.2) |
| `sprintf-js` | 1.1.3 | BSD-3-Clause | apps/api | [npm](https://www.npmjs.com/package/sprintf-js/v/1.1.3) |
| `stop-iteration-iterator` | 1.1.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/stop-iteration-iterator/v/1.1.0) |
| `string_decoder` | 1.1.1 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/string_decoder/v/1.1.1) |
| `string_decoder` | 1.4.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/string_decoder/v/1.4.0) |
| `string.prototype.trim` | 1.2.11 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/string.prototype.trim/v/1.2.11) |
| `string.prototype.trimend` | 1.0.10 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/string.prototype.trimend/v/1.0.10) |
| `string.prototype.trimstart` | 1.0.8 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/string.prototype.trimstart/v/1.0.8) |
| `tar` | 7.5.24 | BlueOak-1.0.0 | apps/api | [npm](https://www.npmjs.com/package/tar/v/7.5.24) |
| `tar-stream` | 2.2.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/tar-stream/v/2.2.0) |
| `tmp` | 0.2.7 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/tmp/v/0.2.7) |
| `traverse` | 0.3.10 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/traverse/v/0.3.10) |
| `type-fest` | 0.13.1 | (MIT OR CC0-1.0) | apps/api | [npm](https://www.npmjs.com/package/type-fest/v/0.13.1) |
| `typed-array-buffer` | 1.0.3 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/typed-array-buffer/v/1.0.3) |
| `typed-array-byte-length` | 1.0.3 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/typed-array-byte-length/v/1.0.3) |
| `typed-array-byte-offset` | 1.0.5 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/typed-array-byte-offset/v/1.0.5) |
| `typed-array-length` | 1.0.8 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/typed-array-length/v/1.0.8) |
| `typedarray.prototype.slice` | 1.0.6 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/typedarray.prototype.slice/v/1.0.6) |
| `unbox-primitive` | 1.1.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/unbox-primitive/v/1.1.0) |
| `undici-types` | 6.21.0 | MIT | apps/api | [npm](https://www.npmjs.com/package/undici-types/v/6.21.0) |
| `unzipper` | 0.10.14 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/unzipper/v/0.10.14) |
| `uqr` | 0.1.3 | MIT | **apps/web** | [npm](https://www.npmjs.com/package/uqr/v/0.1.3) |
| `util-deprecate` | 1.0.2 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/util-deprecate/v/1.0.2) |
| `uuid` | 8.3.2 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/uuid/v/8.3.2) |
| `which-boxed-primitive` | 1.1.1 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/which-boxed-primitive/v/1.1.1) |
| `which-builtin-type` | 1.2.1 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/which-builtin-type/v/1.2.1) |
| `which-collection` | 1.0.2 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/which-collection/v/1.0.2) |
| `which-typed-array` | 1.1.24 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/which-typed-array/v/1.1.24) |
| `wrappy` | 1.0.2 | ISC | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/wrappy/v/1.0.2) |
| `xmlchars` | 2.2.0 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/xmlchars/v/2.2.0) |
| `yallist` | 5.0.0 | BlueOak-1.0.0 | apps/api | [npm](https://www.npmjs.com/package/yallist/v/5.0.0) |
| `yauzl` | 3.4.0 | MIT | apps/web, apps/api, **packages/dominio** | [npm](https://www.npmjs.com/package/yauzl/v/3.4.0) |
| `zip-stream` | 4.1.1 | MIT | apps/web, apps/api, packages/dominio | [npm](https://www.npmjs.com/package/zip-stream/v/4.1.1) |
| `zod` | 4.6.7 | MIT | apps/web, **apps/api**, **packages/dominio** | [npm](https://www.npmjs.com/package/zod/v/4.6.7) |

## Lector de texto PDF

| Paquete | Versión | Licencia | Uso |
| --- | --- | --- | --- |
| `pdfjs-dist` | 6.5.438 | Apache-2.0 | Extraer texto en el proceso aislado de Importar ([licencia del proyecto](https://github.com/mozilla/pdf.js/blob/master/LICENSE)) |
| `@napi-rs/canvas` y binarios de plataforma | 1.2.1 | MIT | Dependencias opcionales de renderizado de PDF.js. El lector de Pilas no las carga ([fuente y licencia](https://github.com/Brooooooklyn/canvas)) |

## Imágenes de prueba

`apps/api/test/entrega/antes.jpg` y `despues.jpg` son imágenes sintéticas de una pieza metálica, generadas para las pruebas de Entrega (TMP-49). No muestran instalaciones del Metro. Si se publica el repositorio fuera del hackathon, conviene sustituirlas por imágenes generadas con un script del propio repo.
