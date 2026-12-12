# Contrato · Tablero de trabajos (ADR 0011)

Versión 1.1 · 2026-12-10 17:45 GYE · FICHA-ADJ r3 (TMP-122): imagen del comentario y sus errores. Versión 1 · 2026-12-10 01:15 GYE · titular T-3. Lo implementan TABLERO-API (TMP-81) y lo consume TABLERO-UI (TMP-82). Si hay que cambiarlo, la pieza lo pide en el HANDOFF; no lo cambia por su cuenta.

## Lectura del tablero

`GET /v2/tablero?desde=AAAA-MM-DD&hasta=AAAA-MM-DD&rol=supervisor|mantenedor|operador`

- La sesión simulada decide el alcance: el mantenedor solo ve su empresa. El rango por defecto es la noche actual (12:00–12:00 GYE).
- Límite: 5000 trabajos (413 si se supera).
- Respuesta 200 `{ desde, hasta, rol, generadoEn, trabajos: TrabajoTablero[] }`.

`TrabajoTablero` (Zod estricto, en `packages/dominio/src/tablero/`):

| Campo | Tipo | Nota |
| --- | --- | --- |
| `id` | uuid | intervención |
| `version` | entero | versión de la proyección |
| `referencia` | texto | orden o IOT del Excel |
| `titulo` | texto | actividad corta, como mucho 120 caracteres |
| `descripcion` | texto o null | |
| `estado` | `planificada \| en_curso \| entregada \| recibida \| verificada \| aprobada \| cancelada` | |
| `prioridad` | `critica \| alta \| media \| baja \| null` | desde el puntaje de riesgo (RIESGO-METODO); null sin datos |
| `puntajeRiesgo` | número o null | |
| `empresa` | texto | |
| `cuadrilla` | texto o null | |
| `sistema` | texto o null | |
| `zona` | texto | |
| `zonaOrden` | número o null; admite decimales para puntos intermedios (7,5) | `orden_lineal` |
| `via` | `1 \| 2 \| ambas \| null` | |
| `fecha` | fecha civil | |
| `inicio`, `fin` | ISO o null | null = «hora no consta» |
| `horaConsta` | booleano | |
| `estimadoMin` | entero o null | duración declarada |
| `venceA` | ISO o null | fin de la ventana de devolución de la vía |
| `etiquetas` | texto[] | sistema, categoría de riesgo, `conflicto`, `hallazgo-critico`, `dato-pendiente` |
| `conflictos` | `{ codigo, regla, severidad: 'bloquea'\|'alerta'\|'por-confirmar', con: uuid }[]` | |
| `checklistPendiente` | entero o null | |
| `hallazgosAbiertos`, `criticosAbiertos` | entero | |
| `comentarios` | entero | número de comentarios |
| `actualizadoEn` | ISO | último evento |
| `cerradoEn` | ISO, opcional | `sincronizado_en` del evento que llevó el trabajo a aprobada o cancelada; ausente si sigue abierto |
| `fuente` | `{ plan: texto, pagina: entero \| null } \| null` | |
| `necesitaMiAccion` | booleano | según rol y estado: el mantenedor inicia o entrega, el operador recibe, el supervisor verifica o aprueba |

## Actividad de una intervención

`GET /v2/intervenciones/:id/actividad` → 200 `{ id, eventos: ActividadItem[] }`, en orden cronológico.

`ActividadItem`: `{ id, tipo, momento (ISO), actor: { rol, nombre, empresa | null }, resumen (texto corto en español), texto | null, adjuntos: { tipo: 'foto', id, bytes? }[] }`. La actividad de un comentario indica el tamaño de su imagen guardada cuando está disponible.

Los tipos de evento existentes (importación, inicio, entrega, recepción, verificación, aprobación, hallazgo, captura, cancelación) se resumen en una frase. El comentario muestra su texto.

## Escribir un comentario

Por la única vía de escritura: `POST /v2/eventos` con `tipo: 'comentario-agregado'`, `payload: { intervencionId: uuid, texto: 1..2000 caracteres, evidencias?: sha256[] }`.

- Acepta cualquier rol con acceso a la intervención; el mantenedor, solo en su empresa.
- El compositor acepta una imagen JPEG, PNG o WebP (una foto de cámara de 12 MP pesa de 2,5 a 6 MB) con un techo de memoria de 25 MiB a la entrada. La prepara en el teléfono como JPEG de hasta 1600 px por lado y comprueba los 2 MiB a la salida; si aún pesa más, la rechaza. El PUT de evidencias conserva su límite de 2 MiB y el registro admite hasta tres hashes distintos, que el mismo actor ha subido para esa intervención por ese PUT. Supervisor y mantenedor pueden adjuntar. El operador puede comentar y consultar las imágenes confirmadas.
- Errores del comentario con imagen:
  - 403 `ACCION_NO_PERMITIDA`: el operador adjunta una imagen.
  - 409 `EVIDENCIA_PENDIENTE`: un hash que ese actor no subió para esa intervención.
  - 422 `DATOS_INVALIDOS`: más de tres hashes o un hash repetido.
  - Del PUT de evidencias: 413 `LIMITE_EXCEDIDO`, 415 por tipo o estructura y 507 `CUOTA_EVIDENCIAS` (SEGURIDAD-4). Ante el 507, el compositor lo explica y deja comentario e imagen en la cola.
- Es idempotente por id de evento y funciona sin red por la cola (outbox).

## Estado de la vista (solo en el cliente)

Va en la URL: `?vista=lista|tablero|linea&agrupar=estado|empresa|sistema|zona|prioridad|ninguno&sub=…&orden=prioridad|hora|actualizado&props=…&f.estado=…&f.empresa=…&f.sistema=…&f.zona=…&f.prioridad=…&f.conflicto=1&f.critico=1&completados=todos|dia|semana|mes|ninguno&desde=AAAA-MM-DD&hasta=AAAA-MM-DD&seccion=avisos|mios|accion|noche|activos|planificados|todos`. Las preferencias se recuerdan en localStorage.

**Filtro de fecha (titular, 10-dic 01:55, a petición de DEX-REF).** `desde` y `hasta` van en la URL tal cual y pasan sin cambios a `GET /v2/tablero`. Sin ellos se usa la noche actual (12:00–12:00 GYE). La sección «Esta noche» los fija a esa noche, y los atajos «Ayer», «Esta noche» y «Próximos 7 días» los rellenan. El resto de filtros se aplica en el cliente.

**Clave `completados` (titular, 10-dic 03:45, a petición de TABLERO-UI).** Igual que «Completed tickets» de Dex: indica qué trabajos aprobados o cancelados se muestran (todos, del último día, semana o mes, o ninguno). Se aplica en el cliente. Día, semana y mes se miden desde `cerradoEn`. Si falta la fecha de cierre, el trabajo se muestra en esos tres intervalos.
