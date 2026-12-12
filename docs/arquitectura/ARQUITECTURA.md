# Arquitectura técnica

La titular la mantiene. Se escribe en la hora 1–2 del arranque y antes de cualquier trabajo en paralelo.

## 1. Decisiones

- **Un ADR por decisión costosa de revertir** (stack, base de datos, autenticación, despliegue, `ui-sdk`, estructura de carpetas, contrato público). Plantilla: [0000](../adr/0000-plantilla.md). Índice: [docs/adr/README.md](../adr/README.md). Se escribe el día que se decide, no al final.
- Una decisión de dos vías (fácil de deshacer) va en `docs/orchestration/audits/`, no en ADR.
- `domain-modeling` mantiene CONTEXT.md y redacta los ADR. `self-grill` antes de aceptar cada uno.

## 2. Módulos

- Diseña cada módulo con **`codebase-design`**: interfaz pequeña, mucho comportamiento detrás, costura (seam) limpia donde se prueba. Vocabulario: módulo, interfaz, profundidad, costura, adaptador.
- Lista de módulos con dueño y contrato en la tabla de §4. Un módulo sin contrato no se reparte en paralelo.
- **`improve-codebase-architecture`** cada ~12 h de trabajo o al final de cada día: busca oportunidades de profundizar. La skill propone entrevistar al propietario: aquí la titular decide con `self-grill` y abre un ticket si vale la pena.

## 3. Contratos antes del paralelo

Antes de lanzar dos hijas que se tocan, la titular (o una hija «contratos») deja en el repo, integrado en la rama base:

1. **Tipos o esquemas** de los datos compartidos (TypeScript, JSON Schema, OpenAPI o Zod; lo decide el ADR de stack).
2. **Firmas** de las funciones o endpoints entre módulos, con errores posibles.
3. **Dobles de prueba** (mock o fixture) para que cada lado avance sin el otro.
4. **Ficha de contrato** con la [plantilla](../plantillas/CONTRATO.md): dueño, consumidores, versión, cambios permitidos.

Cambiar un contrato es una pieza propia (ticket, dueño único, aviso a consumidores). Una hija que necesita cambiar un contrato que no es suyo lo pide en su HANDOFF; no lo cambia.

## 4. Mapa de módulos

Cimientos · TMP-27. Cada corte tiene un módulo de dominio, una ruta Hono, una pantalla React y una serie de migraciones propias. La titular asigna los tickets definitivos al abrir los cortes.

| Corte dueño | Dominio en `packages/dominio/src/` | API y pruebas en `apps/api/` | Pantalla en `apps/web/src/pantallas/` | Serie SQL |
| --- | --- | --- | --- | --- |
| Importación | `importacion/` | `src/rutas/importar.ts`, `test/importar.test.ts` | `importar/` · `/importar` | 010–019 |
| Noche | `conflictos/` | `src/rutas/noche.ts`, `test/noche.test.ts` | `noche/` · `/noche` | 020–029 |
| Riesgo y auditoría | `riesgo/` | `src/rutas/riesgo.ts`, `test/riesgo.test.ts` | `auditar/` · `/auditar` | 030–039 |
| Inspección | `inspeccion/` | `src/rutas/inspeccion.ts`, `test/inspeccion.test.ts` | `inspeccion/` · `/inspeccion/:id` | 040–049 |
| Entrega | `entrega/` | `src/rutas/entrega.ts`, `test/entrega.test.ts` | `entrega/` · `/entrega/:id` | 050–059 |
| Cumplimiento | `cumplimiento/` | `src/rutas/cumplimiento.ts`, `test/cumplimiento.test.ts` | `cumplimiento/` · `/cumplimiento` | 060–069 |

