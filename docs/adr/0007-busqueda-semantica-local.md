# ADR 0007 · Búsqueda por significado con embeddings locales y plan B léxico

Estado · Aceptada (pendiente del dictamen de REV-BUSQUEDA, T-62)  
Fecha y responsable · 2026-12-09 22:22 GYE · titular T-3  
Ticket · TMP-43 (C-BUSQUEDA)

## Contexto y decisión

Idea del propietario aceptada con ajuste (`docs/orchestration/audits/idea-busqueda-embeddings-2026-12-09.md`): buscar por significado en planes, checklists e intervenciones, y sugerir fallas parecidas, que es el puente que faltaba entre los avisos del Track 1 y los planes del Track 3. Decisión:
- Modelo **`Xenova/multilingual-e5-small` cuantizado q8**, en CPU con `@huggingface/transformers` (Apache-2.0), guardado **fuera del repo** en `~/.ventana-segura/modelos/` por un script explícito (`npm run modelo:descargar`) con revisión e integridad fijadas. La app nunca lo descarga en la demo ni hace llamadas externas en ejecución.
- **Plan B léxico (BM25)** con la misma interfaz, activado si el modelo falta, con aviso visible.
- Las sugerencias se muestran como «parecido, revisar» con su puntaje; nunca como enlace confirmado ni como causa.
- Vectores derivados en SQLite (serie 080) dentro de la base local, fuera del repo.

## Consecuencias y evidencia

Medido por C-BUSQUEDA con 32 registros sintéticos y 20 consultas: E5 q8 carga en 2,4 s, consulta en ~7 ms (p95 8 ms) con 664 MiB de RSS; BM25 consulta en 0,12 ms con 108 MiB. Alternativas: modelos mayores (bge-m3) descartados por memoria en una VM ya al límite; servicios en la nube, descartados por confidencialidad (ADR 0006). Reconsiderar si la RAM de la laptop de la demo no aguanta: arrancar en BM25 y cargar el modelo bajo demanda.

## Evidencia · TMP-78 · 10 de diciembre de 2026

`MODELO_DIR=<carpeta temporal fuera del repo> npm run modelo:descargar` descargó y verificó los cuatro archivos fijados en `apps/api/src/rutas/busqueda/modelo-config.ts`. Quedaron en `$MODELO_DIR/Xenova/multilingual-e5-small/`, la ruta que abre la API con esa misma variable. Sin override, ambos usan `~/.ventana-segura/modelos/`. La ruta `GET /busqueda` devolvió modo `semantico` al arrancar otro proceso en un namespace Linux (`unshare -Urn`) que solo tenía loopback y carecía de ruta a Internet. Con `MODELO_DIR` vacío, la misma prueba devolvió modo `lexico`.

Medición por HTTP en loopback, Node 22.22.1, CPU y SQLite en memoria. Se sembraron 32 antecedentes sintéticos, se midió el tiempo desde la carga de la aplicación hasta `/salud`, luego la primera consulta y 20 repeticiones. «Caliente» significa archivos del modelo recién verificados y disponibles en caché del sistema operativo, con un proceso nuevo. La primera consulta incluye carga del modelo e indexación, que la API realiza bajo demanda. La pregunta en inglés encontró «El motor eléctrico no gira al encenderlo.» en ambos modos, mediante el término «motor» en BM25.

| Modo | API lista | Primera consulta | Mediana | p95 |
| --- | ---: | ---: | ---: | ---: |
| E5 q8 | 530 ms | 2.555 ms | 10,24 ms | 13,36 ms |
| BM25 | 466 ms | 44 ms | 3,35 ms | 9,06 ms |

La conversación de Ctrl+J muestra hasta tres resultados. Para texto libre, exige coseno mayor a 0,83 en modo semántico o puntaje BM25 positivo con al menos una palabra compartida después de filtrar palabras frecuentes. Los puntajes sirven para recuperar fichas. Una consulta por un identificador con guiones exige que el código completo aparezca en el ID o la referencia del registro y muestra ese criterio.

El motor que no arranca puntuó 0,857 y el agua estancada, 0,844 en los ejemplos sintéticos. La pregunta sobre la capital de Japón (0,774) y una paráfrasis sobre una fuga en la válvula (0,829) se abstuvieron. El dictamen también documentó abstención para «alumbrado», «semáforos» y «bonbas pluviales». Con «alumbrado» una bomba puntuó 0,804 y la luminaria 0,802, por lo que se conserva el umbral 0,83.
