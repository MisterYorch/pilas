<!-- Investigación pública (TMP-22, T-26). Guía obligatoria para los cortes de UI. -->
# Patrones de UX para Ventana Segura

**TMP-22 · Para el primer minuto de Gavel:** abrir en Noche, señalar el cruce de dos trabajos y abrir su explicación. Pasar al teléfono en modo avión, responder un ítem y guardar el hallazgo con foto. El guardado local explica lo que se verá después: sincronización confirmada y aprobación bloqueada hasta verificar el cierre.

Todas las órdenes, zonas, horas, personas, cantidades y textos de ejemplo de Ventana Segura son inventados. Los ejemplos de otras apps provienen de pantallas públicas, documentación o fichas de producto, según se indica. El análisis describe interacciones observables o documentadas. Las medidas y decisiones propuestas para Ventana Segura proceden de su diseño y sus contratos. Véase también [las 15 reglas de revisión](ANTI-SLOP.md).

## 1. Checklist en campo con una mano · A3 y A4

**Referencias**

- **SafetyCulture · Inspections, pregunta en móvil.** La guía muestra respuesta, nota, foto, anotación sobre la imagen y acción vinculadas a la pregunta. El punto inspeccionado mantiene su contexto mientras se adjunta evidencia. [Guía de campo ilustrada](https://assets.ctfassets.net/wum34wy9buzj/2JsRvVzB5bv6GZtCWiy8eg/757d2dd0eac8e678b30a34c77cf0fa00/SafetyCulture___Frontline_User_Training_Guide__Two_Page____Nov_24_-Generic_Version-_.pdf#page=2)
- **Procore · Inspections en iOS, detalle del ítem.** La respuesta puede exigir foto u observación. Comentario y cámara quedan asociados al ítem, incluso al trabajar sin conexión. [Realizar una inspección en iOS](https://support.procore.com/procore-mobile-ios/user-guide/inspections-ios/tutorials/perform-an-inspection-ios)

**Propuesta**

1. Abrir la intervención ya descargada. Mostrar activo, sección y «3 de 8 puntos respondidos · 1 crítico pendiente». Usar el avance para orientar, con los críticos pendientes siempre visibles.
2. Mostrar una pregunta de la checklist derivada del plan. Marcar «Punto crítico» junto al enunciado. Apilar «Cumple», «No cumple» y «No aplica» con objetivos de 56 px y 12 px de separación en Modo Túnel. Dejar «Siguiente punto» al pulgar, a 64 px.
3. Al elegir «No cumple», conservar la respuesta y abrir el hallazgo en ese punto. Mostrar «Añade una foto y describe lo que encontraste». Ofrecer «Tomar foto», «Elegir foto» y «Añadir nota». Si se incorpora «Marcar en la foto», conservar el original y registrar la copia anotada como evidencia adicional.
4. Si falta la foto obligatoria, permitir «Guardar borrador» e indicar «Falta la foto del hallazgo crítico». Con evidencia completa y persistencia confirmada, mostrar «Hallazgo guardado en este teléfono» y conservar el regreso al punto. Si se cancela la cámara, conservar la respuesta y la nota.

**Comprobación propuesta:** con una mano y modo avión, cancelar la cámara, volver a tomar la foto y reabrir la inspección. El punto conserva respuesta, nota y evidencia. El contador diferencia puntos respondidos de hallazgos cerrados.

## 2. Trabajo sin conexión, cola, conflicto y reintento · A4 y A5

**Referencias**

- **Fieldwire · Barra superior y panel de proyectos móvil.** La barra distingue sincronización activa y el panel separa proyectos habilitados para sincronizar. La guía de iOS advierte que una reinstalación puede perder cambios que aún están en la cola. [Guía de sincronización](https://help.fieldwire.com/hc/en-us/articles/360043052832-Field-Guide-to-Syncing) · [Diagnóstico en iOS](https://help.fieldwire.com/hc/en-us/articles/360040415932-How-to-troubleshoot-Sync-issues-on-an-iOS-device)
- **MaintainX · Work Orders, modo sin conexión.** Prepara una caché de órdenes y contempla sincronización manual o automática al volver a tener conexión. Sirve para distinguir preparación previa del envío posterior. [Trabajar sin conexión](https://help.getmaintainx.com/offline-mode)
- **Microsoft Word · Conflicto de carga, vista de revisión.** Ante una edición concurrente que requiere intervención permite revisar y decidir sobre cambios concretos. Es una analogía de conciliación, con un dominio distinto al de una inspección. [Errores de coautoría](https://support.microsoft.com/en-us/word/troubleshoot-common-coauthoring-errors)

**Propuesta**

1. Antes de entrar al túnel, confirmar qué se descargó con «Inspección disponible sin conexión». Al guardar, persistir respuesta, adjuntos y su referencia de cola antes de anunciar éxito. Mostrar «Sin red · 1 en cola».
2. Al tocar la barra, abrir la cola por orden, tipo de cambio y hora. Cada operación muestra «En cola», «Enviando», «Reintento pendiente» o «Requiere revisión». Separar conexión del teléfono y disponibilidad del servidor.
3. Cuando vuelva la red, reintentar con el mismo identificador de operación. Ante fallo temporal, ofrecer «Reintentar envío» y conservar la evidencia. Si el servidor recibió el hallazgo y falta el adjunto, mostrar «Hallazgo recibido · Foto pendiente». Confirmar «Sincronizado» después del acuse de la operación completa.
4. Si cambió el estado remoto, separar ese caso del fallo de red. Mostrar «La intervención cambió mientras estabas sin red», ambas versiones con hora y autor si están disponibles, y «Revisar cambios». Mantener la evidencia local y registrar la conciliación como un evento nuevo, con el permiso correspondiente.

**Comprobación propuesta:** guardar sin red, recargar, restaurar conexión y simular pérdida del acuse. Reintentar sin duplicar la operación. Simular luego una edición remota incompatible y verificar que la revisión conserva ambos cambios y que una evidencia pendiente sigue visible.

## 3. QR para abrir un activo · Acceso opcional a A3 y A4

**Referencias**

- **SafetyCulture · Cámara del móvil → perfil del activo.** La etiqueta lleva al activo y desde allí se puede iniciar una inspección o una acción con el contexto precargado. [Guía de activos con QR](https://assets.ctfassets.net/wum34wy9buzj/2JsRvVzB5bv6GZtCWiy8eg/bb5d1f9e34e4adc83ee3de05686807a1/SafetyCulture___Frontline_User_Training_Guide.pdf#page=17)
- **MaintainX · Inicio, Scan Code → detalle.** Ofrece el escáner desde inicio y desde el contexto de una orden. Vincula un activo a una acción sin escribir su identificador. [Escaneo y ficha de activos](https://help.getmaintainx.com/about-qr-codes-and-barcodes) · [Diferencias entre móvil y web](https://help.getmaintainx.com/mobile-vs-web-overview)

**Propuesta**

1. Junto a «Buscar por código», ofrecer «Escanear QR». Pedir cámara al pulsar y mantener el acceso manual disponible dentro del escáner.
2. Resolver un identificador reconocido de la app contra el catálogo local cuando esté disponible. Mostrar identidad y zona antes de abrir una inspección: «EQ-042 · Zona de prueba B». Con varias intervenciones, mostrar las asociadas y dejar que el usuario elija.
3. Distinguir los fallos. «No pudimos leer el QR. Acércalo al recuadro o escribe el código». «Este código no está descargado. Búscalo cuando recuperes la conexión». Con permiso denegado: «Permite el acceso a la cámara o escribe el código».
4. Comprobar que abrir la ficha carece de efectos sobre el estado de la orden. Para la demo, mantener la entrada por la intervención ya descargada. El QR puede entrar después de verificar cámara y caché en el dispositivo.

**Comprobación propuesta:** probar un QR conocido, uno ajeno, código válido fuera de caché y cámara denegada. La ficha abre solo con una coincidencia reconocida. El acceso manual permite seguir cuando el activo está descargado.

## 4. Aprobación con firmas y bloqueos · A5

**Referencias**

- **Fieldwire · Inspection Request, firma y cambio de estado.** El formulario muestra resultados de aprobación, permite exigir firmas y registra la hora de cada firma. Al enviar, las transiciones a un estado no editable requieren los campos obligatorios. [Formulario de inspección](https://help.fieldwire.com/hc/en-us/articles/360004919952-Introduction-to-Inspection-Request-Forms) · [Envío de formularios](https://help.fieldwire.com/hc/en-us/articles/360022921832-How-to-publish-submit-export-and-or-share-one-or-multiple-Forms)
- **Procore · Submittals, revisión secuencial.** El flujo identifica quién tiene el turno de responder, pasa al siguiente responsable y permite devolver una presentación que requiere corrección. [Revisión secuencial](https://v2.support.procore.com/product-manuals/submittals-project/tutorials/mass-review-the-submittals-in-a-package-with-submittal-workflow/) · [Flujo de devolución](https://en-ca.support.procore.com/products/online/user-guide/project-level/submittals/best-practices-submittals)

**Propuesta**

1. Mostrar tres eslabones con rol, responsable, hora y estado. La secuencia visible es Mantenedor «Entregar» → Operador «Recibir» → Supervisor «Verificar» y «Aprobar entrega». Indicar el próximo responsable desde el inicio.
2. En cada confirmación, presentar orden y evidencia que se firma, con el aviso «Rol simulado». Ejemplo de confirmación: «Confirmar recepción de OT-DEMO-12». Registrar responsable simulado, rol, acción, hora y referencia a la evidencia. En la demo la firma es una confirmación registrada.
3. Mantener «Aprobar entrega» visible y enfocable cuando esté bloqueado. Mostrar al lado «Entrega bloqueada · Hallazgo H-DEMO-04 abierto» y ofrecer «Ver hallazgo». Mantener por separado los bloqueos por secuencia, rol, evidencia pendiente y hallazgo crítico.
4. Tras registrar la corrección con evidencia, el supervisor verifica el cierre. Volver a evaluar requisitos y mostrar «Puedes aprobar la entrega» si el servidor confirma el estado. Conservar las decisiones previas y la hora de cada paso en la cadena.

**Comprobación propuesta:** intentar aprobar antes de recibir, desde otro rol y con un crítico abierto. Corregir con evidencia confirmada, verificar y aprobar. Comprobar que la cadena conserva las confirmaciones y que un cambio concurrente reevalúa el bloqueo.

## 5. Planificador de espacio y tiempo con conflictos · A2

**Referencias**

- **Notion Calendar · Calendarios superpuestos y disponibilidad.** Permite ver varias agendas sobre el mismo eje y bloquear el tiempo ocupado entre calendarios. La escala común facilita comparar ocupaciones. [Calendarios y eventos](https://www.notion.com/help/manage-your-calendars-and-events) · [Disponibilidad y bloqueos](https://www.notion.com/help/availability-blocking-and-time-zones)
- **EUROCONTROL Network Manager · Traffic Counts → Regulations → Flight List.** Una consulta por volumen de tráfico y período lleva al gráfico, la restricción aplicada y los vuelos afectados. El gráfico da contexto y la lista permite identificar qué casos requieren atención. [Manual público de Traffic Counts](https://www.nm.eurocontrol.int/HELP/Traffic_Counts.html)
- **AIMS Crew Management · Crew Tracking.** La ficha del proveedor documenta detección de vuelos sin tripulación, asignaciones fuera de reglas y cambios que requieren aviso. Referencia funcional de planificación de tripulación, con evidencia de producto sobre la detección. [Ficha oficial de sistemas AIMS](https://aims.aero/dl/aims_core_systems_brief_description.pdf#page=2)

**Propuesta**

1. Abrir «Noche» en la fecha de inicio de la ventana. Alinear horas en horizontal y tramos en vertical. Mostrar empresa como texto del trabajo y anclar el encabezado de tramo en pantallas estrechas. En el cruce de medianoche, rotular el cambio de fecha.
2. Marcar la intersección con trama y código. Mostrar el mismo conflicto en una lista operable con teclado. Abrir su detalle desde ambas vistas: «C-DEMO-01 · Dos trabajos incompatibles · Zona de prueba B · 00:20–00:40».
3. En el detalle, exponer ambas órdenes y sus horarios, vía o tramo, evidencia de la incompatibilidad, severidad, regla versionada y fuente. Ejemplo: «OT-DEMO-12 requiere corte de tracción. OT-DEMO-19 requiere energía en el mismo tramo» y «Regla configurable · validar con el Metro». Con entradas insuficientes, mostrar «Por verificar · Falta la vía de OT-DEMO-19».
4. Ofrecer «Pedir coordinación» y «Ver en la línea». Si existe edición autorizada, previsualizar el nuevo horario, volver a evaluar las reglas y solicitar confirmación antes de guardar. Los intervalos que solo se tocan en el extremo se tratan según el contrato semiabierto.

**Comprobación propuesta:** navegar solo con teclado y encontrar la misma pareja en detalle y lista. Comparar un solape real, dos intervalos contiguos y una vía desconocida. Cada uno debe producir el estado previsto por la regla.

## 6. Importación de Excel con corrección en línea · A1

**Referencias**

- **Flatfile · Reviewing Data.** La tabla permite editar una celda, filtrar filas inválidas y distinguir advertencias de errores. La edición ocurre donde se detectó el fallo. [Revisión de datos](https://support.flatfile.com/articles/2093153444-reviewing-data)
- **SAP LeanIX · Importación de Fact Sheets desde Excel.** Separa archivo ilegible, estructura incorrecta y valores inválidos por fila o celda. La causa orienta hacia cambiar el archivo, la plantilla o el dato puntual. [Importación de Excel y diagnóstico](https://help.sap.com/docs/leanix/ea/importing-fact-sheet-data-through-excel-file?q=reference+catalog)

- **Notion · Importar en web.** Page Flows muestra la entrada y la confirmación de importación. La ayuda de Notion detalla el mapeo de columnas y la elección de destino en CSV. El patrón aprovechable es hacer explícito dónde terminarán los registros y confirmar el resultado. [Secuencia pública en Page Flows](https://pageflows.com/post/desktop-web/importing-files/notion/) · [Ayuda de importación de Notion](https://www.notion.com/help/import-data-into-notion)

**Propuesta**

1. En «Importar plan (.xlsx)», ofrecer la plantilla y validar encabezados por nombre. Si falta uno obligatorio, mostrar «Falta la columna zona en la hoja intervenciones. Añádela en la fila 1 y vuelve a cargar el archivo».
2. Procesar el lote conforme al contrato. Las filas válidas entran, las advertencias entran marcadas y cada error rechaza su fila. Mostrar «10 filas importadas · 2 con advertencias · 1 rechazada». Las dos advertidas están incluidas en las diez importadas.
3. En «Filas rechazadas», mostrar hoja, fila original, columna, valor y corrección. Ejemplo: «intervenciones · Fila 12 · Fecha de fin anterior al inicio». Con «Editar fila 12», enfocar la celda. Permitir confirmar o cancelar con teclado. Al guardar, revalidar la fila completa antes de ofrecer «Importar fila corregida».
4. Reprocesar la fila en el mismo lote y conservar su referencia de origen. Confirmar «Fila 12 importada» solo al recibir el resultado. Si aparece un duplicado, mostrar «Ya existe OT-DEMO-12. Revisa el identificador antes de importar». Ofrecer «Ver intervenciones importadas» para volver a Noche.

**Comprobación propuesta:** cargar un libro sintético con una fila válida, una advertida y una rechazada. Corregir la rechazada y reintentar. Verificar que se incorpora una sola vez y que las filas importadas antes conservan su estado. Si la corrección en línea queda fuera del corte inicial, mantener una salida con los errores localizados para corregir el Excel y reimportar solo las rechazadas.

## 7. Vacíos, incertidumbre y errores recuperables · A1, A2 y A4

**Referencias**

- **Linear · Inbox web sin notificaciones sin leer.** El vacío nombra el subconjunto que se está mirando. El lector puede saber que la ausencia se refiere a pendientes sin leer. [Captura pública en Mobbin](https://mobbin.com/explore/screens/db497da7-0b3c-4f6b-bf78-f355b2147dec) · [Guía de Inbox](https://linear.app/docs/inbox)
- **Uber Driver · Bloqueo al ponerse en línea.** La ayuda distingue causas concretas y dirige al estado de documentos o a la bandeja según lo que impide operar. El patrón aprovechable es ofrecer una ruta de recuperación específica. [Ayuda oficial de Uber Driver](https://help.uber.com/en-AU/driving-and-delivering/article/i-can%E2%80%99t-go-online-to-drive?nodeId=4dccdd1e-b800-4140-a9b9-f00885b069ca)
- **Flighty · Alerta por avión entrante.** Distingue el evento del vuelo propio de un posible origen anterior en la operación. Sirve como referencia para explicar qué disparó un estado y cuánto se sabe. [Alertas de Flighty](https://flighty.com/help/flighty-notifications)

**Propuesta**

1. Primera carga sin plan: «Todavía no hay intervenciones en esta noche». Acción «Importar plan».
2. Filtros sin resultados: «Ninguna intervención coincide con estos filtros». Acción «Quitar filtros». Mantener fecha y ventana seleccionadas.
3. Evaluación terminada: «Sin conflictos detectados en 8 intervenciones evaluadas». Si hay dos casos indeterminados: «Sin conflictos detectados en 8 evaluadas · 2 por verificar». Acción «Ver datos faltantes».
4. Fallo temporal: «No se pudo actualizar la noche. Mostrando la versión de las 00:18». Acción «Reintentar». Si se pierde la conexión durante un guardado, indicar si se conservó localmente. Si falló el almacenamiento, mantener la edición abierta y mostrar «No se pudo guardar en el teléfono. Libera espacio y vuelve a intentar».

**Comprobación propuesta:** provocar los cuatro estados por separado. Cada uno debe decir qué ocurrió, qué información sigue disponible y cuál es el siguiente paso.

## Consulta pública y límites

- **Mobbin:** el catálogo general redirigió a la portada con acceso por cuenta. Se pudo abrir la ficha pública de Linear sin iniciar sesión. [Catálogo de iOS](https://mobbin.com/discover/apps/ios) · [Ficha pública de Linear](https://mobbin.com/explore/screens/db497da7-0b3c-4f6b-bf78-f355b2147dec)
- **Page Flows:** la ficha pública de importación web de Notion expuso la secuencia y sus rótulos. Sirvió para contrastar entrada y confirmación. [Importar en Notion](https://pageflows.com/post/desktop-web/importing-files/notion/)
- **UI Sources:** el dominio redirigió a ScreensDesign. Su ficha pública de Linear Mobile muestra el editor con una barra inferior persistente. Se usó como referencia secundaria de ubicación, junto al criterio del propio Modo Túnel. [UI Sources](https://www.uisources.com/) · [Linear Mobile en ScreensDesign](https://screensdesign.com/showcase/linear-mobile)
- **Refero:** la ficha pública de Linear iOS mostró capturas de lanzamiento, bienvenida y entrada. Sirvió para revisar su catálogo, con evidencia del vacío de Inbox tomada de Mobbin y Linear. [Linear iOS en Refero](https://refero.design/apps/204)
