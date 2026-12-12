# Escalabilidad de Pilas · TMP-86

Pilas conserva los eventos confirmados en SQLite y materializa el estado vigente de cada intervención al confirmar su escritura. El banco reproduce un año con datos inventados. El volumen, las latencias y el RSS describen esa carga en una VM compartida.

## Reproducir el banco

Ejecutar desde la raíz con Node 22 y las dependencias del lockfile instaladas.

```sh
eva-mem-gate -- node --import tsx scripts/bench/generar.mjs
eva-mem-gate -- node --import tsx scripts/bench/medir.mjs --muestras 20 --pesadas 5 --arranques 5
```

El generador escribe `sintetico.db` y `sintetico.json` en `/var/tmp/COMPUFEST/BACKEND-ESCALA/`. Usa `--directorio /var/tmp/COMPUFEST/BACKEND-ESCALA/repeticion` en ambos comandos para otra generación. `--noches 2 --porNoche 50` sirve para una prueba corta. La semilla es determinista en los planes y el contenido del registro, y el identificador de instalación de SQLite es propio de cada base. El generador guarda un lote por noche y materializa sus planes con el reductor del dominio. Las referencias de foto son hashes inventados. El escenario no guarda ni transfiere bytes de imagen.

El banco duplica la base consolidada y arranca un servidor HTTP en loopback con puerto efímero. Consume la respuesta completa y registra las muestras, el método de percentiles de rango más próximo, el tamaño del SQLite y del WAL observado y el pico RSS muestreado cada 50 ms. La suma de RSS con descendientes aproxima el coste del lector de Excel y puede contabilizar páginas compartidas dos veces. Arranque significa desde crear el proceso hasta responder `/salud`. El primer arranque sobre una copia anterior también aplica las migraciones pendientes. La proyección se lee por HTTP cuando existe la ruta y por el adaptador del registro mientras esta devuelve 501. Importar recorre preparación y aplicación de 4.999 filas de datos y un encabezado. Cada vuelta incorpora un lote nuevo al final de la corrida. Búsqueda usa el modo léxico con el modelo deshabilitado. Tablero usa diez noches, hasta 3.000 trabajos, si está disponible. El banco es secuencial y el caché del sistema de archivos se conserva entre pruebas. Si la VM está bajo presión, ejecutar por fases con `--fases lecturas`, `conflictos`, `eventos`, `busqueda`, `cumplimiento` o `importacion`. Cada invocación crea su propia copia y arranca un proceso limpio.

## Resultados medidos

El fixture produjo **109.500 intervenciones y 1.251.585 eventos** de 365 noches en 87,50 segundos. La base inicial consolidada ocupa 1.618.743.296 bytes. Se midió en una VM compartida con Intel Xeon Silver 4216, 48 CPU visibles, 25,4 GiB de RAM, Node 22.22.1 y SQLite 3.54.1.

La medición histórica de T-125 usa `cd28584` como base. Su candidata se midió en `d1aaa46` con la misma base y las migraciones 100–102. Ambos perfiles usan WAL y FULL. Para completar la medición con la memoria disponible, se ejecutaron las seis fases en procesos separados, con un heap máximo de Node de 1.536 MiB. Cada fase empezó con el mismo fixture. En Cumplimiento se escribió un plan fuera del rango para poder fijar un corte histórico anterior al corte vigente. La línea base de tablero devolvió 404 y la ficha de intervención se midió mediante su adaptador. Con pocas muestras, p95 y p99 coinciden a menudo con el máximo observado.

