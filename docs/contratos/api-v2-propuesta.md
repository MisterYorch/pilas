# API de Ventana Segura · propuesta v2

**Propuesta TMP-25 para aprobación de T-3.** Consumidores: `apps/web`, pruebas API y E2E, Excel para Power BI. Implementación prevista: `apps/api` y esquemas versionados en `packages/dominio`. [Arquitectura, SQLite y plan de pruebas](../arquitectura/BACKEND.md).

## Protocolo común

Las rutas usan `/v2` en Hono y `/api/v2` desde la PWA (el proxy elimina `/api`). `GET /salud` conserva el sondeo del esqueleto. v2 es una revisión incompatible de `/eventos`: la paginación y los eventos genéricos de v1 pertenecen al perfil legado. En un perfil v2, las escrituras y lecturas de negocio pasan por las rutas de abajo.

- Salvo `/salud`, enviar `X-Actor-Id` de la sesión simulada. Tras `GET /v2/sesion`, enviar también `X-Servidor-Id` y `X-Revision-Permisos` recibidos allí. Un cambio de contexto requiere recargar la sesión y revisar la cola del contexto previo. El alcance del actor se aplica a datos, fotos, resultados e informes.
- Cuerpos JSON de hasta 64 KiB salvo las cargas binarias indicadas. Zod estricto, UUID v4 en IDs de cliente y SHA-256 como 64 hexadecimales minúsculos. Texto de captura recortado y de 1 a 2 000 caracteres salvo indicación. UTC con milisegundos en respuestas. Entradas de instante RFC 3339 con zona explícita, normalizadas a UTC. Campos opcionales se omiten y `null` se admite solo donde se define. `seq` y los cursores son enteros SQLite positivos codificados como texto decimal, con `"0"` como cursor inicial. Las versiones de intervención son enteros JSON seguros.
- Error común `{error:{codigo,mensaje,detalles?},peticionId}`. En validación, `detalles` es `{campos:[{ruta,codigo,mensaje}]}`. Los éxitos JSON de las tablas son las formas indicadas. API, fotos y XLSX responden con `Cache-Control: no-store`. Los POST de eventos procesan una sola operación.

| HTTP | Códigos comunes y uso |
| --- | --- |
| 400 | `SOLICITUD_INVALIDA` (JSON/multipart mal formado, query o ruta inválida). |
| 401 / 403 | `ACTOR_NO_RECONOCIDO` (identidad simulada ausente o desconocida) / `ACCION_NO_PERMITIDA` (rol, segregación u origen). |
| 404 | `NO_ENCONTRADO` (recurso ausente o fuera del alcance del actor). |
| 409 | `CONTEXTO_CAMBIO` (cabeceras distintas o ausentes tras inicio de sesión). Los conflictos específicos figuran bajo cada endpoint. |
| 413 / 415 | `LIMITE_EXCEDIDO` (tamaño o presupuesto de procesamiento) / `FORMATO_NO_ADMITIDO` (tipo de carga). |
| 422 | `DATOS_INVALIDOS` (cuerpo entendible que incumple su esquema o referencias). |
| 429 | `TASA_EXCEDIDA` (presupuesto temporal de escrituras, con `Retry-After` en segundos). |
| 500 | `ERROR_INTERNO` con ID de petición y detalle en registro local. |
| 503 | `REINTENTAR` con `Retry-After` en segundos si el almacenamiento está ocupado. `EVIDENCIA_DANADA` si un archivo definitivo está ausente o corrupto. |
| 507 | `CUOTA_EVIDENCIAS` (cuota del almacén o reserva de espacio libre). |

## Sesión y sincronización

