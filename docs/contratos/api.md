# Contrato · API de eventos

Dueño · TMP-11 · Consumidores · `apps/web` · Versión · 1.1 · Estado · Vigente · Código · `apps/api/src/app.ts`

## Endpoints

| Método y ruta | Contrato |
| --- | --- |
| `GET /salud` | `200 {"estado":"ok"}` mientras el proceso responde. Incluye el campo `instancia` cuando se configura `PILAS_API_INSTANCIA`. |
| `POST /eventos` | Recibe `{ id, tipo, payload, creadoEn? }` con `Content-Type: application/json`. Devuelve `201 { id, duplicado:false }` al insertar y `200 { id, duplicado:true }` si el identificador ya existe. Un `id` nunca reemplaza un evento. Un cuerpo de más de 64 KiB responde `413` y otro tipo de contenido responde `415`. Al agotar el presupuesto de la instalación, responde `429 TASA_EXCEDIDA` con `Retry-After` en segundos. |
| `GET /eventos?desde=<fecha ISO>` | Lista en orden de creación los eventos cuya marca `creadoEn` es igual o posterior a `desde`. Sin parámetro consulta todo el historial. Una fecha inválida responde `400`. Si el resultado supera 1000 filas u 8 MiB, responde `413` y se puede acotar con `desde`. |

Eventos inválidos o JSON mal formado responden `400` con un mensaje y no se guardan. SQLite usa `datos/app.db` en el árbol ignorado de Git. El servidor inicia con dos eventos de demostración sintéticos si la base está vacía.

## Rutas reservadas por corte

| Método y ruta | Corte |
| --- | --- |
| `POST /importar` | `importar` |
| `GET /noche` | `noche` |
| `GET /riesgo` | `riesgo` |
| `GET /inspeccion/:id` | `inspeccion` |
| `GET /entrega/:id` | `entrega` |
| `GET /cumplimiento` | `cumplimiento` |

En Cimientos, las seis devuelven `501` y JSON `{ codigo: "NO_IMPLEMENTADO", corte, mensaje }`. `RespuestaNoImplementadaSchema` declara la estructura en `apps/api/src/rutas/no-implementado.ts`. El cliente web les antepone `/api` para usar el proxy local de Vite.

El contrato de carga de `POST /importar` recibe `multipart/form-data` con un archivo `.xlsx` en el campo `archivo`. El comando `npm run cargar -- <ruta.xlsx>` lo envía a la API local.

## Persistencia e idempotencia

La tabla `eventos` tiene `id` como clave primaria y solo inserta (`INSERT OR IGNORE`). No hay ruta de edición o borrado. Repetir el ID es seguro para la cola offline; los eventos de distinto ID se agregan.

## Cambios permitidos

Los campos nuevos son compatibles si conservan la lectura de la versión 1. Cambios incompatibles requieren versión nueva y migración.