| Operación | Base p50 / p95 / p99 (ms) | Candidata T-125 p50 / p95 / p99 (ms) | n base / T-125 |
| --- | ---: | ---: | ---: |
| Arranque hasta /salud | 2791,53 / 2904,08 / 2904,08 | 2912,20 / 7525,22 / 7525,22 | 3 / 3 |
| Proyección por ID, adaptador | 0,14 / 0,37 / 5,03 | 0,28 / 0,96 / 2,01 | 20 / 20 |
| GET /v2/trabajos | 30,30 / 54,53 / 1143,99 | 18,40 / 46,10 / 53,51 | 20 / 20 |
| GET /v2/conflictos | 14631,64 / 15963,37 / 15963,37 | 57,52 / 128,99 / 128,99 | 5 / 5 |
| GET /v2/tablero | Ruta no disponible (HTTP 404). | Ruta no disponible (HTTP 404). | — / — |
| GET /v2/eventos, página de 100 | 4,83 / 6,87 / 14,12 | 8,04 / 12,89 / 21,37 | 20 / 20 |
| POST /v2/eventos, alta | 8,53 / 21,40 / 84,57 | 18,42 / 44,43 / 64,21 | 20 / 20 |
| POST /v2/eventos, checklist | 4,16 / 8,02 / 18,92 | 14,76 / 21,50 / 27,81 | 20 / 20 |
| Búsqueda léxica, primera consulta | 23527,90 / 23527,90 / 23527,90 | 31152,78 / 31152,78 / 31152,78 | 1 / 1 |
| Búsqueda léxica, consultas siguientes | 180,63 / 520,08 / 520,08 | 151,30 / 184,86 / 184,86 | 10 / 10 |
| GET /v2/exportar, XLSX | 16943,67 / 18374,56 / 18374,56 | 269,40 / 803,12 / 803,12 | 3 / 3 |
| GET /v2/indicadores, histórico | 17344,56 / 18158,49 / 18158,49 | 592,80 / 731,25 / 731,25 | 3 / 3 |
| Preparar Excel, 5.000 filas | 10171,66 / 10196,87 / 10196,87 | 2457,45 / 3106,59 / 3106,59 | 3 / 3 |
| Aplicar Excel, 4.999 planes | 8279,48 / 9801,68 / 9801,68 | 1757,28 / 2101,09 / 2101,09 | 3 / 3 |

| Recursos por perfil | Base | Candidata T-125 |
| --- | ---: | ---: |
| Base consolidada inicial | 1543,8 MiB | 1543,8 MiB |
| Base consolidada después de importar | 1608,9 MiB | 1627,7 MiB |
| Máximo WAL muestreado | 21,0 MiB | 22,4 MiB |
| Máximo RSS muestreado de la API | 1454,3 MiB | 1243,4 MiB |
| Máximo RSS de API y descendientes | 1454,3 MiB | 1243,4 MiB |
| Máximo RSS del banco | 195,9 MiB | 210,3 MiB |

Conflictos pasó de 15.963 a 129 ms p95 y la exportación pasó de 18.375 a 803 ms p95. Preparar y aplicar Excel quedaron en 3106,59 y 2101,09 ms p95. El primer uso de Búsqueda tardó más en una observación por perfil. Las consultas siguientes y la memoria máxima de la fase bajaron. El p95 de ambas escrituras subió en la corrida de la candidata de T-125. El coste observado incluye los índices adicionales y la carga de la VM compartida.

El primer arranque de la candidata de T-125 tardó 7,53 s e incluyó las migraciones sobre el año completo. Los siguientes tardaron 2,91 y 2,79 s. Verificar el tiempo de migración en una copia antes de programar el mantenimiento.

### r3 sobre main

La comparación nueva usa `origin/main@789598f` como base y `6f746bb` como candidata. Ambos perfiles corrieron el mismo `scripts/bench/medir.mjs` sobre copias del mismo año sintético, con Node 22.22.1, SQLite 3.54.1 y sincronización FULL. Cada fase arrancó una API en su propia copia.

```sh
for fase in conflictos importacion cumplimiento; do
  eva-mem-gate -- env -u SQLITE_SYNCHRONOUS NODE_OPTIONS=--max-old-space-size=1536 \
    node --import tsx scripts/bench/medir.mjs --fases "$fase" --muestras 30 --pesadas 8 --arranques 1
done
```