- **Contratos y barril** · La titular mantiene `packages/dominio/src/contratos/`, `packages/dominio/src/index.ts` y `docs/contratos/`. Los módulos ya se exportan desde el barril. Si un corte amplía su interfaz, exporta desde su propio `index.ts`. La previsualización de Noche tiene su regresión en `apps/web/test-e2e/noche.spec.ts`; el motor se prueba en su carpeta.
- **API compartida** · La titular mantiene `apps/api/src/app.ts`, `src/migraciones/index.ts`, `src/rutas/no-implementado.ts` y el contrato de eventos. El adaptador Hono de cada corte ya está registrado y recibe SQLite con `c.get('db')`. Las migraciones viven en `apps/api/src/migraciones/NNN-descripcion.sql`. Cada archivo aplicado se registra por nombre en SQLite. La aplicación de migraciones pendientes es transaccional. Los cortes añaden sus archivos dentro de su serie y preservan los SQL publicados. Si un corte necesita una tabla de otro, acuerda la dependencia antes de introducir la migración.
- **Web compartida** · La titular mantiene `apps/web/src/carcasa/`, `src/datos/`, `src/style.css` y el montaje. Cada corte reemplaza el componente exportado por defecto de su pantalla y aloja sus estilos allí. Los identificadores de rutas de detalle se leen con `useParams()`. Hasta que existan registros seleccionables, los enlaces de detalle abren el identificador sintético `demo`. `useRolSimulado()`, en `src/carcasa/rol-simulado.ts`, da el rol elegido durante la sesión de la PWA. El rol es de demostración.

### 4.1 Rutas de la API v2 por corte

Las rutas iniciales de [API v1](../contratos/api.md) conservan sus contratos. Los adaptadores tienen reservas 501 para [API v2](../contratos/api-v2-propuesta.md), con el sobre v2 y `Cache-Control: no-store`.

| Dueño del adaptador | Operaciones reservadas |
| --- | --- |
| Importación · `importar.ts` | `POST /v2/importaciones`, `GET /v2/importaciones/:id`, `POST /v2/importaciones/:id/aplicar` |
| Noche · `noche.ts` | `GET /v2/conflictos` |
| Riesgo · `riesgo.ts` | `GET /riesgo`. La propuesta v2 no define un endpoint propio. |
| Inspección · `inspeccion.ts` | `GET /v2/intervenciones/:id`, `PUT` y `GET /v2/intervenciones/:id/evidencias/:sha256` |
| Entrega · `entrega.ts` | `GET /entrega/:id`. En v2 las etapas se consultan en la proyección y se escriben por el registro común. |
| Cumplimiento · `cumplimiento.ts` | `GET /v2/indicadores`, `GET /v2/exportar` |
| Registro común · `sincronizacion.ts` | `GET /v2/sesion`, `GET` y `POST /v2/eventos`. La titular asigna este adaptador común. |

### 4.2 Cola de salida

El módulo `apps/web/src/datos/outbox.ts` deja las firmas de [BACKEND](BACKEND.md) y los tipos del [protocolo v2](../contratos/api-v2-propuesta.md#sesión-y-sincronización):

- `obtenerDispositivoId()` crea y conserva el UUID de instalación en `meta`. El corte genera los UUID de la operación y de las entidades nuevas en el dispositivo, y los reutiliza en los reintentos.
- `guardarCaptura(alcance, propuesta, fotos)` guarda el evento, la versión base, los predecesores y los blobs en una transacción. El alcance contiene servidor, actor, revisión de permisos e instalación. El contrato conserva `capturadoEnDispositivo` en UTC y deja `sincronizadoEnServidor` en null para una captura pendiente. El evento confirmado v2 declara ambas marcas, más `seq` y `version`.
- `sincronizar(alcance)` informa la cantidad de pendientes por alcance. El transporte v2, el feed, las concesiones entre pestañas y el tratamiento de ACK quedan para el registro común. `encolar(evento)` y `sincronizar()` conservan el transporte legado de `POST /api/eventos` y operan únicamente sobre su cola.

El esquema v2 de BACKEND se instala como **IndexedDB v3** porque la primera candidata ya usaba v2 para el transporte legado. Se mantienen `offline` para lectura del esqueleto y `outboxLegado` para los pendientes anteriores. Los cuatro almacenes del protocolo nuevo son `meta`, `proyecciones`, `outbox` y `blobs`. Los índices de cola usan alcance, intervención y orden local, o alcance y próximo intento.

La carcasa importa [tokens de movimiento](../diseno/movimiento.css) junto con `tokens.css`. El modo de movimiento reducido vuelve instantáneos los desplazamientos y conserva el token de fundido de 120 ms.

## 5. Límites del sistema

- Secretos solo en variables de entorno y en los secretos del proveedor; `.env.example` sin valores reales en el repo.
- Lo que corre en el servidor decide datos y permisos; el cliente solo presenta y valida por comodidad.
- Dependencias nuevas: una línea en el HANDOFF con motivo, licencia y peso. Una dependencia grande o de pago exige ADR.
