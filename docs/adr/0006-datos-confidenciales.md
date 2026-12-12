# ADR 0006 · Datos del Metro fuera del repo y solo en cuentas que no entrenan

Estado · Aceptada (vigente desde el 9-dic 19:00; escrita como ADR el 9-dic 21:58)  
Fecha y responsable · 2026-12-09 · titular T-3  
Ticket · TMP-1, TMP-2

## Contexto y decisión

El compromiso firmado (cláusulas 2.1, 3.2, 3.3 y 3.4) y el Knowledge Center prohíben subir los datos del Metro a cualquier repositorio, crear enlaces públicos y usar herramientas que entrenen con ellos; romperlo descalifica. Decisión:
- Datos y derivados solo en `/var/tmp/COMPUFEST/` (permisos 700) y en carpetas excluidas (`INFORMATION_ABOUIT_HACKATHON/`, `datos/`); material de terceros (`UI-Ayuda/`, `UI-Reference-V2/`) excluido por `.git/info/exclude`.
- Guardas automáticas en `npm run check`: `check-data` (rechaza `.xlsx`, `.xls`, `.pdf`, `.csv` fuera de `fixtures/sinteticos/`) y `check-emojis`.
- Solo leen datos las hijas en cuentas Team (Claude Code 1/2, Claude 3, Codex 9–13); Plus y Antigravity, solo trabajo público o sintético.
- Ningún artifact de Deska lleva datos reales (se publican en la web); la demo con datos reales se hace en vivo desde la máquina.
- Borrado total el 16-dic-2026 y Formulario 3 por cada integrante.

## Consecuencias y evidencia

`git ls-files` sin datos en cada integración (comprobado en cada merge del 9-dic). Coste: las piezas sin datos se desarrollan con `fixtures/sinteticos/` y una pieza Team prepara el escenario real (DEMO-REAL).