| Operación | Muestras por perfil | main p50 / p95 (ms) | r3 p50 / p95 (ms) |
| --- | ---: | ---: | ---: |
| GET /v2/conflictos | 30 | 53,87 / 124,34 | 45,53 / 90,10 |
| Preparar Excel | 8 | 2263,24 / 2802,32 | 2397,80 / 2857,09 |
| Aplicar Excel | 8 | 1638,18 / 1914,20 | 1887,78 / 2909,28 |
| Preparar + aplicar el mismo Excel | 8 | 3919,38 / 4685,71 | 4347,80 / 5142,40 |
| GET /v2/exportar, XLSX (control) | 8 | 208,18 / 1103,19 | 235,47 / 1401,66 |
| GET /v2/indicadores, histórico (control) | 8 | 449,19 / 838,36 | 491,78 / 2181,11 |

El p95 de Conflictos pasó de 124,34 a 90,10 ms en esta corrida. El total de Excel calcula percentiles después de sumar la preparación y la aplicación de cada libro, con 4.999 filas de datos y un encabezado. El banco usa alias nuevos. La reimportación y la detección de informes desactualizados se comprueban en las pruebas de API.

Exportación e Indicadores sirven de control porque ambos perfiles ejecutan el mismo código en esas rutas. Sus colas variaron en la VM compartida. Con ocho muestras, el p95 es el máximo observado. Los primeros arranques de las tres fases, con las mismas migraciones pendientes sobre cada copia, se situaron entre 18,14 y 31,41 s en main y entre 17,23 y 22,89 s en r3.

Importación se repitió con el mismo comando para esa fase, ejecutando primero r3 y después main para comprobar el efecto del orden de ejecución.

| Operación | Muestras por perfil | main p50 / p95 (ms) | r3 p50 / p95 (ms) |
| --- | ---: | ---: | ---: |
| Preparar Excel | 8 | 2429,82 / 3665,01 | 2306,19 / 3530,89 |
| Aplicar Excel | 8 | 1927,98 / 3168,18 | 1766,12 / 4223,32 |
| Preparar + aplicar el mismo Excel | 8 | 4336,73 / 6833,20 | 4133,83 / 6901,58 |

La mediana del tiempo total de Excel subió en la primera corrida y bajó en la segunda. El p95 de aplicación subió en ambas y el p95 total quedó cerca del de main en la repetición. Estas muestras no establecen una mejora de latencia de importación. La preparación sí agrupa las lecturas y reduce el número de sentencias de inserción a una por bloque de hasta 100 filas.

## Carga concurrente

TMP-98 ensayó una API en loopback con una copia desechable del año sintético descrito arriba: 109.500 intervenciones y 1.251.585 eventos previos. SQLite operó en WAL con `synchronous=FULL` sobre disco local. El banco configura `SSE_MAX_CONEXIONES=500`. El servidor conserva 32 conexiones por base de forma predeterminada y seis por actor. La variable admite enteros de 1 a 500 y un valor inválido restaura el límite predeterminado.

Desde la raíz, con Node 22 y las dependencias de `npm ci`. Si falta el fixture de 365 noches, créalo con el generador de esta página bajo la misma compuerta de memoria y en una unidad de usuario.

```sh
systemd-run --user --wait --pipe --working-directory="$PWD" \
  eva-mem-gate -- env NODE_OPTIONS=--max-old-space-size=512 node scripts/bench/carga/medir.mjs
```

La API del banco escucha en loopback y pide un puerto efímero (`PORT=0`). Reserva espacio para la copia de SQLite y su WAL. Para una corrida reducida, añade `--fases sse-50,reconexion --segundos 2`. Cada corrida escribe `resumen.json` y un JSON comprimido por fase en un directorio nuevo bajo `/var/tmp/COMPUFEST/BACKEND-CARGA/`. Con `--salida` puedes elegir otro directorio escribible fuera de los árboles de trabajo del repositorio, sin enlaces simbólicos. La copia de SQLite se elimina al terminar.

### Método

