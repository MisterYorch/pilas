# Backend de Ventana Segura

**TMP-25 · Propuesta de arquitectura.** El contrato de implementación está en [API v2](../contratos/api-v2-propuesta.md). La referencia examinada es ESQUELETO-r2 `77329c6`. Su API Hono inserta eventos genéricos por ID y los ordena por `creadoEn`. SQLite opera en WAL. La PWA precarga la aplicación y guarda intervenciones en IndexedDB para lectura. Las pruebas existentes cubren ese comportamiento. Los flujos de escritura sin red, importación, evidencias, custodia y exportación de este documento son trabajo de implementación.

## Módulos y costuras

| Módulo | Interfaz | Invariante y prueba en la costura |
| --- | --- | --- |
| `packages/dominio` | `decidirEvento(estado, propuesta, contexto)`, `reducirEvento(estado, confirmado)`, `evaluarCumplimiento(instantánea, rango)` | Funciones puras y versionadas. Reloj, catálogo, identidad y evidencias verificadas entran como datos. Los mismos eventos producen la misma proyección. |
| `apps/api` · registro | `registrar(actor, propuesta)`, `leerCambios(actor, página)`, `leerIntervencion(actor, id)`, `leerConflictos(actor, rango)` | Hono traduce HTTP. El adaptador SQLite concentra alcance, orden, idempotencia y transacción. Noche recibe la evaluación vigente de solapes y reglas de planificación en el alcance global. Probar por `app.request` con una BD temporal. |
| `apps/api` · importaciones | `preparar(actor, id, libro)`, `aplicar(actor, id, revision)`, `leerInforme(actor, id, página)` | ExcelJS traduce celdas. Zod y la validación de referencias producen el informe. Aplicar usa el mismo registro de eventos y una transacción por lote confirmado. |
| `apps/api` · evidencias e indicadores | `guardarFoto(actor, intervencion, hash, bytes)`, `leerFoto(actor, intervencion, hash)`, `leerIndicadores(rango)` | El adaptador de disco verifica bytes. JSON y XLSX consumen la misma instantánea y cálculo. Probar con directorio temporal y libros sintéticos generados en memoria. |
| `apps/web` · sincronización | `guardarCaptura(alcance, propuesta, fotos)`, `sincronizar(alcance)` | El adaptador IndexedDB guarda y recupera la cola. El adaptador HTTP persigue el protocolo v2. Los componentes muestran estado confirmado y capturas pendientes por separado. |

## Captura, sincronización y proyecciones

1. Al guardar, crear UUID para la instalación, la operación y cada entidad nueva (por ejemplo, un hallazgo). Guardar en **una transacción IndexedDB** el cuerpo inmutable, el actor original, la versión base, los IDs predecesores y los blobs comprimidos. Mostrar «Guardado en este dispositivo» tras confirmar la transacción. Si falla por cuota o disco, mantener el borrador en pantalla e indicar que falta guardarlo. Solicitar almacenamiento persistente donde esté disponible y mostrar si queda pendiente: IndexedDB depende del almacenamiento del navegador.
2. Actualizar a IndexedDB v2 con almacenes `meta`, `proyecciones`, `outbox` y `blobs`. Índices de cola por `[alcance, intervencionId, ordenLocal]` y `[alcance, proximoIntento]`. La caché del esqueleto queda identificada como v1 hasta el primer arranque v2. Usar como alcance local el ID del servidor, actor, revisión de permisos e instalación. Una conmutación de actor conserva su cola separada. Un reinicio del servidor con otra identidad exige recargar y pone la cola anterior en revisión.
3. Descargar cambios confirmados por páginas. Reducir cada página y avanzar el cursor en una transacción IndexedDB. Para enviar, mantener una operación en vuelo por intervención. La primera captura parte de la versión confirmada y cada dependiente declara la versión esperada tras sus predecesoras locales. Subir blobs y continuar con el siguiente evento solo tras el ACK del anterior. Usar una concesión en IndexedDB con vencimiento y token por pestaña, y aplicar ACK o cambio de estado solo si el token sigue vigente. Si expira y hay envíos simultáneos, los IDs y versiones del servidor preservan la consistencia. Conservar los blobs mientras alguna captura local los necesite.
4. Despertar el sincronizador al abrir la PWA, recuperar foco o red, guardar y pulsar «Reintentar». Tratar `navigator.onLine` como señal. Enviar con timeout y reintentar red, `429`, `503` y otros `5xx` transitorios con el mismo UUID, retroceso con jitter de 1 a 60 s y `Retry-After` como mínimo. Si falta una evidencia previamente cargada, rehacer la subida y reintentar el evento con su mismo ID. Una aplicación cerrada reanuda al abrirse; Background Sync queda como mejora. Marcar «Sincronizado» solo después del ACK y del guardado local de ese ACK. Avanzar el cursor de lectura solo al aplicar la página del feed.
5. En `409 VERSION_DESACTUALIZADA` conservar la captura y pausar sus dependientes. Leer el estado actual y mostrar la diferencia entre versiones. El actor puede conservar el valor remoto o aplicar explícitamente una corrección sobre la versión vigente con otro ID. Cuando reemplaza una operación local, sus dependientes se recrean con sus propias versiones e IDs tras confirmar la resolución. `403`, `422` y bloqueos de dominio quedan visibles con la acción necesaria. Otras intervenciones siguen sincronizando.