| Método y ruta | Entrada | Éxito | Error específico |
| --- | --- | --- | --- |
| `GET /salud` | Sin cuerpo | `200 {estado:"ok",instancia?}`. `instancia` se incluye si se configura `PILAS_API_INSTANCIA`. | — |
| `GET /v2/sesion` | `X-Actor-Id`, sin cuerpo | `200 {servidorId,revisionPermisos,modo:"simulado",actor,actores,nocheDemo?,empresaMantenedor?}`. `actor` y cada actor seleccionable son `{id,rol,empresa?}`. | `401` actor no inscrito. |
| `GET /v2/eventos?despues=0&hasta=…&limite=…` | Sin cuerpo. `despues` por defecto 0. `hasta` opcional. `limite` 1 a 200, por defecto 100. | `200 {eventos: EventoConfirmado[], hasta, siguiente, hayMas}`. | `400 SOLICITUD_INVALIDA` si `despues > hasta` o alguno excede el máximo actual. |
| `GET /v2/intervenciones/:id` | ID de intervención. Sin cuerpo. | `200 Proyeccion` vigente. | `404` fuera de alcance o ausente. |
| `GET /v2/conflictos?desde=…&hasta=…` | Supervisor u operador. Mismo rango civil que indicadores, sin `corte` ni cuerpo. | `200 {corteSeq,versionCatalogoReglas,decisiones}`. Calcula reglas de planificación sobre intervenciones activas cuyos intervalos intersectan el rango e incluye las de inicio o fin indeterminado cuyo día civil está en rango. `decisiones` usa la forma de aprobación y omite `sin_conflicto`. | `400` rango inválido, `403` mantenedor, `413` si hay más de 1 000 intervenciones candidatas. |
| `POST /v2/eventos` | `EventoPropuesto`. | `201 {duplicado:false,evento}`. Si se reintenta una escritura aceptada, `200 {duplicado:true,evento}` con el mismo confirmado. | `403` rol/segregación, `404` intervención fuera de alcance o ausente, `422` esquema/referencias, `409` según abajo, `413` tamaño, `415` tipo de contenido, `429` tasa. |

`GET /v2/eventos` fija `hasta=MAX(seq)` (0 si está vacío) al iniciar un ciclo. En páginas siguientes consulta `despues < seq <= hasta` por alcance y orden ascendente. Si hay más resultados visibles, `siguiente` es el último `seq` de la página. Si termina, `siguiente=hasta`, incluso si la página está vacía por el filtro. El cliente persiste cada página junto al cursor. Las escrituras posteriores al corte entran en el siguiente ciclo. La empresa de una intervención es inmutable, de modo que el filtro de alcance se aplica a todo su histórico. Ante cambio de actor, permisos o servidor, se usa otro cursor y se rehidrata desde cero.

`EventoPropuesto = {id, dispositivoId, intervencionId, versionBase, capturadoEnDispositivo, tipo, datos}`. `versionBase=0` para alta. Para el resto declara la versión sobre la cual se decidió actuar, que puede ser la esperada tras operaciones predecesoras en la cola. `EventoConfirmado = {id,seq,esquema:2,intervencionId,version,dispositivoId,capturadoEnDispositivo,sincronizadoEnServidor,tipo,datos,actor,revisionPermisos,avisos,importacionId}`. `actor` es `{id,rol}`. `avisos` es una lista de códigos (por ejemplo `RELOJ_DESFASADO` si las marcas difieren más de 24 h, incluida una captura legítima retenida varios días). En eventos internos, `dispositivoId` y `capturadoEnDispositivo` son null. `importacionId` es UUID o null.

Para aceptar, resolver actor y alcance, y consultar el ID dentro de la transacción. Si existe para la misma identidad e intervención, cotejar la huella del cuerpo validado y canonizado (propiedades ordenadas, arrays en el orden de entrada, marcas normalizadas) junto al actor. Si coincide, devolver el ACK original antes de cotejar la versión vigente. Si el contenido es distinto, `409 ID_REUTILIZADO`. Responder `409 ID_REUTILIZADO` sin detalles para otras colisiones de ID dentro de recursos visibles. Aplicar `404` si el objetivo del evento pedido está fuera de alcance. La comparación de versiones, guardas, append y actualización de proyección son atómicos. El cuerpo de un reintento conserva su ID y su versión base.

| Conflicto de registro | Detalle y resultado |
| --- | --- |
| `VERSION_DESACTUALIZADA` | `{intervencionId,versionActual,ultimoSeq}`. La captura queda en revisión y se consulta el detalle para resolverla. |
| `ETAPA_INVALIDA` | `{estadoActual,estadosPermitidos}`. |
| `ALIAS_EN_USO` | `{tipo:"orden" o "iot"}`. Un alta que converge en un ID existente se resuelve leyendo el registro existente. |
| `HALLAZGO_CRITICO_ABIERTO` | `{hallazgoIds}`. Bloquea cancelación, verificación o aprobación. No bloquea la recepción del operador ([acta CUX2-L2 r2](../orchestration/audits/acta-cux2-l2-r2-2026-12-10.md), [ADR 0012](../adr/0012-liberacion-de-via-del-operador.md)). |
| `REGLA_BLOQUEANTE` | `{versionCatalogoReglas,reglaIds}`. Bloquea aprobación. |
| `CHECKLIST_INCOMPLETA` | `{ordenes}`. Hay respuestas faltantes, ítems críticos indeterminados o un hallazgo crítico exigido por una respuesta. |
| `EVIDENCIA_PENDIENTE` | `{sha256: string[]}`. El adjunto requerido aún no quedó registrado para esa intervención y actor. Se puede subir y repetir. |

