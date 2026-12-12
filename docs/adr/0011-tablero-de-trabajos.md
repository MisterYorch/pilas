# ADR 0011 · El tablero de trabajos es la pantalla de inicio (patrón Dex Tickets, código propio)

Estado · Aceptada  
Fecha y responsable · 2026-12-10 01:15 GYE · titular T-3  
Ticket · TMP-81 (TABLERO-API), TMP-82 (TABLERO-UI)  
Modifica la navegación de [0010](0010-diseno-v4-pilas-suave.md). Razones en [audits/idea-tablero-dex-2026-12-10.md](../orchestration/audits/idea-tablero-dex-2026-12-10.md).

## Contexto

El propietario propone tomar Dex Tickets, el gestor de tickets de Deska, como pantalla principal. Sus piezas:
- vistas Lista, Tablero y Línea de tiempo;
- agrupar y subagrupar;
- ordenar y elegir qué propiedades se ven;
- filtros;
- una ficha con propiedades, etiquetas, prioridad, estimado, fecha y una actividad con comentarios de cada persona.

Una intervención de mantenimiento ya es un ticket con su máquina de estados, y el registro de eventos v2 ya es su actividad.

## Decisión

- **Inicio = «Trabajos»**, un tablero propio con el patrón de Dex Tickets.
  - Barra lateral (en móvil, una hoja):
    - Avisos;
    - Míos (por rol);
    - Necesitan mi acción;
    - **Esta noche**;
    - vistas guardadas Activos, Planificados y Todos.
  - Vistas:
    - **Lista**: agrupada por estado, por defecto;
    - **Tablero**: columnas planificada, en curso, entregada, recibida, verificada, aprobada y, oculta, cancelada;
    - **Línea**: la unifilar de Noche, con zoom y minimapa.
  - Agrupar y subagrupar por estado, empresa, sistema, zona, prioridad o nada.
  - Ordenar por prioridad, hora o actualización.
  - Propiedades visibles como chips.
  - Filtros por estado, empresa, sistema, zona, prioridad, conflicto, hallazgo crítico y fecha.
  - Todo en la URL, para poder volver al mismo encuadre.
- **Ficha del trabajo** (`/trabajo/:id`).
  - Columna principal:
    - título y actividad del plan;
    - conflictos con su regla;
    - lista de chequeo (Inspección dentro de la ficha);
    - cadena de entrega con la barra de progreso y la mascota;
    - **Actividad**: los eventos del registro con el rol de quien actuó, más comentarios nuevos de mantenedor, operador y supervisor.
  - Panel de propiedades: estado, prioridad (riesgo), empresa y cuadrilla, sistema, zona y estación, vía, ventana, estimado, etiquetas, fuente del plan y referencia IOT.
- **Navegación**: Trabajos · Cumplimiento · Más.
  - Noche pasa a ser la vista Línea, y `/noche` sigue como alias.
  - Mi turno pasa a ser «Míos».
  - Abrir la app en un alias (`/noche`, `/turno`) no es una navegación: la redirección no mueve el foco a `main` ni retiene el Tab, y el primer Tab llega a «Saltar al contenido». Seguir un enlace a un alias sí lleva el foco al destino (INTEG-V4-TABLERO, 10-dic).
  - `/inspeccion/:id` y `/entrega/:id` siguen como enlaces directos y se abren dentro de la ficha.
- **Piel v4** (ADR 0010): pastel, formas redondeadas y Túnel oscuro suave. No se copia el tema oscuro de Dex.
- **Código en nuestro stack.** El patrón se reproduce con nuestros componentes. La enmienda de las 01:25 precisa qué se puede inspeccionar y reutilizar del paquete de Deska, que declara licencia MIT, y con qué atribución.
- **Comentarios.** Son un evento nuevo, `comentario-agregado`, del registro v2. Escriben solo por `POST /v2/eventos`, la única vía de escritura del acta.

## Enmienda · 90 % de fidelidad visual con Dex Tickets y tiempo real (propietario y titular, 10-dic 01:25)

El propietario quiere que el tablero se parezca en un 90 % a Dex Tickets: distribución, iconos y estructura.

**Licencia.** El `package.json` empaquetado de Deska 2.10.0 (`/opt/Deska/resources/app.asar`) declara `"license": "MIT"`, con autor Pasho. Su repositorio no es público, así que la única evidencia es esa declaración. Lo que eso permite y lo que no:
- Se permite inspeccionar el paquete para medir tamaños, espaciados, radios, estructura de componentes, estados e iconos, y reutilizar fragmentos de CSS o lógica con el aviso MIT de Deska en `docs/LICENCIAS-TERCEROS.md` y en el README.
- El paquete extraído vive solo en `/var/tmp/COMPUFEST/DEX-REF/`, nunca en el repo.
- No se copian la marca «Dex» ni «Deska», su logo ni su mascota.
- Los componentes se escriben en nuestro stack (React 19, ui-sdk, tokens v4, registro v2), porque el bundle está compilado y no encaja con nuestros datos, pruebas ni accesibilidad.

**Iconos.** Dex usa Phosphor Icons (MIT). Pilas adopta `@phosphor-icons/react` como juego principal, en peso regular y a 16 o 20 px, para tener el mismo lenguaje. La atribución de Streamline se mantiene mientras quede algún icono suyo.

**Barra superior.** Lleva «Buscar trabajos o preguntar a Pilas» (Ctrl+K), que une la búsqueda semántica local y la guía, como «Search tickets or ask Dex».

**Tiempo real.** Al registrarse un evento, la API lo empuja por Server-Sent Events (`GET /v2/flujo`, con reconexión por `Last-Event-ID` y latido). El tablero, la ficha y los avisos se actualizan solos, con la tarjeta animada entre columnas. Si el flujo cae, se pasa a sondeo. Presupuesto:
- `GET /v2/tablero` con 3000 trabajos: p95 < 50 ms en local;
- del evento a la pantalla: < 300 ms.

## Consecuencias

- Mi turno (TMP-58) aporta su API y su modelo de estados. Su pantalla queda absorbida por la vista «Míos».
- Las piezas en marcha sobre la carcasa (V4-SISTEMA, C-TRABAJOS-FIX) siguen. TABLERO-UI fusiona sus cambios y monta el inicio nuevo.
- Riesgo: que el jurado lo vea como «otro Jira». Se mitiga porque la diferencia queda a la vista en la misma ficha: choque explicado con su regla, inspección sin señal con cadena de custodia y aprobación bloqueada por un hallazgo crítico.
- Reconsiderar si a las 20:00 del jueves la E2E del guion no pasa sobre el tablero. En ese caso, el inicio vuelve a Noche y el tablero queda como vista secundaria.
