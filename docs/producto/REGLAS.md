# Catálogo v1 de reglas de seguridad

Estado: propuesta configurable; toda regla indica «validar con el Metro». No es una certificación ni sustituye el contrato, procedimientos aprobados o autoridad competente. Las referencias públicas sostienen el propósito del control, no sus parámetros locales.

## Contrato de evaluación

El archivo `reglas-v1.json` es declarativo, versionado y cargable sin recompilar. Cada regla tiene `id` estable, `tipo`, `parametros`, `severidad` (`bloquea` o `alerta`), `explicacion` con marcadores `{campo}`, y `fuente` con referencias y límite de aplicabilidad. `validar_con_el_metro: true` recuerda que el dueño debe validar umbrales, roles, zonas y procedimiento antes de activar la regla. El motor no infiere datos ausentes: produce `indeterminado` cuando falten entradas necesarias y la política indicada en parámetros define si alerta o bloquea.

Una evaluación devuelve regla, decisión (`conflicto`, `sin_conflicto`, `indeterminado`), severidad, registros implicados, marcadores resueltos y versión del catálogo. No muta intervenciones. Los parámetros efectivos se conservan junto a la decisión para hacerla reproducible.

## Semántica de campos v1

- Intervalo: `fecha_inicio` + `hora_inicio` hasta `fecha_fin` + `hora_fin`, intervalo semiabierto `[inicio, fin)`. Si falta hora, la plantilla advierte y asume la ventana completa; el motor usa los límites configurados para esa fecha. Fecha fin ausente equivale a inicio; fin anterior al inicio es error de importación y no llega al motor.
- Zona: `zona` identifica un código de `zonas`. Dos intervenciones coinciden espacialmente si sus códigos son iguales o uno aparece en `adyacentes` del otro. Si no hay lista, adyacencia se deriva de posiciones consecutivas de `orden_lineal`; no se inventa una distancia. Para reglas se exige mismo `via` o `ambas`; vía desconocida se trata como indeterminada.
- Franjas: cualquier cruce de intervalos semiabiertos es solape temporal; contacto exacto en un extremo no lo es. La invasión de apertura compara el fin previsto con el inicio de servicio parametrizado por fecha y zona.
- `requiere_corte_traccion` y `requiere_energia`: `si`/`no` son explícitos; vacío significa desconocido, nunca `no`. La regla de interferencia eléctrica bloquea una combinación si hay demanda de corte y el trabajo concurrente requiere energía, salvo que una evaluación de aislamiento aprobada declare compartible la protección. No prueba aislamiento ni ausencia de tensión.
- `sistema` y `empresa`: texto de la intervención. Para comparar sistemas se normalizan espacios y mayúsculas, sin equivalencias inventadas. Empresas se comparan por igualdad normalizada.
- Hallazgos, evidencia y aprobación no son columnas de `intervenciones`: el consumidor aporta estado del checklist/hallazgo, autores, rol, marcas temporales y adjuntos desde sus contratos de dominio. Ausencia de evidencia significa que el cierre no está demostrado.
- Estado de servicio, códigos de subsistema de emergencia, criticidad, inicio de servicio por fecha/zona, permisos y roles son parámetros/datos autorizados externos al contrato v1. Sin ellos la regla correspondiente es indeterminada, no se presume condición segura.

## Tipos soportados

`solape_zona_tiempo` compara zona igual/adyacente, vía compatible e intervalos; `interferencia_traccion_energia` detecta corte requerido frente a energía requerida en la misma zona/ventana; `redundancia_emergencia` cuenta sistemas definidos por estación y clase; `invade_apertura` compara fin con servicio; `hallazgo_critico_abierto` y `hallazgo_vencido` consultan hallazgos vinculados; `segregacion_aprobacion` compara identidad ejecutora/aprobadora; `cierre_con_evidencia` valida evidencia y aceptación; `permiso_incompleto` valida los requisitos declarados; `restauracion_sin_prueba` exige prueba aceptada; `orden_sin_trazabilidad` comprueba identificador y procedimiento; `cambio_frecuencia_sin_aprobacion` requiere análisis y aprobación. Las reglas que dependen de entidades ausentes en plantilla requieren adaptador de dominio y no se ejecutan solo con la fila importada.

## Catálogo inicial

Las 12 reglas y sus dos ejemplos sintéticos ejecutables por un motor están en `reglas-v1.json`. Los ejemplos son únicamente datos ficticios. Sus expectativas ilustran el predicado, no umbrales operativos autorizados.

## Fuentes y límites

- Plantilla de importación Excel v1: `docs/contratos/plantilla-importacion.md` (campos y avisos).
- Reglamento de Higiene y Seguridad EPMMQ, arts. 106–107: https://metrodequito.gob.ec/wp-content/uploads/2026/02/reglamento-higiene-seguridad-epmmq.pdf (confirmar vigencia y alcance con Jurídico).
- EN 50126-1/-2 (RAMS): https://knowledge.bsigroup.com/products/railway-applications-the-specification-and-demonstration-of-reliability-availability-maintainability-and-safety-rams-generic-rams-process (resumen público; texto licenciado).
- EN 50110-1: https://www.dinmedia.de/en/standard/din-en-50110-1/365633685 (alcance público; procedimiento local requerido).
- NFPA 130: https://www.nfpa.org/codes-and-standards/nfpa-130-standard-development/130 (alcance público; edición adoptada y cláusulas por verificar).
- EN 13460 (documentación de mantenimiento): https://osha.europa.eu/sites/default/files/63_procurement-maintenance-services.pdf (referencia de título/alcance).
- ISO 55000:2024: https://www.iso.org/standard/83053.html (principios de gestión de activos; requisitos auditables en ISO 55001).
- OSHA 1910.147: https://www.osha.gov/laws-regs/regulations/standardnumber/1910/1910.147 (solo práctica referencial; no se presenta como ley ecuatoriana).
