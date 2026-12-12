# Contrato · Plan preventivo, próximas fechas

Dueño · TMP-153 (PROYECTAR-PREVENTIVO)  
Consumidores · `apps/web` (pantalla `/preventivo`), `scripts/demo-sintetica.mjs`  
Versión · 1 · Estado · Propuesto  
Código · `packages/dominio/src/preventivo/index.ts` (función y tipos), `apps/api/src/rutas/preventivo.ts` (lectura)

## Forma

`proyectarPreventivo(actividades, intervenciones, desde, semanas, { inicioPlan?, diaCivilConsulta?, ventana? }): ProyeccionPreventiva` es pura y determinista.

- **Paso.** Requiere `periodicidadDias` (entero positivo). «Cada N días» tiene prioridad y suma N días exactos. Las unidades de calendario declaradas suman meses desde el ancla, acotando el fin de mes (31 ene + 1 mes = 28 feb, 31 ene + 2 meses = 31 mar). Se reconocen «Mensual», «Mensualmente», «Cada mes», «1 mes», «Cada 3 meses», «3M», de bimestral a anual con o sin «-mente», mes, trimestre, semestre y año en singular o plural, y «1 vez al año». Se ignoran mayúsculas y tildes. Si falta la unidad de calendario se conserva el intervalo en días.
- **Ancla.** El día de ejecución de la última intervención validada (`estado` `verificada` o `aprobada`), emparejada por empresa y código normalizados. Sale de `capturadoEn`. En nocturnas es la **noche de servicio** (`nocheActual`, corte a las 12:00), de modo que una captura a la 01:10 del 8 pertenece a la noche del 7. En diurnas es el día civil de Guayaquil. Para capturas sin turno se usa el día civil desde las 05:30 y la noche anterior antes de esa hora. En un empate de día gana la captura más tardía en tiempo real. El dominio también admite `fecha` civil si el llamante ya resolvió el día y omite `capturadoEn`. Sin ejecución validada con fecha, el ancla es el inicio declarado de la actividad, su primera aparición en el catálogo aplicado o el primer día que puede sugerirse. Si el ancla del plan cae dentro del período y sigue vigente al consultar, se identifica con `primeraFecha`.
- **Vencida.** El primer día que puede sugerirse es `desde`. Con `diaCivilConsulta`, las diurnas y las actividades sin turno usan el mayor entre ambas fechas. Si la primera ocurrencia cae antes de ese límite, se muestra una sola reprogramación en el límite, con `vencida: true`, la primera fecha sin ejecución en `fechaPrevista`, `diasVencida` y `ciclosPendientes` (ocurrencias anteriores al límite). Se mantienen todas las ocurrencias en plazo desde el ancla original (`cuentaDesde`), incluso si coinciden con la reprogramación. Cuando hay una reprogramación, las filas de la cadencia llevan `condicionadaAReprogramacion: true` e indican que la fecha puede cambiar al validar el trabajo vencido.
- **Turno.** `nocturno`: `inicio` a las 23:00 (cierre del servicio) del día sugerido y `fin` con `duracionMin`, que puede cruzar la medianoche (`cruzaMedianoche`) y avisar si pasa las 05:30 (`excedeApertura`). `diurno` o sin turno: sin hora; la asigna el operador.
- **Sin periodicidad numérica.** No inventa fechas: la actividad va a `sinPeriodicidad` con su `periodicidadTexto` original, aunque diga «mensual».
- **Semanas.** `semanas` bloques de 7 días desde `desde` (1 a 26). `hasta` es el primer día fuera. Orden: fecha, vencidas primero, empresa, sistema, código.

`GET /v2/preventivo?desde=AAAA-MM-DD&semanas=N` devuelve `RespuestaPreventivo` = `ProyeccionPreventiva` + `versionCatalogo`, `inicioPlan` y `actividades`.

- Lee el catálogo vigente e histórico (`catalogos_v2` e `importaciones_v2`) y las proyecciones validadas (`proyecciones_v2`). Para cada intervención toma la captura en `eventos_v2` del inicio confirmado posterior al último evento de planificación o replanificación, hasta el último evento incluido en la proyección. Si ese inicio falta, usa la entrega de la custodia vigente. Una intervención sin captura utilizable queda fuera del historial para la cadencia. `inicioPlan` resume el inicio más antiguo de las actividades que puede ver el rol. La consulta es de solo lectura.
- Por defecto, `semanas` es 8 y el período empieza en la noche operativa (`nocheActual`, corte a las 12:00, igual que el Tablero). En la consulta automática se usa el día civil de America/Guayaquil como límite para diurnas y actividades sin turno. Un `desde` explícito fija el límite para todos los turnos. La noche de demo (`PILAS_NOCHE_DEMO`) también fija ambos límites cuando no se envía `desde`.
- Permisos del tablero: cualquier rol de la sesión simulada; el mantenedor solo ve las actividades e intervenciones de su empresa.

## Errores y casos límite

- `401 ACTOR_NO_RECONOCIDO` sin actor; `409 CONTEXTO_CAMBIO` con revisión de permisos vieja; `403 ACCION_NO_PERMITIDA` si el mantenedor no tiene empresa.
- `400 SOLICITUD_INVALIDA` con fecha inexistente, `semanas` fuera de 1–26, parámetros repetidos o desconocidos.
- Sin catálogo: `200` con `actividades: 0`, `versionCatalogo: 0`, semanas vacías e `inicioPlan: null`.
- `503 REINTENTAR` si SQLite está ocupado.

## Cambios permitidos

- Compatibles (campo opcional nuevo): el dueño los hace y avisa en el ticket de cada consumidor.
- Incompatibles: ticket propio, nueva versión, consumidores migrados antes de retirar la anterior.