`nocheDemo` es la fecha civil de inicio de la noche operativa configurada para la instancia (`AAAA-MM-DD`). El tablero y Línea la usan como fecha inicial cuando la consulta no indica un rango o una noche. En esa instancia, Avisos se calcula sobre los planes que empiezan en esa noche operativa y mantiene el filtro `desde` sobre el instante de confirmación. Las marcas del registro conservan el reloj real.

`empresaMantenedor` es el nombre para mostrar de la empresa del actor simulado `mantenedor`. Se entrega en su sesión cuando la instancia configura `PILAS_EMPRESA_MANTENEDOR`. El alcance usa la clave normalizada de `actor.empresa`, inscrita en la base al arrancar. Un cambio de esa clave se confirma con una revisión de permisos nueva en la misma transacción.

### Cuerpos de eventos

Cada fila define el objeto `datos`. `evidencias` es lista de hashes distintos, máximo tres. Los adjuntos de un evento nuevo deben constar como subidos por ese actor para esa intervención. Los eventos de etapas referencian la evidencia y custodia ya registradas mediante la proyección. Una intervención está activa entre `planificada` y `verificada`, inclusive.

| `tipo` | `datos` propuestos por cliente | Actor y guarda |
| --- | --- | --- |
| `intervencion-planificada` | `{plan:PlanEntrada}` | Supervisor. ID nuevo, alias libres, catálogo vigente. |
| `intervencion-replanificada` | `{plan:PlanEntrada}` | Supervisor. Planificada sin actividad de campo. Conserva ID, empresa y alias reservados. |
| `intervencion-iniciada` | `{}` | Mantenedor de la empresa con intervención planificada. La proyección pasa a `en_curso`. |
| `intervencion-cancelada` | `{motivo}` | Supervisor. Planificada y sin hallazgos críticos abiertos. |
| `respuesta-checklist` | `{orden,valor,evidencias?,reemplazaEventoId?}` | Mantenedor en planificada o en curso, o supervisor hasta verificada. `valor` es booleano, número finito o texto según el ítem. Para corregir la propia respuesta se exige el ID de la respuesta vigente. |
| `hallazgo-registrado` | `{hallazgoId,clase,severidad,descripcion,ordenChecklist?,evidencias?}` | Mantenedor o supervisor en intervención activa. En aprobada, solo supervisor y con severidad crítica. ID nuevo por intervención. `clase` es `observacion\|no_conformidad`, `severidad` es `menor\|mayor\|crítica`. |
| `hallazgo-corregido` | `{hallazgoId,descripcion,evidencias}` | Mantenedor o supervisor en intervención activa. Hallazgo abierto, mínimo un adjunto. Permite registrar nueva corrección mientras siga abierto. |
| `hallazgo-cerrado` | `{hallazgoId,correccionEventoId,observacion}` | Supervisor distinto del autor de la corrección vigente. Intervención activa, hallazgo abierto y foto íntegra. |
| `entrega-registrada` | `{evidencias,observacion?}` | Mantenedor. En curso, checklist de ejecución completa si existe y mínimo un adjunto. La entrega desde planificada se conserva por compatibilidad y emite `INICIO_NO_REGISTRADO`. |
| `recepcion-registrada` | `{observacion?}` | Operador. Entregada. Un crítico abierto no la impide: el operador recibe con el crítico a la vista. |
| `verificacion-registrada` | `{observacion?}` | Supervisor ajeno a la ejecución. Recibida, sin crítico abierto y checklist de verificación completa si existe. |
| `aprobacion-registrada` | `{observacion?}` | Supervisor ajeno a la ejecución. Verificada, evidencia requerida íntegra, sin crítico abierto y sin regla que bloquee. |

