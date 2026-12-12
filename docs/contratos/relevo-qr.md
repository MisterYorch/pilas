# Relevo QR de Pilas

TMP-128. Antes de salir de la red de la estación, ambos equipos abren y sincronizan Pilas en el mismo origen HTTPS. La laptop debe estar inscrita como supervisor. El teléfono guarda el directorio de receptores de su sesión para poder elegir la laptop sin red. Los identificadores cortos de dispositivo permiten reconocer el equipo.

## Inscripción

`POST /v2/relevo/dispositivos` usa el mismo origen y las cabeceras de sesión del registro común. Acepta `{dispositivoId, firmaPublica, cifradoPublico, prueba}`. El navegador conserva las claves privadas no exportables en IndexedDB. Envía ambas claves públicas P-256 en formato SEC1 sin comprimir (base64url) y firma la inscripción, incluidos servidor, actor, dispositivo y ambas claves. El servidor fija actor, rol y empresa a partir de la sesión. Una inscripción idéntica se puede repetir para actualizar el directorio. Cambiar la clave o el vínculo de una inscripción exige reprovisionamiento. La respuesta contiene `{receptores: [{actorId, dispositivoId, cifradoPublico}]}`.

## Transporte y confirmación

El sobre interno v2 conserva los eventos en el formato de `POST /v2/eventos`, añade `receptor: {actorId, dispositivoId}` a la cabecera y firma su hash mediante ECDSA P-256/SHA-256. El hash canónico cubre toda la cabecera y los hashes de cada evento en orden. Las firmas usan los 64 bytes de Web Crypto en base64url y un prefijo distinto para emisión, confirmación e inscripción.

Los cuadros `PILAS2:<grupo>:<i>/<n>:<crc32>:<base64url>` y el texto copiado contienen la misma carga cifrada. El teléfono usa una clave ECDH efímera P-256 y HKDF-SHA-256 para derivar AES-256-GCM. La carga pública contiene versión, clave efímera, nonce y texto cifrado con etiqueta de autenticación. La laptop puede descifrar y revisar sin red. La vista previa declara el autor y el servidor lo verifica al confirmar.

`POST /v2/relevo` recibe `{sobre, dispositivoReceptor, firmaReceptor}` por la conexión HTTPS de estación. La laptop firma el hash del sobre con su clave inscrita. El servidor exige rol supervisor, destino coincidente y pruebas de ambos dispositivos, verifica la empresa y el rol vigentes y aplica cada captura por el registro común. Conserva la regla de que un supervisor solo puede recibir sus propios registros de supervisor.

El lote tiene como máximo 40 eventos, 32 KiB en el sobre firmado y 48 KiB al cifrar. La API limita el cuerpo a 64 KiB. Solo viajan inicio, respuesta, hallazgo sin foto y comentario. El teléfono ofrece los siguientes lotes en orden de captura y las fotos esperan al Wi-Fi.

## Acuses y confianza

El servidor conserva por hash los resultados de cada lote en la misma transacción que los eventos y la auditoría. Una denegación de negocio 403, 404, 409 o 422 de un evento queda terminal para ese sobre. La revisión de un conflicto se hace en la cola normal. Un fallo operativo aborta la transacción y permite confirmar de nuevo. Al repetir un lote, se conservan las denegaciones y los eventos aceptados se muestran como duplicados.

La vinculación acredita posesión de las claves inscritas. En la demo, la sesión sigue usando actores simulados por acta y el directorio depende del servidor de la estación. La identidad institucional, el alta autorizada y la revocación de dispositivos quedan para el piloto.
