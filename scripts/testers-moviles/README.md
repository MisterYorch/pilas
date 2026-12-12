# Prueba móvil de Pilas con datos sintéticos

Usa Node.js 22 y la versión de Playwright del lockfile de CompuFest. La instalación inicial descarga los navegadores y puede necesitar las bibliotecas de sistema de Chromium y WebKit. Ejecuta desde tu worktree:

```bash
npm ci
npm exec -w apps/web -- playwright install chromium webkit
eva-mem-gate -- bash scripts/testers-moviles/ejecutar.sh
```

Si faltan bibliotecas en un equipo administrado, usa la instalación de navegadores con `--with-deps` en ese equipo. En una máquina con memoria suficiente puedes ejecutar el script directamente con Bash.

La pasada crea una base y un directorio de evidencias a partir de `scripts/demo-sintetica.mjs`. Compila la web y arranca API y web en `127.0.0.1`, puertos 19140 y 15140. Deja ambos puertos libres. Playwright cierra los servidores al terminar y devuelve un código distinto de cero si falla alguna comprobación.

La matriz usa iPhone SE con WebKit, Android Pixel 7 con Chromium y escritorio con Chromium. Ejecuta los tres perfiles en `es-EC` y `en-US` con un solo trabajador. En el perfil inglés, Pilas sigue mostrando su interfaz en español. WebKit Linux comprueba el motor de renderizado con un perfil móvil emulado.

Para repetir un perfil:

```bash
eva-mem-gate -- bash scripts/testers-moviles/ejecutar.sh 'iPhone SE en-US'
```

Consulta el directorio `pasada.*` anunciado al arrancar en `/var/tmp/COMPUFEST/MOBILE-TESTERS/`. Contiene `informe.json`, las capturas de tablero, ficha, Línea, avisos y búsqueda de cada perfil y `pantallas.json` con el idioma, el desbordamiento horizontal y los errores de JavaScript registrados.

Esta adaptación reutiliza Playwright y el guion sintético propio. Trabaja en el origen local fijo, sin una cuenta de modelos ni servicios de dispositivos. El clon de `mobile-agent-testers` se conserva aparte para consulta de la auditoría.