Roles, fecha de servidor, cálculos y versiones efectivas los fija Hono. Los eventos confirmados de planificación añaden a `datos` `{planResuelto,checklist,versionCatalogo}`, con la versión del catálogo de importación. Los de aprobación añaden `evaluacion={versionCatalogoReglas,decisiones}`. Cada entrada de `decisiones` es `{reglaId,decision,severidad,parametros,explicacion,intervencionIds}`, con las enumeraciones de [REGLAS](../producto/REGLAS.md). En lecturas de mantenedor, ocultar IDs ajenos y emplear explicación de regla sin referencias a datos de otras empresas. Una propuesta no puede añadir campos de confirmación.

`PlanEntrada` requiere `empresa,tipo,descripcion,zona,inicio` y al menos uno de `numeroOrden,numeroIot`. `tipo` es `mantenimiento\|inspeccion\|prueba`. `inicio={fecha,hora?}`, `fin?={fecha?,hora?}`, con fecha civil `AAAA-MM-DD` y hora `HH:MM`. Opcionales: `sistema,responsable,cuadrilla:string[],codigoActividad,via,zonasEstacion,categoriaRiesgo,requiereCorteTraccion,requiereEnergia,fuente,confianza`. `zona` es código del catálogo. `via` es `1\|2\|ambas` como texto. `categoriaRiesgo` y `confianza` son `alta\|media\|baja`. Los dos campos de energía son booleanos o null (desconocido). `fuente={documento?,pagina?}` con página entera positiva. Empresa, código de zona y alias tienen máximo 128 caracteres. `planResuelto={entrada:PlanEntrada,zona:Zona,inicioUtc,finUtc,supuestos:string[]}`, con instantes null si no se pueden determinar. `Zona` e `ItemChecklist` provienen de los esquemas v1 de dominio en ESQUELETO-r2 `77329c6`.

