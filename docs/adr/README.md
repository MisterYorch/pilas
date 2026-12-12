# Decisiones de arquitectura (ADR)

Un ADR por decisión costosa de revertir, escrito el día que se decide. Plantilla: [0000](0000-plantilla.md). Una decisión que cambia otra aceptada lleva un número nuevo y enlaza la anterior.

| N.º | Decisión | Estado |
| --- | --- | --- |
| [0001](0001-metodo-de-trabajo.md) | Método: titular autónoma (push incluido), ideas del propietario con self-grill, Dex Tickets, HANDOFF y revisión única | Decidida para el kit |
| [0002](0002-trabajo-en-paralelo.md) | Paralelo por cortes verticales con integración en serie en `main` | Decidida para el kit |
| [0003](0003-stack.md) | Stack: PWA React + API Node con SQLite, todo local | Aceptada (9-dic) |
| [0004](0004-ui-sdk.md) | Adopción de `ui-sdk` (versión fijada, bundle local) | Aceptada (9-dic) |
| [0005](0005-direccion-visual-v2.md) | Dirección visual v2: Newsreader + Geist + Geist Mono, movimiento fluido con `motion` | Aceptada (9-dic); color, radios y Newsreader sustituidos por 0010 |
| [0006](0006-datos-confidenciales.md) | Datos del Metro fuera del repo y solo en cuentas Team | Aceptada (9-dic) |
| [0007](0007-busqueda-semantica-local.md) | Búsqueda por significado local (multilingual-e5-small q8) con plan B BM25 | Aceptada (9-dic) |
| [0008](0008-marca-velador.md) | Marca «Velador», mascota y Línea 1 en el azul oficial del Metro | Sustituida por 0009 |
| [0009](0009-marca-pilas.md) | Marca «Pilas» con mascota-tren (sustituye a 0008) | Aceptada (9-dic) |
| [0010](0010-diseno-v4-pilas-suave.md) | Diseño v4 «Pilas suave»: pastel, formas redondeadas, Túnel oscuro suave, rojo solo en marca | Aceptada (10-dic) |
| [0011](0011-tablero-de-trabajos.md) | El tablero de trabajos (patrón Dex Tickets, código propio) es el inicio; Noche pasa a ser su vista Línea | Aceptada (10-dic) |
| [0012](0012-liberacion-de-via-del-operador.md) | La liberación de vía es del operador; la aprobación de la Gerencia es técnica, sobre el trabajo | Aceptada (10-dic) |
| [0013](0013-pilas-harness-para-la-ia-del-metro.md) | Pilas como harness de dominio para la IA del Metro (MCP), solo con cuentas; esta noche solo la r1 | Aceptada (10-dic) |
| [0014](0014-noche-operativa-unica.md) | Una sola noche operativa (12:00–12:00 GYE) del dominio para pantallas, API y demo | Aceptada (11-dic) |
