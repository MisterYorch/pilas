# Guía de uso de Pilas

Esta guía sigue el recorrido del supervisor en el orden de una semana: importar el reporte, ver los choques, decidir qué revisar, inspeccionar sin señal, cerrar la entrega y medir el cumplimiento.\
Todos los ejemplos usan datos inventados. Los nombres en negrita son los que ves en pantalla.

Para arrancar Pilas en tu computadora, sigue [Probar en 5 comandos](../../README.md#probar-en-5-comandos). Para la laptop con el teléfono sin internet, sigue [Pilas en la laptop de la final](SALA-LAPTOP.md).

## 1. Entrar

**Con cuentas.** Pilas abre **Iniciar sesión**. Escribe **Usuario** y **Contraseña**. Entrar necesita conexión con el servidor. Ya dentro, si pierdes la señal, la sesión sigue abierta en ese teléfono y puedes seguir capturando. Pilas vuelve a pedirla solo cuando el servidor la rechaza. Para salir, abre el menú de tu cuenta en la cabecera y elige **Cerrar sesión**.

**Sin cuentas.** Con `scripts/sala-laptop.mjs`, en la demo local y en la sala, no hay inicio de sesión. Abre el botón del rol en la cabecera, por ejemplo **Supervisor**. En el menú de rol simulado elige **Supervisor**, **Mantenedor** u **Operador**.

| Rol | Qué hace en Pilas |
| --- | --- |
| **Supervisor** | Importa el reporte, revisa choques y prioridades, inspecciona, verifica y aprueba el trabajo, y mide el cumplimiento. |
| **Mantenedor** | Ve los trabajos de su empresa, aporta la evidencia y la corrección y entrega el trabajo. |
| **Operador** | Registra la recepción en Pilas y decide la liberación de la vía desde el PCC. |

El acceso propuesto va en dos fases. Primero la Gerencia de Supervisión Técnica usa Pilas y carga los reportes. Después, las empresas entran solo para registrar sus hallazgos críticos y su paso de la entrega. [ADR 0012](../adr/0012-liberacion-de-via-del-operador.md).

## 2. Trabajos, la pantalla de inicio

**Trabajos** abre la vista **Tablero** de **Esta noche**, con tarjetas en columnas por estado. Cambia a **Lista** para ver una fila por trabajo o a **Línea** para consultar la unifilar, con zoom y minimapa. La noche va de mediodía a mediodía en Guayaquil.

- Como **Supervisor**, pulsa **Importar reporte semanal**, arriba en el Tablero; bajo el botón se ve la última carga (fecha, período y empresas). También está en la barra y, en el teléfono, en **Más → Importar**.
- **Filtro** acota por fecha, estado, empresa, sistema, zona, prioridad, **Con conflicto** o **Hallazgo crítico abierto**. La URL conserva el filtro.
- **Míos** reúne los trabajos de tu turno y **Necesitan mi acción**, lo que te toca firmar según tu rol.
- La tarjeta cambia sola cuando otra persona firma un paso. No hace falta recargar.

![Tablero de Esta noche con trabajos inventados de varias empresas](diapositivas/v2/capturas/02-trabajos-esta-noche-v4.png)

## 3. Importar el reporte semanal

Cada semana, cada empresa entrega su reporte. Pilas propone un estándar común, la **plantilla v1.1**, y el supervisor lo carga.

1. Abre **Importar**. En el teléfono está dentro de **Más**. Pulsa **Descargar plantilla estándar**. Es el libro del **Estándar de reporte Pilas v1.1**. Sustituye las filas de ejemplo y conserva los encabezados.
2. Llena la hoja `intervenciones` con una fila por trabajo. Las hojas `zonas`, `actividades` y `checklist` solo hacen falta para incorporar o actualizar referencias.
3. **Ubicación.** Cada fila necesita al menos una: la `zona`, el PK (`pk_inicio` y, si es un tramo, `pk_fin`) o el `circuito_via`. Pilas conserva el PK o el circuito tal como vienen. Si un trabajo nuevo trae solo PK o circuito, la vista previa pide completar la zona antes de guardar esa fila.
4. **Cruce por orden.** En `empresa` va quien hace el trabajo. Pilas reconoce cada trabajo por su `numero_orden` dentro de esa empresa y, si falta la orden, por el `numero_aviso`. Si llega otra vez la misma orden, actualiza el trabajo mientras siga planificado. Si un mismo aviso trae órdenes distintas, pide verificar las referencias.
5. Pulsa **Seleccionar archivo** y elige el reporte. Acepta Excel (`.xlsx`) o PDF con tablas de texto, hasta 5 MiB.
6. Lee la **Vista previa**. Revisa **Aptas sin avisos**, **Aptas con avisos** y **Rechazadas**. Abre **Observaciones del Excel** o **Observaciones del PDF**, según el archivo, y sigue la indicación de cada fila.
7. Pulsa **Aplicar … filas aptas** o **Aplicar 1 fila apta**, según el total. Cuando veas **Importación aplicada**, usa **Ver la noche en Trabajos** o **Seleccionar otro archivo** para reimportar una corrección.

**Para practicar.** Carga `fixtures/sinteticos/plantilla-v1/ventana-segura-sintetico-errores.xlsx`. La fila 57 de `intervenciones` termina antes de empezar y queda rechazada. Aplica las filas aptas y luego carga `ventana-segura-fila-corregida.xlsx`, que corrige esa hora. [Catálogo de libros de ejemplo](../../fixtures/sinteticos/plantilla-v1/LEEME.md) · [Estándar completo](../contratos/estandar-reporte-empresas.md).

Para un trabajo imprevisto que no viene en ningún reporte, usa **Nuevo trabajo** desde **Importar**.

![Vista previa de Importar con filas aptas, filas con avisos y filas rechazadas, cada una con su corrección](diapositivas/v2/capturas/06-importar-filas-v4.png)

## 4. Los choques y la ficha

Pilas cruza los trabajos de todas las empresas con reglas configurables. Cuando dos trabajos chocan, la tarjeta lo marca. Por ejemplo, una cuadrilla pide cortar la tracción en el mismo tramo y a la misma hora en que otra necesita energía para probar una bomba.

1. Abre la tarjeta. La ficha muestra el número de orden, la fuente del plan, el horario y las propiedades.
2. En **Conflictos**, lee la pareja, el motivo y la regla. Cada regla dice si **Bloquea la autorización**, es una **Alerta** o queda **Por confirmar: falta un dato**.
3. Abre **Línea** para ver el choque sobre la línea. Selecciona el conflicto para ver la pareja y la regla.
4. Desde la ficha puedes abrir **Inspección**, **Entrega de vía** y **Actividad**. En **Actividad** puedes comentar y ver quién hizo qué, con qué rol y a qué hora.

En la demo generada, la tarjeta `IOT-DEMO-BOMBA` trae un choque de corte de tracción contra energía. Las reglas son de ejemplo y se validan con el Metro. [Catálogo de reglas](REGLAS.md).

![Ficha de la bomba inventada con la regla del conflicto](diapositivas/v2/capturas/03-ficha-conflicto-v4.png)

## 5. Qué revisar primero y Fallas parecidas

No se puede ir a todos los trabajos. **Qué revisar primero** ordena las inspecciones de la noche y explica por qué.

1. Abre **Qué revisar primero**. En el teléfono está dentro de **Más**. Elige **Inicio de la noche** y pulsa **Consultar noche**.
2. Cada tarjeta explica su lugar, el puntaje disponible y su cobertura. Pilas combina riesgo del plan, fallas recientes, atraso acumulado, vueltas canceladas y efecto en sistemas de emergencia cuando hay datos. Cuando dos trabajos tienen el mismo puntaje, va primero el de mayor cobertura. Si también coincide la cobertura, va primero el que empieza antes. Los trabajos sin puntaje se ordenan por hora de inicio.
3. Abre **Ver fuentes y fallas parecidas** para consultar los antecedentes disponibles. **Fallas parecidas** también aparece en la ficha y muestra puntaje de similitud cuando la búsqueda usa el modelo local.
4. Como **Supervisor**, pulsa **Inspeccionar** en el trabajo que elijas.

La búsqueda corre en la computadora, sin servicios externos. Con el modelo local instalado, compara significados. Sin él, compara palabras.

## 6. La inspección sin señal

Dentro del túnel no hay señal. Pilas guarda la inspección y la foto en el teléfono y las envía al salir.

1. **Antes de bajar, con red.** Abre la ficha. Si eres Mantenedor, pulsa **Empezar inspección** o **Seguir inspección**. Si eres Supervisor, pulsa **Revisar inspección** y abre la lista con red para dejarla preparada en el teléfono.
2. Si quieres, activa **Modo Túnel** con el botón del tren en la cabecera: colores oscuros, texto más grande y controles táctiles amplios.
3. **En el túnel.** Responde la lista de chequeo. Si una medida queda fuera del rango, **Guardar medida** abre el formulario. También puedes usar **Registrar hallazgo** cuando esté disponible. Añade la foto, obligatoria para un hallazgo crítico, y pulsa **Guardar hallazgo**. Verás **Guardado en este teléfono**.
4. **Al salir.** Con Pilas abierta y la red de vuelta, la cola se envía sola. Cada registro pasa a **Recibido en el servidor**. **Cola de este teléfono** muestra lo que falta enviar.

Si alguien cambió la ficha mientras estabas sin red, la captura queda pendiente de revisión. Iniciar sesión, importar, exportar y aprobar necesitan conexión. [Conectividad en el túnel](CONECTIVIDAD.md) · [Instalar en Android y iPhone](GUIA-TELEFONO.md).

![Inspección en Modo Túnel con un hallazgo y la foto guardados en la cola del teléfono](diapositivas/v2/capturas/04-inspeccion-cola-v4.png)

## 7. Entrega

La entrega del trabajo se firma en tres pasos y se usa sobre todo para los hallazgos críticos, que es cuando la Gerencia va al sitio. Cada rol encuentra su paso en la barra de la ficha. El botón lleva a la sección **Entrega de vía**, donde se adjunta la evidencia y se confirma la firma.

1. **Mantenedor.** Pulsa **Entregar**, adjunta la evidencia y confirma con **Entregar trabajo**.
2. **Operador.** Pulsa **Recibir** y confirma con **Recibir vía**. Puedes registrar la recepción con un crítico abierto. Decide la liberación desde el PCC tras las comprobaciones del procedimiento del Metro.
3. **Supervisor.** Si aparece **Responder tu lista**, complétala primero. Pulsa **Verificar** y confirma con **Verificar trabajo**. Con la cadena completa, pulsa **Aprobar**, luego **Aprobar el trabajo** y **Confirmar aprobación**.

Mientras haya un hallazgo crítico abierto, Pilas impide verificar y aprobar ese trabajo y avisa al PCC. La cadena registra el rol y la hora de cada firma, y muestra la evidencia adjunta. La aprobación del supervisor es técnica, sobre el trabajo. Pilas no libera la vía. [ADR 0012](../adr/0012-liberacion-de-via-del-operador.md).

![Entrega con el hallazgo crítico abierto que impide aprobar el trabajo](diapositivas/v2/capturas/05-entrega-bloqueada-v4.png)

## 8. Cumplimiento

1. Como **Supervisor**, abre **Cumplimiento**. Elige **Desde** y **Hasta (sin incluir)** y pulsa **Consultar período**.
2. La cifra principal es **Aprobados / programados elegibles**. Los cancelados y los trabajos sin hora de inicio se informan aparte.
3. En **Por empresa y sistema**, pulsa una cifra para ver sus trabajos.
4. Pulsa **Exportar a Excel**. El libro trae todos los grupos del período con el mismo corte que ves en pantalla.

![Cumplimiento por empresa y sistema con el cálculo desglosado](diapositivas/v2/capturas/06-cumplimiento-desglose-v4.png)

## 9. Plan preventivo

Abre **Más → Plan preventivo**. **Plan preventivo · próximas fechas** sugiere fechas para las actividades con periodicidad numérica según el plan y las ejecuciones validadas. Arriba cuenta **Vencidas**, **Fechas sugeridas** y **Sin periodicidad**.

Son fechas sugeridas: la ventana de trabajo la asigna el operador. Si el plan no dice cada cuántos días se repite una actividad, Pilas no inventa la fecha. [Contrato del plan preventivo](../contratos/preventivo.md).

## 10. API para agentes

Con cuentas, **API** permite gestionar claves y revisar sugerencias. Sin cuentas, la pantalla avisa que la conexión no está disponible.

1. Abre **Más → API**. Copia la **Dirección del servidor**.
2. Escribe un **Nombre de la clave**. Marca **Permitir que el asistente envíe sugerencias** si la IA va a proponer. Pulsa **Crear clave** y cópiala: Pilas la muestra una sola vez.
3. Configura la IA como cliente MCP con esa dirección y esa clave. En **Herramientas disponibles** ves las ocho que puede usar, como consultar choques o **Qué revisar primero**. Tras crear la clave, **Copiar instrucciones** da un texto listo para pegar en un agente (Deska, Claude o Codex) con la dirección MCP, la cabecera con la clave, el contrato OpenAPI y una primera tarea. Con la clave, el agente entra solo por MCP; la REST de `/api/v2/ia` es para la sesión de la web.
4. En **Sugerencias pendientes**, una persona pulsa **Aceptar** o **Descartar**. Al aceptar, Pilas deja una nota en el trabajo con su decisión.
5. En **Últimas llamadas** revisa las consultas y propuestas registradas. Pulsa **Revocar** para cortar el acceso de una clave.

La IA lee y propone. Nunca entrega, recibe, verifica, aprueba ni libera la vía. [API en detalle](CONECTAR-SU-IA.md) · [ADR 0013](../adr/0013-pilas-harness-para-la-ia-del-metro.md).

## 11. Buscar, Guía y avisos

- **Buscar** (`Ctrl+K` o `Cmd+K`) abre **Buscar trabajos o preguntar a Pilas**. Busca por orden, IOT o palabras del plan.
- **Guía de la noche** (`Ctrl+J` o `Cmd+J`) responde preguntas libres con datos del registro, dice cómo buscó y enlaza las fuentes. [Cómo responde la guía](ASISTENTE.md).
- La campana reúne los avisos del rol activo. Desde cada aviso puedes abrir el trabajo.

## 12. Límites

Lo que el prototipo todavía no hace, dicho sin rodeos.

- **Reglas de ejemplo.** Las reglas de choque, las zonas contiguas y los umbrales son de ejemplo y se validan con el Metro. El aislamiento eléctrico y las condiciones de trabajo se comprueban en campo.
- **La vía no la libera Pilas.** La aprobación del supervisor es técnica, sobre el trabajo. El operador decide sobre la vía desde el PCC, con el procedimiento del Metro.
- **Datos para cruzar trabajos.** Si falta la hora, Pilas muestra **Hora no consta** y, cuando hay una ventana aplicable, usa y señala una hora supuesta. Cuando faltan datos decisivos para una regla, el cruce queda **Por confirmar**.
- **El estándar es una propuesta.** Hoy un reporte con otro formato se pasa a la plantilla v1.1 antes de cargarlo. Las exportaciones de SAP PM o Maximo se adaptan a mano. Los perfiles de mapeo por empresa son hoja de ruta.
- **PK y circuito no se convierten solos.** Hace falta un catálogo oficial. Hasta entonces, la zona se completa a mano.
- **Archivos de hasta 5 MiB.** Un reporte más grande se divide en varios archivos. La importación asíncrona de archivos grandes es hoja de ruta. El PDF solo funciona si sus tablas son texto, no imagen.
- **Sin red, solo lo preparado.** El teléfono muestra lo que guardó con red. Iniciar sesión, importar, exportar y aprobar necesitan conexión.
- **Fechas preventivas sugeridas.** Salen de la periodicidad del plan. No asignan la ventana.
- **Cuentas de prototipo.** Las cuentas son de demo. La identidad institucional del Metro es del piloto. En la sala, los roles son simulados.
- **Una sola API con SQLite.** La escala se midió en laboratorio, con datos inventados. El piloto propone PostgreSQL en el servidor del Metro y medir la carga sostenida con su red.
- **IA solo con cuentas.** El servidor MCP es una primera versión. Los artefactos y las automatizaciones de IA están en sus ramas, fuera de `main`, como hoja de ruta.
- **Datos inventados.** El repositorio, las capturas y las diapositivas solo traen datos inventados. Los datos del Metro se ensayan en una laptop autorizada, sin internet y fuera del repo. [Política de datos](../adr/0006-datos-confidenciales.md).
