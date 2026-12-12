# Pilas · Ronda sintética de Gavel

`libro.ts` genera un XLSX de la plantilla v1 con datos inventados. Dos órdenes de distintas empresas coinciden en horario y vía, en zonas contiguas. La orden `IOT-DEMO-BOMBA` necesita energía y trae tres puntos de la lista de chequeo de Bombas pluviales. El nivel del pozo entre 30 y 50 cm es crítico. También se comprueban la válvula de retención y la alarma de nivel alto. La otra orden pide corte de tracción.

1. Desde la raíz, ejecuta `npm ci`, `npm run build` y `node scripts/demo-preparar.mjs`. El último comando imprime el manifiesto de una ronda nueva en `datos/guion-demo/ronda-*/ronda.json`. Ahí están el Excel, el ID compartido de la bomba y las rutas de las tres bases.
2. Arranca cada base en un par de puertos distinto. En dos terminales, usa las rutas `base` y `evidencias` del estado elegido. Ejemplo para el conflicto.

   ```sh
   API_SEMILLA_SINTETICA=0 PORT=19281 DATABASE_PATH='<base>' EVIDENCIAS_DIR='<evidencias>' npm run start -w apps/api
   API_PORT=19281 npm run preview -w apps/web -- --host 127.0.0.1 --port 14281 --strictPort --bypass-lock
   ```

   Repite con `19282/14282` y `19283/14283` para el crítico abierto y la cadena resuelta. Añade la ruta `abrir` del manifiesto al origen web de cada estado. Deja listas las tres pestañas. Cumplimiento se abre con la ruta `cumplimiento` en el origen de la cadena resuelta.
3. Di «Estado preparado» al cambiar de pestaña. Para la ronda siguiente, crea un manifiesto nuevo y reinicia cada par con su nueva base y directorio de evidencias. Usa un perfil limpio para cada ronda.

Cada base es una copia SQLite independiente. El conflicto está intacto en la primera. En las otras dos se replanteó el corte al final de la franja de la bomba mediante un evento de replanificación. La segunda contiene un crítico abierto asociado al control de la bomba. La tercera conserva su cierre con evidencia y la cadena firmada por los tres roles simulados.

Hasta integrar TMP-52, la API normal devuelve HTTP 501 al consultar una foto. Las bases conservan los archivos y los eventos de evidencia. El ensayo E2E usa el adaptador de evidencias de la suite de Entrega para mostrar las fotos en ese corte. Regenera las rondas después de integrar TMP-52, con su migración de evidencias.
