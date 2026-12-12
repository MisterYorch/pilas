# Ventana Segura en el teléfono

Conecta el teléfono de demo al hotspot de la laptop, abre la dirección HTTPS que imprime el script e instala Ventana Segura. Reserva 5–10 minutos para el primer ensayo con cada teléfono. El script sirve una base temporal con dos intervenciones sintéticas.

## Laptop y hotspot

1. En la laptop de la demo, activa **Punto de acceso Wi-Fi** en los ajustes de red y ponle contraseña. Conecta el teléfono a esa Wi-Fi y conserva la conexión si el teléfono avisa que la red no tiene Internet. Usa `ip -4 -brief addr` para identificar la IPv4 de la interfaz del hotspot. La IP `172.20.164.173` correspondió a la VM del ensayo.
2. Ejecuta el script con esa IPv4. Sin `DEMO_IP`, usa la IP de la ruta por defecto, que puede ser la interfaz de subida. Los puertos `4173` y `8787` deben estar libres. Si el firewall filtra conexiones entrantes, permite TCP `4173` desde la subred del hotspot. La API escucha en `127.0.0.1:8787` y se accede a ella a través de la web.

   ```bash
   cd /ruta/al/repo
   DEMO_IP=IP_DEL_HOTSPOT eva-mem-gate -- ./scripts/demo-https.sh
   ```

   El script usa el worktree `wt` por defecto. Para ensayar otro worktree compatible, pásale su ruta como primer argumento. Usa Node 22 o posterior. La primera ejecución instala dependencias si faltan y necesita acceso al registro npm o su caché. Ejecuta una vez antes de depender del hotspot. `mkcert` v1.4.4 para Linux x86-64 está en `/var/tmp/COMPUFEST/tools/mkcert`. En otro equipo, toma el binario de su plataforma de la publicación oficial y pasa su ruta con `MKCERT_BIN`. [Publicación oficial de mkcert](https://github.com/FiloSottile/mkcert/releases/tag/v1.4.4)

3. Transfiere únicamente `tls/demo-ca.cer` por un canal local al teléfono (USB en Android o AirDrop desde un equipo compatible para iPhone). Mantén `caroot/rootCA-key.pem` y `tls/lan-key.pem` en la laptop. Si cambia la IP, vuelve a ejecutar el script con la nueva IP y abre esa dirección. Eso genera otro certificado de servidor bajo la misma CA, siempre que conserves `caroot`.

## Android con Chrome

1. Abre **Ajustes → Seguridad y privacidad → Más ajustes de seguridad → Cifrado y credenciales → Instalar un certificado → Certificado de CA**. También puedes buscar «Instalar un certificado» en Ajustes. Elige `demo-ca.cer` y confirma con el PIN. Los nombres dependen del fabricante. [Ruta de Android para instalar una CA](https://android.googlesource.com/platform/cts/%2B/09b6bd8823f9cc9d1f347920d639961641733ed3/apps/CtsVerifier/res/values/strings.xml)
2. En Chrome normal, abre la URL `https://IP_DEL_HOTSPOT:4173/` impresa por el script. Debe abrir sin aviso de certificado y mostrar **Datos actualizados desde la API**. Abre el menú de Chrome y usa **Instalar aplicación** o **Añadir a pantalla de inicio → Instalar** según la versión. Abre Ventana Segura desde su icono. Si Chrome ofrece solo un acceso directo, verifica si se abre en Chrome o en ventana propia y deja constancia. [Ayuda de Chrome para Android](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid) · [Tipos de instalación en Android](https://web.dev/learn/pwa/installation)

## iPhone con Safari

1. Abre `demo-ca.cer` en el iPhone y acepta la descarga del perfil. Ve a **Ajustes → Perfil descargado → Instalar**. Luego abre **Ajustes → General → Información → Ajustes de confianza de certificados** y activa la confianza total para la CA de mkcert. [Instalar un perfil en iPhone](https://support.apple.com/en-gb/102400) · [Activar confianza total para una CA](https://support.apple.com/en-ie/102390)
2. En Safari, abre la URL HTTPS del script y espera a ver **Datos actualizados desde la API**. Usa **Compartir → Añadir a pantalla de inicio**, activa **Abrir como app web** si tu versión lo muestra y pulsa **Añadir**. Abre Ventana Segura desde su icono mientras aún tienes Wi-Fi, para preparar los datos de la app instalada. [Guía de Safari en iPhone](https://support.apple.com/en-az/guide/iphone/iphea86e5236/26/ios/26)

## Prueba de salida en el teléfono

1. Abre desde el icono y espera a ver los dos trabajos de ejemplo. Cierra y vuelve a abrir online una vez si acabas de instalar.
2. Activa modo avión y confirma que Wi-Fi también quedó apagado. Cierra y vuelve a abrir desde el icono. Espera **Mostrando datos disponibles en este dispositivo**, dos trabajos y sus avisos de conflicto.
3. Desactiva modo avión, vuelve a la Wi-Fi del hotspot y recarga. Debe volver **Datos actualizados desde la API**. Al terminar, apaga la demo con `Ctrl+C`. Retira la CA de las credenciales de usuario de Android o elimina el perfil en **Ajustes → General → VPN y gestión de dispositivos** en iPhone.

Si no abre la URL, prueba esa misma dirección desde la laptop y comprueba que usaste la IP del hotspot. Si abre una advertencia TLS, verifica primero la IP del certificado, la CA que instalaste y la fecha de ambos equipos. Si la app abre desde el navegador y falla desde el icono sin conexión, comprueba primero que abriste y cargaste los datos desde ese mismo icono con Wi-Fi.

## Plan B

1. **La Wi-Fi funciona y falla la CA en Android.** Para el ensayo sintético, detén HTTPS y ejecuta `DEMO_HTTP=1 DEMO_IP=IP_DEL_HOTSPOT eva-mem-gate -- ./scripts/demo-https.sh`. En Chrome Android, si ese flag está disponible, abre `chrome://flags/#unsafely-treat-insecure-origin-as-secure`, habilítalo para `http://IP_DEL_HOTSPOT:4173` y reinicia Chrome. Abre esa URL HTTP y repite el calentamiento y la prueba sin red. Desactiva el flag al terminar. [Documentación de Chromium](https://chromium.googlesource.com/experimental/website/+/HEAD/site/Home/chromium-security/deprecating-powerful-features-on-insecure-origins.md)
2. **El hotspot o el teléfono fallan.** Ejecuta `DEMO_HTTP=1 DEMO_IP=127.0.0.1 eva-mem-gate -- ./scripts/demo-https.sh`. Abre `http://127.0.0.1:4173/` en Chrome en la laptop. En DevTools, activa **Modo dispositivo** y fija 390 × 844. Tras cargar los trabajos, verifica que el service worker controle la pestaña en **Application → Service Workers**, selecciona **Offline** en **Network** y recarga normalmente. Presenta el recorrido como una simulación en la laptop y vuelve a **No throttling** para recuperar la red. [Modo dispositivo](https://developer.chrome.com/docs/devtools/device-mode) · [Prueba offline en DevTools](https://developer.chrome.com/docs/devtools/network/reference/#offline)

## Riesgo detectado por la titular (9-dic 21:20)
La máquina de desarrollo es una VM Hyper-V con solo Ethernet (NAT). Un teléfono en el hotspot de la laptop física **no llega a la VM** sin reenvío de puertos. Para la demo: (1) correr la app directamente en la laptop física conectada al hotspot (clonar el repo y copiar los datos privados por canal del equipo), o (2) configurar en Windows un `netsh interface portproxy` del puerto 4173 hacia la IP de la VM y abrirlo en el firewall. Ensayar el jueves por la mañana con el teléfono real.
