# Contribuir a Pilas

1. **Vincula el trabajo.** Usa un ticket de Dex o una referencia temporal `TMP-n`. Si el trabajo viene de Deska, registra también la tarea `T-n`.
2. **Trabaja en una rama propia.** Usa un worktree por encargo y edita los archivos de tu zona. Si cambias un contrato compartido, acuerda el cambio con su responsable antes de implementarlo.
3. **Comprueba el cambio.** Ejecuta `npm run check` y, si afecta al recorrido en el navegador, `npm run test:e2e`. Reproduce los errores y muestra los resultados con datos inventados.
4. **Publica la rama y entrega la evidencia.** Haz push a `origin` sin forzar. En el PR, enlaza el ticket, indica cómo verificaste el cambio y documenta cómo revertirlo. La titular coordina la revisión y la integración en serie en `main`. Para revertir un cambio publicado, usa `git revert`.

## Datos del Metro

Mantén los datos operativos y sus derivados en almacenamiento local autorizado fuera del repositorio. Nunca los incluyas en archivos rastreados, commits, issues, PR, capturas, artifacts ni servicios públicos. El repositorio usa solo ejemplos inventados identificados como tales. [Política de datos y acceso](docs/adr/0006-datos-confidenciales.md).

[Índice de documentación](docs/README.md)