- **Flujo y escrituras.** Cada fase abre 50, 200 o 500 flujos de actores sintéticos distintos y ofrece 10, 25 o 50 POST/s durante 20 segundos. Dos supervisores con dispositivos distintos compiten por la versión cero de cada nueva intervención. La mitad de los suscriptores son mantenedores de la empresa del lote. El banco compara el UUID y el `seq` de cada aviso contra SQLite y exige orden estrictamente creciente. Cada par debe producir un 201 y un 409 `VERSION_DESACTUALIZADA` que indique la versión y el `seq` ganadores.
- **Latencias.** SSE mide desde la marca del registro, puesta antes del commit, hasta que el cliente termina de leer el aviso. HTTP mide desde el envío hasta completar y parsear el cuerpo. Los percentiles son de rango más próximo. Se cuentan los avisos visibles que faltan al vencer la espera de entrega.
- **Reconexión.** Se cierran 200 conexiones con el mismo corte guardado. Tras 150 nuevas confirmaciones se reconectan a la vez con `despues=` y reciben también un evento en vivo. La recuperación mide desde la apertura del socket hasta el aviso que completa el historial pendiente.
- **Excel.** Un supervisor consulta el mismo rango de diez noches, con 3.000 trabajos y descarga completa, antes de importar y durante la preparación y aplicación de 4.999 filas de datos. El banco ofrece una lectura cada 200 ms, con hasta cuatro solicitudes en vuelo. El Excel usa otra fecha y permite comprobar que las lecturas conservan el rango pedido.
- **Recursos.** Muestreo cada 100 ms del RSS y los descriptores de la API y sus descendientes, del RSS del banco y del tamaño físico del WAL. El porcentaje de CPU representa el consumo medio respecto de un núcleo durante la fase. Sumar RSS puede contar páginas compartidas más de una vez.

### Resultados del 10 de diciembre de 2026

Corrida sobre `633d8f0`, Node 22.22.1, SQLite 3.54.1, ext4 y una VM compartida con Intel Xeon Silver 4216 y 48 CPU visibles.

| SSE simultáneos | POST/s ofrecidos | 201 / 409 válidos / otros | POST p50 / p95 / p99 (ms) | SSE p50 / p95 / p99 (ms) | Avisos recibidos / esperados | Perdidos / fuera de orden |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 50 | 10,00 | 100 / 100 / 0 | 26,08 / 44,59 / 99,99 | 66 / 78 / 90 | 5.000 / 5.000 | 0 / 0 |
| 200 | 25,00 | 250 / 250 / 0 | 28,35 / 51,02 / 70,16 | 77 / 97 / 112 | 50.000 / 50.000 | 0 / 0 |
| 500 | 49,98 | 500 / 500 / 0 | 58,03 / 192,15 / 443,23 | 92 / 157 / 189 | 250.000 / 250.000 | 0 / 0 |

Los 200 móviles recibieron 30.200 avisos entre recuperación y flujo en vivo. El tiempo hasta recuperar los 150 pendientes por móvil fue 127,48 / 208,47 / 212,80 ms (p50 / p95 / p99), con 0 avisos perdidos y 0 fuera de orden.

| Tablero con 3.000 trabajos | Lecturas | p50 / p95 / p99 (ms) |
| --- | ---: | ---: |
| Control antes de Excel | 12 | 46,28 / 60,45 / 60,45 |
| Durante la preparación | 13 | 55,47 / 1.328,32 / 1.328,32 |
| Durante la aplicación | 5 | 2.703,08 / 2.978,84 / 2.978,84 |
| Después de aplicar | 1 | 34,98 / 34,98 / 34,98 |

Todas las lecturas devolvieron HTTP 200 con 3.000 trabajos. Preparar el Excel tardó 2.740,97 ms y aplicar sus 4.999 planes tardó 2.852,69 ms. Con pocas lecturas, p95 y p99 coinciden con el máximo. El p95 del tablero excedió los 50 ms en el control de esta corrida y creció hasta 2,98 s durante la aplicación.

| Fase | CPU API (% de un núcleo) | RSS pico API / total (MiB) | WAL pico (MiB) | Descriptores pico API |
| --- | ---: | ---: | ---: | ---: |
| Arranque | 71,8 | 299,6 / 394,7 | 22,7 | 33 |
| sse-50 | 17,7 | 263,2 / 357,1 | 22,7 | 85 |
| sse-200 | 42,1 | 261,5 / 396,7 | 22,7 | 236 |
| sse-500 | 68,1 | 272,7 / 463,1 | 22,7 | 550 |
| reconexion | 41,5 | 280,9 / 491,4 | 22,7 | 238 |
| importacion | 75,6 | 434,8 / 684,1 | 22,7 | 58 |

