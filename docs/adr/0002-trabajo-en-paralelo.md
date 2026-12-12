# ADR 0002 · Paralelo por cortes verticales con integración en serie en `main`

Estado · Decidida para el kit (r2, con el anexo del propietario del 2026-12-09). La adopción se anota en STATE §0.  
Fecha y responsable · 2026-12-09 · kit de método, a ratificar por la titular de CompuFest.  
Ticket · <DEX-n de adopción>

## Contexto y decisión

Hasta 16 agentes trabajan a la vez durante 3 días sobre un repo que empieza vacío. Sin reglas, varias hijas tocan los mismos archivos, la integración llega tarde y la máquina se queda sin memoria. Decidimos:

- contratos integrados antes de repartir;
- piezas como cortes verticales detrás de esos contratos;
- un worktree y una rama por hija (`task_start isolated:true`), que puede publicar su propia rama;
- un dueño por zona de archivos;
- la titular integra en `main` una pieza cada vez tras su revisión única (merge sin commit, pruebas, y commit o aborto) y hace push a `origin` sin pedir permiso;
- si una integración publicada se tuerce, `git revert`; nunca hacer push forzado ni reescribir historia publicada;
- etiquetas `demo-<n>` para los puntos buenos conocidos.

Detalle operativo: [PARALELO](../orchestration/PARALELO.md).

## Consecuencias y evidencia

- **Coste.** La titular serializa la integración; con piezas pequeñas cabe en su turno. Los archivos calientes necesitan dueño por turno. `main` puede romperse entre dos ensayos, y por eso la demo se enseña desde la última etiqueta `demo-<n>`.
- **Alternativas.** Capas horizontales, `implement-spec` en una hija, rama `integracion` intermedia, cola de merge de GitHub (tabla en PARALELO §6). La rama intermedia se descartó por la orden del propietario de integrar en la principal y porque `revert` y las etiquetas cubren la vuelta atrás.
- **Comprobación.** Una pieza recorre ticket → worktree → código y `code-review` de la autora → GO → merge → push, sin conflicto en zona ajena, y la CI de `main` sigue verde.
- **Volver a decidir** si `main` necesita más de un revert al día (entonces, rama `integracion`) o si entran varios humanos con PR (entonces, cola de merge de GitHub).