`Proyeccion={id,version,ultimoSeq,estado,planResuelto,versionCatalogo,checklist,respuestas,hallazgos,custodia,evaluacionUltima}`. `checklist` es la copia `ItemChecklist[]`. `respuestas=[{orden,valor,actorId,rol,eventoId}]` contiene la última respuesta de cada actor e ítem. `hallazgos` incluye el cuerpo de registro más `{abierto,registradoEn,correccionEventoId,cierreEventoId,cerradoEn}`, con null si el paso falta. `custodia` es el historial de etapas con `{eventoId,tipo,actor,capturadoEnDispositivo,sincronizadoEnServidor}`. `evaluacionUltima` contiene la última evaluación de aprobación registrada o null, con el mismo filtro de empresa del feed. Los estados y las invalidaciones están en [cadena de custodia](../arquitectura/BACKEND.md#cadena-de-custodia-y-roles).

## Trabajos de la noche

`GET /v2/trabajos?noche=AAAA-MM-DD&rol=<rol>` usa la sesión común. Ambos parámetros son obligatorios y el rol debe coincidir con el del actor. La noche abarca del mediodía de Guayaquil al mediodía siguiente, con extremo superior excluido. Cuando la hora de inicio no consta, se usa la fecha informada en el plan.

Respuesta `200 {noche,rol,grupos:[{estado,total,trabajos}]}`. Los grupos incluyen conteos cero. El supervisor y el operador ven todos los estados dentro del alcance de su sesión. Para el operador aparece primero el grupo de entregadas por recibir, con los bloqueos críticos arriba. El mantenedor ve los trabajos de su empresa. Cada trabajo incluye `id,version,referencia,descripcion,empresa,sistema,zona,via,fecha,hora,confianza,checklistPendiente,hallazgosAbiertos,criticosAbiertos`. Los puntos pendientes se informan en trabajos programados o en curso para mantenedor y supervisor. Para el mantenedor se calcula su propio progreso y para el supervisor el de la lista de ejecución más avanzada. Los datos ausentes se devuelven como `null`. El esquema está en `packages/dominio/src/sincronizacion/trabajos.ts`.

## Evidencias

| Método y ruta | Entrada | Éxito | Errores específicos |
| --- | --- | --- | --- |
| `PUT /v2/intervenciones/:id/evidencias/:sha256` | `Content-Type: image/jpeg`. Bytes JPEG hasta 2 MiB y dimensiones hasta 1 600 px por lado. | `201 {sha256,bytes}` al registrar por primera vez la subida de ese actor en esa intervención, `200` al repetirla. | `403` operador, `404` intervención fuera de alcance, `413` límite, `415` tipo o estructura incompatible, `422 HASH_NO_COINCIDE`, `429` tasa, `507 CUOTA_EVIDENCIAS`. |
| `GET /v2/intervenciones/:id/evidencias/:sha256` | Sin cuerpo. | `200` bytes originales de la evidencia comprimida, `Content-Type: image/jpeg`, `Content-Length`, `X-Content-Type-Options: nosniff`. | `404` si no hay vínculo en evento visible de esta intervención, `503 EVIDENCIA_DANADA` si hay vínculo y el almacenamiento falla la comprobación. |

La subida prepara un vínculo privado al actor. Una respuesta exitosa de subida todavía no hace visible la evidencia en otras sesiones. La lectura exige un evento confirmado que contenga el vínculo. El servidor envía los bytes solo tras verificarlos y registra el acceso. `GET` se consume con `fetch` y se renderiza con una URL de objeto que se revoca al desmontar.

## Importaciones

Solo supervisor. Los límites iniciales son 5 MiB por XLSX, 32 MiB descomprimidos, hasta cuatro hojas y 5 000 filas físicas no vacías en total. Topes adicionales: 128 columnas, 4 096 caracteres por celda y 10 s para el procesamiento del libro. Los límites se contabilizan durante lectura/prevalidación, antes de admitir un libro en el proceso de análisis. La extensión, MIME y estructura ZIP/OOXML describen el formato esperado. La política de filas sigue la [plantilla v1](plantilla-importacion.md).

| Método y ruta | Entrada | Éxito | Errores específicos |
| --- | --- | --- | --- |
| `POST /v2/importaciones` | `multipart/form-data` con `archivo` (XLSX), `id` (UUID) y `versionPlantilla` (texto `"1"`). | `201 Informe` con primera página, estado `preparada`. Mismo actor, ID, hash y versión devuelven `200 Informe` con el estado persistido. | `409 ID_REUTILIZADO`. `422 LIBRO_INVALIDO` para estructura de plantilla imposible de procesar (por ejemplo hojas repetidas o ninguna reconocida). `413`, `415`, `429`. |
| `GET /v2/importaciones/:id?despues=0&limite=…` | Sin cuerpo. Posición entera desde 0; límite 1 a 200, por defecto 100. | `200 Informe`. | `404` si no existe. |
| `POST /v2/importaciones/:id/aplicar` | JSON `{revision}` igual a la del informe. | `200 Recibo` incluso si ya se aplicó. `{id,revision,aplicadoEn,filasAplicadas,filasSinCambio,filasInvalidas,corteSeq,versionCatalogo}`. | `409 INFORME_DESACTUALIZADO` con `{id,revision}` si cambió el informe o su contexto relevante. `404` si no existe. `413`, `415`, `429`. |

`Informe={id,versionPlantilla:1,versionValidador,archivoSha256,revision,estado,preparadoEn,resumen,filas,siguiente,hayMas,recibo}`. `estado` es `preparada` o `aplicada`, `recibo` es `Recibo|null`. `resumen={validas,invalidas,sinCambio,advertencias}`. `filas=[{posicion,hoja,fila,decision,avisos}]` por posición ascendente. La posición empieza en 1. `decision` es `cabecera\|valida\|invalida\|sin_cambio`. Los `avisos=[{gravedad,codigo,columna,mensaje,sugerencia}]` usan `gravedad=error\|advertencia` y `columna=null` si afecta toda la fila. `siguiente` es la última posición emitida o `despues` si la página está vacía. El encabezado no cuenta como fila de datos. `advertencias` cuenta avisos, y las tres cifras de filas son disjuntas.

Un encabezado ambiguo o que carece de una columna obligatoria invalida las filas de esa hoja con un aviso de cabecera. El informe mantiene decisiones y avisos, incluido un lote sin filas aptas. `revision` es el SHA-256 canónico de las decisiones y dependencias observadas. Al aplicar, comparar reglas efectivas, referencias, alias, versión de cada plan afectado y decisiones normalizadas. Si los valores relevantes coinciden, aplicar en orden de dependencias y conservar horas de servidor, actor y versión de la importación. El libro bruto se elimina después de preparar; se conservan hash, datos normalizados necesarios y resultado de filas. El libro con la corrección se prepara con otro UUID. Un lote con cero filas aptas devuelve un recibo con cero aplicadas.

## Indicadores y exportación

Solo supervisor. `desde` y `hasta` son fechas civiles `AAAA-MM-DD` requeridas y convierten a medianoche de Guayaquil, con límite superior exclusivo, rango positivo de máximo 31 días. Para una noche completa usar ambas fechas que cubren su ventana. `corte` opcional es `seq` decimal entre 0 y el máximo actual. Si se omite, se fija un corte al abrir la transacción de lectura. Con un corte anterior se reconstruye el mismo estado histórico del registro. Se usa el criterio `plan-aprobado-v1`. Para criterios futuros se debe indicar versión de forma explícita.

| Método y ruta | Entrada | Éxito | Errores específicos |
| --- | --- | --- | --- |
| `GET /v2/indicadores?desde=…&hasta=…&corte=…` | Query anterior, sin cuerpo. | `200 {metadatos,cumplimiento,trabajos,exclusiones,hallazgos,noConformidades}`. | `400` rango o corte inválido, `413` resultado superior a 10 000 filas de datos sumadas. |
| `GET /v2/exportar?desde=…&hasta=…&corte=…` | Misma query, sin cuerpo. | `200` XLSX. `Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`, `Content-Disposition: attachment; filename="ventana-segura.xlsx"`. | Mismos errores que indicadores. Capturar y validar instantánea antes de emitir el cuerpo. |

Los campos de datos del JSON son arrays de objetos y `metadatos` es objeto. `trabajos` incluye una fila por intervención al mismo corte con `intervencionId, referencia, descripcion, empresa, sistema, estado, estadoCustodia`. Los estados `aprobado` y `pendiente` componen los programados elegibles. `cancelado` corresponde a trabajos cancelados del período y `sin_hora` a trabajos sin inicio que quedan fuera del cálculo. El campo aditivo `estadoCustodia` conserva el estado de la intervención al corte. Permite distinguir un trabajo sin entregar de uno entregado, recibido o verificado que sigue pendiente de aprobación.

El XLSX de la versión 2 usa encabezados en palabras e incluye todas las empresas y sistemas del período y corte consultados. `Cumplimiento` contiene una fila por empresa y sistema, en el orden del JSON, seguida de la fila `Total`. El porcentaje total divide los aprobados por los programados elegibles del conjunto y queda vacío si el denominador es cero. Las claves y el corte conservan su precisión como texto. Los hallazgos se incluyen para intervenciones del rango con inicio determinado, incluso si luego se cancelaron.

| Hoja y campo JSON | Encabezados del Excel | Tipo y regla |
| --- | --- | --- |
| `Cumplimiento` · `cumplimiento` | Empresa, Sistema, Aprobados, Programados elegibles, Sin aprobar, Cancelados, Cumplimiento (%), Versión del criterio, Corte | Aprobados es `numerador` y Programados elegibles es `denominador`. Sin aprobar es la diferencia. Cancelados es `excluidas` en el rango. Cumplimiento (%) conserva el valor numérico `proporcion` con formato de porcentaje. |
| `Trabajos` · `trabajos` | ID de trabajo, Referencia, Descripción, Empresa, Sistema, Estado | Estado muestra el mismo texto que en las listas de la pantalla. |
| `Exclusiones` · `exclusiones` | ID de trabajo, Empresa, Sistema, Inicio (UTC), Código, Motivo | Código conserva `CANCELADA` para canceladas en rango e `INICIO_INDETERMINADO` para intervenciones sin instante. |
| `Hallazgos` · `hallazgos` | ID de hallazgo, ID de trabajo, Empresa, Sistema, Clase, Severidad, Estado, Descripción, Registro (UTC), Cierre (UTC), Cantidad de evidencias | Estado conserva `abierto\|cerrado`. Los tiempos son de servidor. Cierre queda vacío si sigue abierto. |
| `NoConformidades` · `noConformidades` | Mismos encabezados que `Hallazgos`. | Una fila por hallazgo clasificado como no conformidad. |
| `Metadatos` · `metadatos` | Desde (UTC), Hasta sin incluir (UTC), Zona horaria, Corte, Versión del criterio, Criterio, Sin hora de inicio, Versión de exportación | Una fila. Zona `America/Guayaquil`. Sin hora de inicio es `inicioIndeterminado`, el conteo de exclusiones sin inicio al corte. `exportacionVersion=2`. |

Ejemplo **sintético**: tres intervenciones de «Empresa Ficticia» y «Sistema A» con inicio en rango, una cancelada, una aprobada vigente y una recibida. La fila resulta `programadas=3`, `numerador=1`, `denominador=2`, `excluidas=1`, `proporcion=0.5`. Si la aprobada se reabre después del corte, el libro anterior puede regenerarse con el mismo `corte`.