### Cuello de botella y decisión de piloto

Con el límite de 500 habilitado y antes de ajustar la consulta SSE, el tramo de 50 clientes y 10 POST/s registró 174 intentos sin respuesta HTTP válida de 200 y un p95 SSE de 2.444 ms sobre los avisos recibidos. SQLite empezaba por el índice de empresa, abría su historial y ordenaba el resultado. El flujo por empresa ahora recorre por `seq` y luego comprueba la empresa de cada aviso. La comprobación de sesión consulta por ID el actor vigente en cada lectura. Las pruebas de API fijan el plan de consulta y comprueban la revocación de acceso al cambiar la empresa o revisión de permisos.

Con el plan corregido, el tramo de 500 clientes y 50 POST/s aún registró 134 intentos sin respuesta HTTP válida. La versión de la tabla agrupa los avisos de nuevos commits en ventanas de 50 ms y comparte hasta 32 lotes de hasta 64 avisos durante un turno del bucle de eventos. Cada lote se identifica por alcance de empresa y rango de secuencias. Cada cliente conserva su cursor, su control de contrapresión y la revalidación de su sesión.

Las ráfagas fueron cortas y el cliente compartió la VM con el servidor. El banco mide HTTP local con datos inventados, sin proxy, TLS, radio móvil, fotos ni renderizado de navegador. Solo se ensayó un libro y un rango de tablero. El presupuesto de extremo a extremo requiere medir también la latencia hasta la pantalla. [ADR 0011](../adr/0011-tablero-de-trabajos.md).

Para el piloto, abrir la evaluación del adaptador Postgres si se necesitan dos instancias escritoras, si se superan 10.000 eventos confirmados diarios durante dos semanas o si, al repetir la carga pico durante 15 minutos en el equipo del piloto, aparecen `SQLITE_BUSY` sostenidos o se incumple el p95 de 50 ms de Tablero por espera del escritor. Medir por separado el bloqueo del proceso durante la aplicación de Excel. Ese trabajo síncrono requiere aislarse de las lecturas para que el cambio de motor pueda mejorar el tramo de importación.

## SQLite y proyecciones

La serie **100–109** corresponde a TMP-86. La 100 sustituye el índice homónimo de la 096 por un índice parcial compuesto para `GET /v2/trabajos`. La rama que lee un inicio UTC determinado usa `proy_inicio_v2` para la noche semiabierta de mediodía a mediodía de Guayaquil. La rama de inicios indeterminados busca por fecha civil declarada con `proy_noche_sin_hora_v2`. `EXPLAIN QUERY PLAN` verifica el rango del primer índice y la igualdad en la expresión de fecha del segundo.

`proyecciones_v2` ya contiene instantáneas por intervención, escritas con identidad, versión y último `seq` en la misma transacción que el evento. La vista de una noche se construye al leer las filas de esa noche, sin precargar el año ni duplicar las instantáneas en otra tabla. `createApp` aplica migraciones pendientes y el arranque normal no recorre el historial. Un reproceso de recuperación debe reproducir el registro en otra tabla o en una copia, por páginas de `seq` hasta un corte fijo, validar versiones y estado y sustituir la proyección solo tras verificar paridad. El procedimiento de recuperación sin concurrencia queda para el piloto.