`capturadoEnDispositivo` es la hora declarada por el dispositivo, normalizada a UTC y etiquetada como tal. Un desfase grande genera aviso y queda registrado. `sincronizadoEnServidor` lo fija el servidor al aceptar el evento y permanece en las repeticiones. El orden de confirmación lo da `seq` y la causalidad por intervención la da su `version`. Un cambio de hora del dispositivo o del servidor deja intactos ambos órdenes. Ver [IndexedDB](https://www.w3.org/TR/IndexedDB-3/).

Una escritura aceptada agrega evento, vínculos definitivos de evidencia, proyección y auditoría en el mismo `BEGIN IMMEDIATE`. El registro reconstruye la proyección por `seq` con el reductor de la versión de cada evento. La revisión de estado y el append comparten la transacción. Una consulta de indicadores abre una transacción de lectura, fija el corte `seq`, materializa la instantánea y libera SQLite antes de escribir el XLSX. Ver [transacciones SQLite](https://sqlite.org/lang_transaction.html) y [aislamiento WAL](https://sqlite.org/isolation.html).

## Cadena de custodia y roles

La API resuelve `X-Actor-Id` contra el padrón local del perfil de demo. El padrón asigna rol y empresa al mantenedor. Supervisor y operador tienen alcance global. El selector usa ese padrón y declara «Roles simulados». El servidor toma de ahí la identidad efectiva de cada acción y registra la versión de permisos. Una persona representada conserva el mismo ID canónico si alguna vez se le habilita otro rol.

| Rol | Acciones sobre intervenciones accesibles |
| --- | --- |
| Mantenedor | Capturar respuestas propias mientras está planificada, registrar hallazgos, aportar corrección con foto y entregar. Solo su empresa. |
| Operador | Leer planificación, hallazgos, evidencias y eventos del alcance global. Registrar recepción tras la entrega. |
| Supervisor | Importar, planificar, inspeccionar con respuestas propias, crear hallazgos, aportar correcciones, cerrar hallazgos con evidencia, verificar, aprobar, cancelar antes de la entrega y exportar. |

La proyección expone `planificada → entregada → recibida → verificada → aprobada`, más `cancelada` como estado terminal. Genera la checklist desde una copia versionada de la actividad. Las respuestas usan `(actorId, orden)` con series independientes para mantenedor y supervisor. Una corrección explícita añade un evento a la serie. Se puede entregar o verificar una intervención sin actividad detallada con la checklist vacía. Cuando tiene checklist, quien entrega o verifica debe haber completado su propia serie del rol. Una respuesta crítica fuera del criterio exige un hallazgo crítico abierto para ese ítem antes de registrarla. La ausencia de un criterio interpretable se muestra como indeterminada y requiere resolver el ítem antes de entregar o verificar si es crítico.

El supervisor que ejecutó trabajo (autor de la entrega o de una respuesta de ejecución, o autor de la corrección de un hallazgo) queda impedido de verificar y aprobar esa intervención. Un supervisor distinto del autor de la corrección debe aceptar el cierre. La recepción, verificación y aprobación requieren cero hallazgos críticos abiertos. La aprobación vuelve a evaluar bloqueos aplicables con el catálogo vigente y guarda la versión, parámetros efectivos y decisiones. Los bloqueos indeterminados siguen la política declarada de cada regla. [Catálogo de reglas](../producto/REGLAS.md).

Toda nueva observación crítica sobre una intervención aprobada puede registrarla un supervisor y reabre la cadena en `recibida`. Conserva las aprobaciones previas como histórico y exige nueva verificación y aprobación. Un cambio de checklist o hallazgo entre verificación y aprobación invalida la verificación y vuelve a `recibida`. Una evidencia corregida se adjunta con otro evento, y quedan ambos vínculos. La resolución offline nunca equivale a una autorización de vía: la UI exige confirmación del servidor y presenta el bloqueo o aprobación con su marca de tiempo y responsables.

## Importación y reimportación de Excel

1. `exceljs` abre un XLSX acotado tras validar el ZIP y los tamaños comprimidos y expandidos. El proceso interpreta valores escalares y fechas nativas de Excel como fecha/hora civil de `America/Guayaquil`, independientemente de la zona del proceso. Admite celdas numéricas para magnitudes y exige texto en identificadores (conserva ceros iniciales). Rechaza fórmulas, enlaces, celdas con error y celdas combinadas en columnas reconocidas. Dependencia prevista por ADR 0003, licencia MIT. Ver [tipos de valor de ExcelJS](https://github.com/exceljs/exceljs#value-types).
2. Normalizar encabezados de [plantilla v1](../contratos/plantilla-importacion.md) por hoja y columna. Conservar número de fila físico. Avisar por extras e imputaciones y aplicar Zod al traducir cada fila al dominio. Las claves y enumeraciones necesarias para interpretar la fila son estrictas. Valores descriptivos fuera de vocabulario generan aviso. Un valor opcional desconocido que gobierne reglas se conserva como desconocido, con aviso, en vez de inferir `no`. Resolver fechas implícitas y horas con la ventana local configurada, guardando el supuesto aplicado. Si falta configuración para la ventana, la fila queda con hora desconocida y la evaluación dependiente queda indeterminada.
3. Resolver referencias en este orden: zonas (incluidos padre/adyacentes), actividades, checklist, intervenciones. Para referencias dentro de la misma hoja, resolver sobre el conjunto final de filas aptas, invalidar ciclos de padre y propagar rechazos hasta estabilizarlo. Una referencia a catálogo vigente puede seguir siendo válida con el valor vigente si la actualización homónima falló, dejando aviso. La clave de checklist es actividad y orden. Reportar una vez cada aviso de encabezado; el resto lleva hoja, fila, columna, código y sugerencia.
4. Cada intervención tiene ID interno estable. Los alias identifican por `(empresa normalizada, orden|iot, valor normalizado)`. Normalizar Unicode NFC, recortar extremos y plegar mayúsculas para la comparación. Conservar el texto original para mostrarlo. Dos filas aptas en el mismo libro que converjan en un alias o ID se marcan como duplicadas y se excluyen ambas. Si orden e IOT en una fila apuntan a dos IDs existentes, devolver error; si solo uno existe, se puede vincular el alias libre al mismo ID. Cotejar contra planes vigentes por contenido normalizado. Una repetición exacta queda como `sin_cambio`. Un cambio de planificación puede aplicarse mientras siga `planificada` y sin eventos de campo. El resto requiere una corrección explícita en una versión posterior del contrato. Conservar alias anteriores y el historial de importación.
5. Preparar crea una versión inmutable de validación con `importacionId`, hash del libro, versión de plantilla/validador y revisión de las decisiones. Aplicar revalida dependencias y versiones observadas bajo la transacción de escritura. Si se movió el contexto relevante, devuelve `INFORME_DESACTUALIZADO` y conserva la versión, de modo que el operador puede preparar una nueva con otro ID. Aplicar agrega el catálogo si cambió, eventos de planificación y el resultado de las filas aptas. Fallo de infraestructura revierte el lote completo. Repetir la aplicación de la misma versión devuelve el recibo original. Un lote corregido se prepara como versión nueva. Las checklists ya generadas retienen su versión hasta una replanificación elegible.

Los tiempos se comparan como intervalos semiabiertos. Para una hora de fin explícita, la fecha fin vacía vale la de inicio. Un fin explícito anterior exige fecha fin distinta para cruzar medianoche. Un límite sin hora usa el extremo correspondiente de la ventana configurada de la fecha de inicio y la zona, que puede extenderse al día siguiente. Un intervalo explícito de duración cero queda marcado y aporta cero solape. La base trae dos reglas de conflicto. La propuesta usa el catálogo configurable para las evaluaciones de aprobación y admite revisiones sucesivas de ese catálogo.

## Fotos y consistencia entre disco e índice

La PWA corrige orientación, reduce a 1 600 px de lado mayor y codifica JPEG sin metadatos de origen, con calidad inicial 0,80 y ajuste hasta 2 MiB. Si falla la codificación o el límite, pide otra foto antes de guardar. Calcula `crypto.subtle.digest('SHA-256', bytes)` sobre el JPEG final en HTTPS local. Guarda los mismos bytes que reintentará. El hash verifica integridad del archivo; la auditoría aporta el contexto de quién lo adjuntó y cuándo. Ver [Web Cryptography](https://www.w3.org/TR/webcrypto-1/).

Hono autoriza antes de leer el cuerpo. Escribe en un temporal privado con límite de bytes, verifica estructura JPEG, dimensiones y SHA-256 en servidor, y sincroniza los bytes. Publica de forma atómica sin reemplazar un archivo existente en `EVIDENCIAS_DIR/<primeros-2-hex>/<sha256>.jpg` en el mismo sistema de archivos y sincroniza el directorio antes de registrar el blob disponible. Si el objeto ya existe, coteja sus bytes y confirma el vínculo de subida por intervención, actor y hash. Solo se publica para lectura al quedar vinculado a un evento aceptado de esa intervención. Un corte antes de ese evento deja una subida pendiente y recuperable. Un corte antes de la confirmación SQLite puede dejar un objeto huérfano. En mantenimiento con el servidor detenido, caducar subidas pendientes tras 24 h y retirar temporales y objetos huérfanos con esa antigüedad. Comprobar vínculos antes de eliminar cada objeto y conservar todos los vinculados a eventos históricos. Si falta el archivo de un evento previo, registrar la incidencia. Una liberación que dependa de esa evidencia queda bloqueada hasta que se restaure la copia verificada.

## Indicadores y exportación

El criterio propuesto `plan-aprobado-v1` cuenta intervenciones distintas por empresa y sistema. El universo son las planificadas cuyo inicio efectivo cae en `[desde, hasta)`. La vigencia de las exclusiones se lee al corte. Excluir canceladas con motivo y mostrar aparte inicio indeterminado sin asignarle una ventana. Mantener sistemas ausentes en el grupo «Sin sistema». El **denominador** son las elegibles después de exclusiones. El **numerador** son las elegibles que conservan aprobación vigente al corte. Una reapertura retira el aporte al numerador hasta otra aprobación. `proporcion` es null si el denominador es cero y decimal entre 0 y 1 en los demás casos. El mismo cálculo alimenta el desglose visible y las tablas Excel. Estabilidad histórica requiere reutilizar el mismo corte y versión del criterio.

La exportación local usa tablas planas, claves de texto estables y hojas `Cumplimiento`, `Exclusiones`, `Hallazgos`, `NoConformidades` y `Metadatos`. Una no conformidad es un hallazgo clasificado explícitamente como tal. Cada hoja de hechos conserva IDs de intervención y hallazgo donde correspondan. Fechas UTC en texto ISO, conteos y ratio numéricos, null como celda vacía. Las agrupaciones de Power BI calculan `SUM(numerador) / SUM(denominador)`. La [API v2](../contratos/api-v2-propuesta.md#indicadores-y-exportación) fija las columnas.

## Controles defensivos y operación

- Servir v2 y web bajo el mismo origen HTTPS local, con API en loopback detrás del proxy. Verificar Host y Origin en mutaciones del navegador, bloquear CORS externo y abrir el modo simulado solo en el entorno local explícito. El selector y la cabecera son adecuados para una demo en red controlada. Un despliegue operativo requiere identidad institucional, sesión verificada, permisos de empresa y el mismo control de segregación en el servidor.
- Filtrar lecturas y escrituras por rol, empresa y vínculo de intervención. Validar estrictamente Zod en toda entrada JSON, acotar tamaño de libro, foto, resultado y tiempo de parseo. Procesar Excel en un proceso con límite de trabajo, sin red ni permiso de escritura en la BD. La ruta del adjunto se forma solo con el hash validado. Fijar MIME, `nosniff` y `Cache-Control: no-store` en API y descargas. El service worker precarga la aplicación y sus dependencias empaquetadas.
- Escribir las celdas de usuario como texto, sin fórmulas, hipervínculos ni enlaces externos. Renderizar observaciones y avisos como texto. Archivos, BD, WAL y copias de seguridad viven en directorios locales ignorados por Git. Copiar SQLite con su mecanismo de backup y los blobs referenciados en un mismo corte durante mantenimiento. Reset de demo con otro ID de servidor y confirmación explícita de capturas pendientes en el cliente.
- Auditar eventos aceptados y operaciones sensibles, incluidos preparación y aplicación de Excel, descargas y denegaciones de permisos o de dominio. Registrar actor resuelto, rol, fecha de servidor, ID de petición, objetivo, acción, resultado y código. Los reintentos del mismo evento tienen una sola aceptación. Guardar códigos de rechazo sin cuerpo, cabeceras completas, texto libre, blobs, rutas locales ni datos fuera del alcance autorizado.

## SQLite

Aplicar la siguiente migración en una copia local, con `foreign_keys=ON` en cada conexión, WAL, `synchronous=FULL` y `busy_timeout=2000`. Usar consultas parametrizadas. `meta_v2` contiene `servidorId` y `revisionPermisos`. `catalogos_v2.contenido` guarda las tres hojas de definición y su versión efectiva. `proyecciones_v2.estado_json` materializa checklist, respuestas, hallazgos, custodia y evaluación. Durante reconstrucción, reprocesar hasta el último `seq` y verificar paridad antes de sustituir la proyección.

```sql
CREATE TABLE meta_v2 (clave TEXT PRIMARY KEY NOT NULL, valor TEXT NOT NULL);
CREATE TABLE actores_v2 (
  id TEXT PRIMARY KEY NOT NULL,
  rol TEXT NOT NULL CHECK (rol IN ('mantenedor','operador','supervisor')),
  empresa_clave TEXT,
  CHECK ((rol = 'mantenedor' AND empresa_clave IS NOT NULL) OR
         (rol <> 'mantenedor' AND empresa_clave IS NULL))
);
CREATE TABLE identidades_v2 (
  id TEXT PRIMARY KEY NOT NULL,
  empresa_clave TEXT NOT NULL,
  UNIQUE (empresa_clave, id)
);
CREATE TABLE alias_v2 (
  empresa_clave TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('orden','iot')),
  valor TEXT NOT NULL,
  intervencion_id TEXT NOT NULL,
  PRIMARY KEY (empresa_clave, tipo, valor),
  FOREIGN KEY (empresa_clave, intervencion_id) REFERENCES identidades_v2(empresa_clave, id)
);
CREATE INDEX alias_intervencion_v2 ON alias_v2(intervencion_id);

CREATE TABLE importaciones_v2 (
  id TEXT PRIMARY KEY NOT NULL,
  actor_id TEXT NOT NULL REFERENCES actores_v2(id),
  archivo_sha256 TEXT NOT NULL,
  plantilla_version INTEGER NOT NULL,
  validador_version TEXT NOT NULL,
  revision TEXT NOT NULL,
  contexto_json TEXT NOT NULL CHECK (json_valid(contexto_json)),
  resumen_json TEXT NOT NULL CHECK (json_valid(resumen_json)),
  preparado_en TEXT NOT NULL,
  aplicado_en TEXT,
  recibo_json TEXT CHECK (recibo_json IS NULL OR json_valid(recibo_json)),
  CHECK ((aplicado_en IS NULL) = (recibo_json IS NULL))
);
CREATE TABLE filas_importacion_v2 (
  importacion_id TEXT NOT NULL REFERENCES importaciones_v2(id),
  posicion INTEGER NOT NULL,
  hoja TEXT NOT NULL,
  fila INTEGER NOT NULL CHECK (fila >= 1),
  decision TEXT NOT NULL CHECK (decision IN ('cabecera','valida','invalida','sin_cambio')),
  normalizada_json TEXT CHECK (normalizada_json IS NULL OR json_valid(normalizada_json)),
  avisos_json TEXT NOT NULL CHECK (json_valid(avisos_json)),
  PRIMARY KEY (importacion_id, posicion),
  UNIQUE (importacion_id, hoja, fila)
);
CREATE TABLE catalogos_v2 (
  version INTEGER PRIMARY KEY,
  importacion_id TEXT UNIQUE REFERENCES importaciones_v2(id),
  contenido TEXT NOT NULL CHECK (json_valid(contenido))
);

CREATE TABLE eventos_v2 (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  intervencion_id TEXT NOT NULL REFERENCES identidades_v2(id),
  version INTEGER NOT NULL CHECK (version >= 1),
  esquema INTEGER NOT NULL,
  tipo TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES actores_v2(id),
  rol TEXT NOT NULL CHECK (rol IN ('mantenedor','operador','supervisor')),
  revision_permisos TEXT NOT NULL,
  dispositivo_id TEXT,
  capturado_en TEXT,
  sincronizado_en TEXT NOT NULL,
  huella_solicitud TEXT NOT NULL,
  datos_json TEXT NOT NULL CHECK (json_valid(datos_json)),
  avisos_json TEXT NOT NULL CHECK (json_valid(avisos_json)),
  importacion_id TEXT REFERENCES importaciones_v2(id),
  UNIQUE (intervencion_id, version)
);
CREATE TABLE proyecciones_v2 (
  intervencion_id TEXT PRIMARY KEY NOT NULL REFERENCES identidades_v2(id),
  version INTEGER NOT NULL CHECK (version >= 1),
  ultimo_seq INTEGER NOT NULL UNIQUE REFERENCES eventos_v2(seq),
  catalogo_version INTEGER NOT NULL REFERENCES catalogos_v2(version),
  inicio_utc TEXT,
  fin_utc TEXT,
  zona TEXT NOT NULL,
  sistema_clave TEXT,
  estado TEXT NOT NULL CHECK (estado IN
    ('planificada','entregada','recibida','verificada','aprobada','cancelada')),
  estado_json TEXT NOT NULL CHECK (json_valid(estado_json))
);
CREATE INDEX proy_inicio_v2 ON proyecciones_v2(inicio_utc, intervencion_id);
CREATE INDEX proy_zona_inicio_v2 ON proyecciones_v2(zona, inicio_utc);

CREATE TABLE blobs_v2 (
  sha256 TEXT PRIMARY KEY NOT NULL CHECK (length(sha256) = 64 AND sha256 NOT GLOB '*[^0-9a-f]*'),
  bytes INTEGER NOT NULL CHECK (bytes BETWEEN 1 AND 2097152),
  recibido_en TEXT NOT NULL
);
CREATE TABLE subidas_v2 (
  intervencion_id TEXT NOT NULL REFERENCES identidades_v2(id),
  sha256 TEXT NOT NULL REFERENCES blobs_v2(sha256),
  actor_id TEXT NOT NULL REFERENCES actores_v2(id),
  recibida_en TEXT NOT NULL,
  PRIMARY KEY (intervencion_id, sha256, actor_id)
);
CREATE INDEX subidas_sha_v2 ON subidas_v2(sha256);
CREATE TABLE evidencias_evento_v2 (
  evento_seq INTEGER NOT NULL REFERENCES eventos_v2(seq),
  sha256 TEXT NOT NULL REFERENCES blobs_v2(sha256),
  PRIMARY KEY (evento_seq, sha256)
);
CREATE INDEX evidencias_sha_v2 ON evidencias_evento_v2(sha256, evento_seq);
CREATE TABLE auditoria_v2 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fecha_utc TEXT NOT NULL,
  actor_id TEXT REFERENCES actores_v2(id),
  rol TEXT,
  peticion_id TEXT NOT NULL,
  accion TEXT NOT NULL,
  objetivo TEXT,
  resultado TEXT NOT NULL CHECK (resultado IN ('aceptado','denegado','fallido')),
  codigo TEXT,
  evento_seq INTEGER UNIQUE REFERENCES eventos_v2(seq)
);
CREATE INDEX auditoria_actor_fecha_v2 ON auditoria_v2(actor_id, fecha_utc, id);

CREATE TRIGGER eventos_v2_no_update BEFORE UPDATE ON eventos_v2
BEGIN SELECT RAISE(ABORT, 'eventos append-only'); END;
CREATE TRIGGER eventos_v2_no_delete BEFORE DELETE ON eventos_v2
BEGIN SELECT RAISE(ABORT, 'eventos append-only'); END;
CREATE TRIGGER auditoria_v2_no_update BEFORE UPDATE ON auditoria_v2
BEGIN SELECT RAISE(ABORT, 'auditoria append-only'); END;
CREATE TRIGGER auditoria_v2_no_delete BEFORE DELETE ON auditoria_v2
BEGIN SELECT RAISE(ABORT, 'auditoria append-only'); END;
```

## Adopción y plan de pruebas

1. **Registro y PWA.** Migración aditiva sobre una copia con respaldo. Conservar v1 en el perfil del esqueleto. En perfil v2, excluir rutas genéricas v1 y arrancar con catálogo inicial y dataset sintético aprobado. Para trasladar planes v1, validar solo eventos `intervencion-programada`, procesar por `rowid` y emitir planes con ID estable derivado de la fuente mediante un actor de migración. Registrar errores aparte y conservar las filas legado. La custodia empieza en v2. Dar prioridad a la cadena de campo antes de cambiar la PWA principal.
2. **Evidencia y entrega.** Integrar subida, reductor, permisos y aprobación en un corte vertical. GO cuando un teléfono con pérdida de red vuelve a sincronizar, otro dispositivo ve el hallazgo y la aprobación queda bloqueada hasta una corrección aceptada.
3. **Excel e indicadores.** Integrar por separado preparación/aplicación de filas y luego lectura/exportación con el mismo cálculo. GO al cargar un lote mixto y comprobar la misma cifra en API y XLSX. La titular asigna dueños y aprueba el contrato antes de repartir código. Si se revierte el cliente durante la adopción, conservar la BD v2, la cola y los respaldos para retomar sus escrituras.

| Nivel | Casos y oráculo |
| --- | --- |
| Unitaria · dominio | Reducir dos veces desde la misma entrada produce el mismo estado. Recorrer roles, etapas y cancelación, supervisor que participó en ejecución, cierre sin foto, crítico abierto y reapertura. Una hora de dispositivo errada conserva el orden causal. Dos horarios que solo se tocan tienen cero solape; datos ausentes mantienen evaluación indeterminada. |
| Unitaria · Excel y métricas | Hojas desordenadas, encabezado omiso/duplicado/extra, celdas fórmula, fechas leap-year inválidas, hora ausente, cruce de medianoche, ID con ceros, zona o actividad huérfana, ciclos, doble alias e ID duplicado. Verificar conteos, denominador cero, inicio exacto en cada límite, cancelación, reapertura y versiones reproducibles. |
| API · eventos | Fecha del servidor fija para varios eventos; paginación por `seq` sin huecos visibles por concurrencia y con filtro de alcance. Envío repetido idéntico conserva el ACK. Dos cuerpos con un ID o dos eventos de una misma versión producen un solo commit. Fallo entre append y proyección revierte ambos. Reconstruir y comparar cada proyección. |
| API · importación y evidencia | Preparar lote mixto sin mutar planes, aplicar solo filas aptas, repetir aplicación tras perder el ACK, aplicar frente a edición concurrente y revertir un fallo intermedio. Rechazar tamaño, tipo y hash incorrectos; reparación tras corte entre archivo e índice; privado en otro alcance; rechazo de cierre con evidencia ausente. |
| API · permisos y Excel | Verificar denegación por rol y empresa en todas las familias de rutas, auditoría de bloqueo y de aceptación única. Leer con ExcelJS la exportación, comparar filas y tipos con JSON, detectar fórmulas o enlaces, verificar mismo corte durante escritura concurrente. |
| E2E · dos sesiones | Precargar noche, activar offline, guardar checklist y foto, recargar y conservar cola. Reconectar, simular respuesta perdida y registrar una sola captura. Confirmar roles en sesiones distintas, bloqueo de recepción/aprobación y transición completa tras corrección. Crear dos ediciones de la misma versión y resolver el conflicto conservando ambas capturas. Verificar importación mixta y descarga con desglose. |
| E2E · recuperación | Abrir dos pestañas, cambiar actor con pendientes y comprobar aislamiento. Reiniciar tras un envío en vuelo. Simular cuota IndexedDB agotada, detener el proceso con SQLite ocupado y abrir ante reset. Verificar que «Guardado» y «Sincronizado» correspondan a sus confirmaciones. Probar la PWA y Web Crypto en teléfono con el certificado local. |

Reutilizar los scripts del esqueleto para unitarias y `app.request` (`npm test`) y Playwright (`eva-mem-gate -- npm run test:e2e`) una vez implementado. Fixtures mínimos **sintéticos** por caso, SQLite temporal e inyección de reloj, red, disco e IndexedDB. El encargo TMP-25 entrega este plan y el contrato.

## Rendimiento

TMP-84, medición local del 10-dic-2026. Node 22.22.1, Hono y una base SQLite temporal en WAL. El script crea 3000 intervenciones sintéticas por `POST /v2/eventos` y mide por HTTP en loopback. Verifica el total de cada listado disponible, descarta 20 lecturas de calentamiento y mide 100 lecturas secuenciales hasta recibir el cuerpo. Con un ETag disponible mide además 100 solicitudes condicionales. La lectura tras un evento es el primer GET después de cada una de las primeras 20 escrituras de la serie de SSE.

| Medida | n | p50 | p95 | Máximo |
| --- | ---: | ---: | ---: | ---: |
| `GET /v2/trabajos` antes de optimizar, supervisor | 100 | 45,21 ms | 59,72 ms | 77,48 ms |
| `GET /v2/trabajos` con caché incremental, supervisor | 100 | 4,28 ms | 6,61 ms | 7,65 ms |
| `GET /v2/trabajos` tras un evento, con caché incremental | 20 | 15,69 ms | 22,35 ms | 22,74 ms |
| `GET /v2/trabajos` condicional, respuesta 304 | 100 | 1,06 ms | 1,36 ms | 5,25 ms |
| `GET /v2/tablero` con caché, supervisor (TMP-81) | 100 | 15,75 ms | 27,35 ms | 50,23 ms |
| `GET /v2/tablero` tras un evento (TMP-81) | 20 | 201,19 ms | 249,39 ms | 257,18 ms |
| `GET /v2/tablero` condicional, respuesta 304 (TMP-81) | 100 | 0,96 ms | 1,15 ms | 1,91 ms |
| Marca del registro a notificación recibida por SSE | 100 | 2 ms | 3 ms | 6 ms |
| Inicio del POST a notificación recibida por SSE | 100 | 3,42 ms | 5,55 ms | 15,28 ms |

La base de referencia incluye la integración de TMP-58. La medición optimizada incorpora el montaje de la lectura de TMP-84. La marca del registro se fija antes del commit. Su diferencia hasta recibir el mensaje incluye el resto de la transacción y el transporte local.

```bash
eva-mem-gate -- npx tsx apps/api/scripts/medir-tiempo-real.ts
```

La consulta usa sentencias preparadas, el índice de inicio y un índice parcial para planes sin hora. La caché guarda hasta ocho colas por base, aisladas por sesión y noche, con hasta 5000 filas y 2 MiB de JSON por entrada. Tras un avance del corte en SQLite recalcula los trabajos afectados. Una entrada nueva o más de 256 eventos acumulados requieren reconstruir la cola. La respuesta lleva un ETag precalculado y conserva `Cache-Control: no-store`.

El banco de TMP-81 incorpora Tablero, Tiempo Real y las optimizaciones SQLite de TMP-86. La primera lectura de un corte construye el tablero completo. Las siguientes reutilizan los bytes UTF-8 bajo la misma sesión y rango. La caché mantiene hasta ocho entradas por conexión SQLite, con 24 MiB por entrada y 64 MiB en total. Cuando alcanza un límite total, expulsa las entradas menos recientes. Un cambio local en SQLite o un commit desde otra conexión invalida ese corte, incluidos los cambios de riesgo, catálogo y ventana. El barrido temporal aplica el tope a los trabajos solapados de la misma zona o de zonas adyacentes según R01 y publica hasta 20 conflictos o avisos por trabajo. Los trabajos con cobertura parcial incluyen el aviso «Análisis parcial» con el código `conflictos-truncados`.

### Flujo de actualizaciones

`GET /v2/flujo` emite `{ id, tipo, intervencionId, version, momento }`. El UUID del evento va en el JSON. El campo `id:` de SSE contiene el `seq` decimal del registro. `Last-Event-ID` tiene prioridad sobre `?despues=`, que permite reanudar al construir un nuevo EventSource. Si se omiten, `listo` anuncia el corte actual y la primera notificación es posterior a ese corte. `latido` mantiene la conexión activa cada 15 segundos.

Se usan las cabeceras de sesión v2 o los parámetros `actorId`, `servidorId` y `revisionPermisos` para EventSource en el mismo origen, dentro del modo simulado. El servidor revisa permisos y empresa antes de leer cada lote. Admite hasta 32 conexiones por base y seis por actor. Un POST confirmado despierta las conexiones de ese proceso. SQLite conserva el historial de reconexión y el flujo lee hasta 64 eventos por lote según la capacidad del cliente.

En la PWA, `useFlujoEventos({ actorId, intervencionId })` comparte una conexión por actor y admite el filtro opcional de una ficha y un predicado `aceptar` aplicado antes de actualizar su estado. Devuelve `ultimoEvento` y `inicio`. Cuando `inicio` cambia, el consumidor puede releer su proyección para cubrir el intervalo entre la carga inicial y el establecimiento del flujo. En desconexión, el cliente reintenta con espera creciente y usa el feed paginado `GET /v2/eventos` desde el mismo cursor. Ambos mecanismos se pausan sin red.
