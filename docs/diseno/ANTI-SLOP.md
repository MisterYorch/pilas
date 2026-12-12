<!-- Investigación pública (TMP-22, T-26). Guía obligatoria para los cortes de UI. -->
# 15 reglas para revisar Ventana Segura

Usa esta lista sobre Noche, Inspección, Entrega e Importar. Cada regla incluye una comparación que se puede revisar en pantalla. Todos los rótulos, órdenes, zonas, horas y cifras de ejemplo son inventados. El origen de las convenciones visuales es el sistema «La linterna de túnel». Los recorridos están en [Patrones de UX](PATRONES.md).

## Qué debe entenderse a primera vista

1. **Abre con una decisión de turno.** Pon la noche y su conflicto en el primer encuadre.  
   **Bien:** «Noche» muestra el cruce de dos órdenes y el enlace «Ver conflicto». **Mal:** cuatro tarjetas de totales arriba y el choque debajo del pliegue.
2. **Usa el amarillo chaleco una vez por pantalla.** Resérvalo para la acción principal disponible.  
   **Bien:** «Guardar hallazgo» en amarillo y «Volver» como acción secundaria. **Mal:** amarillo en subtítulos, tarjetas, filtros y los dos botones del pie.
3. **Construye profundidad con superficies planas.** Aplica los radios del sistema. Reserva la sombra para hojas, menús y otros elementos flotantes.  
   **Bien:** filas separadas por línea, marcador de 6 px y una hoja inferior con sombra. **Mal:** una cápsula sombreada por cada dato y un degradado morado en el fondo.
4. **Escribe rótulos que identifiquen el trabajo.** Dedica Barlow Condensed al título, Atkinson al texto y mono a horas e identificadores. En Túnel usa texto de cuerpo de 20 px y un mínimo de 16 px.  
   **Bien:** «Inspección» y debajo «OT-DEMO-12 · 00:18». **Mal:** «CENTRO INTELIGENTE DE OPERACIONES», horas en tipografía ornamental y notas a 11 px.
5. **Cada icono cumple una función.** Conserva la forma semántica, la palabra y el color de los estados.  
   **Bien:** triángulo con «Conflicto» y octágono con «Bloqueado», distinguibles en gris. **Mal:** destellos decorativos, puntos rojo y verde sin texto e iconos idénticos para los dos estados.

## Qué puede hacer el supervisor

6. **Ajusta la densidad a la tarea.** En Noche, conserva el eje de horas y una lista equivalente. En Túnel, muestra una decisión a la vez, con 56 px por objetivo, 12 px entre objetivos y 64 px para la acción principal.  
   **Bien:** «Cumple», «No cumple» y «No aplica» en tres filas que se alcanzan con el pulgar. **Mal:** una cuadrícula con seis acciones pequeñas que compiten con la pregunta.
7. **Muestra el progreso con lo que falta.** Cuenta los puntos respondidos y nombra los críticos pendientes.  
   **Bien:** «7 de 8 respondidos · 1 crítico pendiente». **Mal:** un anillo animado que dice «88 % completado» sin explicar el punto que queda.
8. **Dibuja el choque donde ocurre.** Usa intersección rayada, código y lista accesible. Explica el efecto en lenguaje llano.  
   **Bien:** «C-DEMO-01 · Zona de prueba B · 00:20–00:40» abre las dos órdenes y la regla. **Mal:** una barra brillante con la etiqueta «Riesgo alto» y sin acceso a sus causas.
9. **Mantén visible la acción bloqueada.** Conserva foco, motivo y forma de resolverlo.  
   **Bien:** «Aprobar entrega» visible junto a «Hallazgo H-DEMO-04 abierto» y «Ver hallazgo». **Mal:** ocultar el botón o dejarlo gris con una explicación que aparece solo al pasar el cursor.
10. **Asocia evidencia y firmas al registro que les da sentido.** Muestra el punto de la foto y el rol y hora de cada confirmación.  
    **Bien:** «Punto 4 · Foto adjunta · 00:18» y «Recepción confirmada · Operador simulado · 00:42». **Mal:** una galería sin orden de origen y una firma suelta que dice «OK».

## Qué sabe el sistema y cómo se recupera

11. **Declara dónde está guardado el trabajo.** Usa acuses distintos para el teléfono y el servidor.  
    **Bien:** «Guardado en este teléfono · 1 en cola», luego «Sincronizado» al confirmar el envío. **Mal:** una marca verde que dice «Listo» al guardar sin red.
12. **Describe el fallo con causa y acción.** Pon el mensaje junto al dato o control que se puede corregir.  
    **Bien:** «Fila 12 · Fecha de fin anterior al inicio» con «Editar fila 12». **Mal:** un aviso flotante que dice «Algo salió mal. Inténtalo más tarde».
13. **Dale al vacío su alcance.** Distingue ausencia de plan, filtros, evaluación incompleta y fallo de carga.  
    **Bien:** «Sin coincidencias con estos filtros» con «Quitar filtros». **Mal:** «Todo está en orden» ante una consulta sin resultados.
14. **Muestra las condiciones de cada afirmación.** Distingue datos inventados, roles simulados, regla por validar y entradas desconocidas.  
    **Bien:** «Datos inventados · Rol simulado» y «Por verificar · Falta la vía. Regla configurable · validar con el Metro». **Mal:** «Riesgo 0 · Seguridad certificada» calculado con un campo vacío.
15. **Cada indicador lleva fórmula y salida.** Muestra numerador, denominador y alcance antes de pedir que alguien actúe sobre un porcentaje.  
    **Bien:** «75 % · 6 aprobadas de 8 programadas en esta ventana» con «Ver intervenciones» y «Exportar a Excel». **Mal:** «75 % de eficiencia» en una tarjeta animada sin desglose.