WAL permite simultanear lectores y un escritor en el mismo host. `cache_size=-16384` fija una sugerencia de 16 MiB de caché de páginas por conexión, adicional al heap de Node, los hilos y el caché del sistema. `synchronous=FULL` protege el ACK de captura frente a fallos de alimentación en el almacenamiento que cumple `fsync`. `SQLITE_SYNCHRONOUS=NORMAL` habilita el perfil de pruebas sintéticas. En WAL conserva consistencia tras recuperar la base, con el riesgo de perder commits recientes tras un fallo de alimentación o del sistema operativo. Un teléfono puede retirar de su cola un evento ya confirmado, por lo que el perfil operativo mantiene `FULL`. [PRAGMA synchronous y cache_size](https://sqlite.org/pragma.html), [SQLite WAL](https://sqlite.org/wal.html).

En una prueba adicional de 30 noches con 100 solicitudes HTTP por tipo, FULL y NORMAL registraron 26,72 y 16,59 ms p95 para el alta y 18,18 y 11,54 ms p95 para el checklist. El p99 del checklist fue 21,87 y 23,69 ms respectivamente. Fue una prueba secuencial con la variante de ensayo y la misma VM.

Una conexión síncrona de better-sqlite3 bloquea durante la consulta o transacción que ejecuta. Con mayor concurrencia hay que observar esperas del escritor, latencia de loopback frente a red, cola de importación, edad del lector más lento, checkpoints y crecimiento del WAL. La base y el WAL van en disco local. Un lector prolongado puede impedir truncar el WAL. Una sola API puede atender a varios teléfonos y supervisores por HTTPS. [SQLite WAL](https://sqlite.org/wal.html).

El feed `GET /v2/eventos` ya pagina por `seq` con corte fijado y el informe de importación con `posicion`. Trabajos tiene un rango nocturno y devuelve grupos completos. Conflictos mantiene el límite de 1.000 candidatas y depende del conjunto completo del rango para detectar cruces. Una paginación de resultados de tablero o de grupos de Trabajos requeriría acordar orden estable, corte, total y efectos de cambios entre páginas.

## Cambios de la API

Se verificaron los estados HTTP, el contenido y el orden de las respuestas sobre un fixture de 30 noches. La comparación incluyó Conflictos, Cumplimiento actual e histórico, dos búsquedas y la preparación de un Excel mixto.

- **Conflictos.** Las fechas civiles declaradas acotan los planes v2 antes de abrir sus proyecciones. Se incluye la noche anterior y se conservan trabajos anteriores con fin explícito dentro del rango o posterior. El motor vuelve a determinar la intersección con la ventana efectiva. La consulta por rango usa ambos índices civiles de la 102 y conserva el orden por `rowid`. Cuando coexisten planes v1, la lectura conserva la precedencia v2 sobre copias del plan legado. La clave usa una tupla para mantener separados los identificadores que contienen `|`.
- **Cumplimiento.** Para el corte vigente, usa las proyecciones del rango y lee los detalles de cancelación y correcciones de las intervenciones candidatas. En cortes anteriores, localiza con índices parciales el último plan visible y reproduce solo el historial de candidatas. Los inicios indeterminados permanecen incluidos globalmente. La prueba desplaza un plan fuera del rango y verifica ambos cortes.
- **Importación.** Consulta en conjunto los alias y planes referenciados en el libro. Prepara el informe con bloques de hasta 100 filas en la misma transacción. Aplicar revalida el informe y confirma juntos el catálogo, los eventos y el recibo. La inspección del ZIP ya lee por flujo con límites; ExcelJS todavía materializa el libro validado en el proceso acotado. Un lector de celdas por flujo debe preservar fechas, notas, rechazo de fórmulas, enlaces y combinaciones antes de sustituir ese paso.
- **Búsqueda.** Lee únicamente la entrada del plan y el checklist desde SQLite y calcula la huella del corpus por lotes. La puntuación BM25 y el orden de desempate siguen en el motor de dominio. La construcción del corpus sigue leyendo todo el alcance de búsqueda al primer uso. El coste de la vectorización se mide por separado cuando el piloto disponga del modelo local.

## Crecimiento a Postgres

Mantener Hono, el reductor de dominio y las rutas v2. La interfaz interna del repositorio debe confirmar eventos idempotentes junto con su proyección y auditoría, leer páginas visibles a un corte fijo y consultar la proyección de una intervención o rango. `registro-v2.ts` ya concentra las dos primeras operaciones y la lectura individual en el código SQLite. La importación y las consultas usan SQL directo y tendrían que adoptar la misma interfaz con operaciones de lote y lectura al corte cuando exista el segundo adaptador. El contrato de almacenamiento incluye versiones consecutivas por intervención, identidad de reintento, visibilidad por empresa, secuencias decimales y atomicidad entre evento, vínculos y auditoría.

En Postgres, bloquear la intervención al validar su versión y hacer efectivos los eventos y su proyección en una transacción. El cursor de sincronización requiere que una secuencia visible no pueda quedar por delante de un evento que vaya a confirmar luego con un número inferior. Un contador transaccional bloqueado hasta el commit puede ordenar la publicación; el piloto de Postgres debe medir esa sección crítica. Para lecturas de varias consultas al mismo corte, utilizar una instantánea coherente de transacción. Antes del cambio, copiar durante una ventana de mantenimiento y comprobar eventos, versiones, hashes, proyecciones y respuestas de las rutas contra la misma batería en ambos motores. Preservar `servidorId` solo si se conserva el historial, el último `seq`, el alcance de la sesión y la semántica de reintentos. [Aislamiento de transacciones de Postgres](https://www.postgresql.org/docs/current/transaction-iso.html).

**Umbral de revisión propuesto, sin validar en carga.** Probar el adaptador Postgres al superar 10.000 eventos confirmados diarios durante dos semanas, cuando hagan falta dos instancias de API capaces de escribir o cuando la prueba con varios supervisores exceda el presupuesto de latencia o registre contención sostenida. El número diario activa la revisión y la medición de capacidad se hace en el piloto. Medir ráfagas de reconexión de móviles y cargas de Excel concurrentes para fijar los objetivos del piloto.

## Retención, evidencia y copias

- Definir con el Metro plazo, acceso, retención legal y borrado autorizado. Como supuesto inicial, evaluar 12 meses de datos consultables en caliente. Archivar por período en almacenamiento interno cifrado con manifiesto de rangos de `seq`, esquema, hash y catálogo. Validar informes de prueba al mismo corte antes de abrir una política de eliminación.
- El historial es append-only. Antes de retirar un período de la base caliente, resolver la rehidratación de proyecciones, la exportación histórica y las exclusiones globales sin fecha. Si un dispositivo vuelve con un cursor anterior al primer evento disponible, el contrato actual necesita un flujo de recuperación negociado antes de aplicar el archivo. Mantener el acta, la evidencia y sus vínculos como unidad.
- C-INSPECCIÓN almacena JPEG externos por SHA-256 bajo `EVIDENCIAS_DIR`. La candidata de ese corte limita cada foto a 2 MiB y 1.600 px por lado, valida la integridad y guarda hashes, tamaño y referencias en SQLite. El contrato de eventos admite hasta tres hashes por evento. Validar la rama integrada antes de un piloto, fijar cuota en bytes y tasa de subida según los dispositivos reales, y verificar la prueba de disco lleno y la recuperación de objetos huérfanos.
- Para una copia consistente, congelar escrituras o fijar un corte operativo y suspender el recolector de blobs. Usar la API de backup de SQLite para obtener una instantánea. Copiar los JPEG referenciados por ese corte y verificar tamaños y hashes contra el índice SQL. Registrar hora, versión de migración, rango de secuencias y resultado. Conservar las copias cifradas y con permisos acotados en almacenamiento institucional. [SQLite Online Backup API](https://sqlite.org/backup.html).
- Restaurar en otro directorio y verificar `integrity_check`, `foreign_key_check`, eventos máximos, proyecciones, informe de un corte conocido y una muestra de fotos verificadas. Ensayar recuperación ante disco dañado, reinicio durante una importación y pérdida de un nodo. Acordar la pérdida máxima tolerable y el tiempo de recuperación antes de fijar la frecuencia y rotación.

## Piloto

Usar infraestructura y almacenamiento aprobados por el Metro, HTTPS con identidad institucional, roles de empresa verificados, revocación y bitácora operativa. Ensayar con varias cuadrillas y supervisores desde la misma red y después con reconexiones escalonadas. Registrar p95 y p99 por operación, liberaciones exitosas, duplicados, atrasos de sincronización, espera de escritor, memoria, WAL y bytes de fotos por noche. Incluir importaciones mixtas, consultas largas, retención, reposición de una copia y cierre con evidencia en el mismo turno. Contrastar esos datos con el supuesto de volumen y con el presupuesto del tablero del ADR 0011.
