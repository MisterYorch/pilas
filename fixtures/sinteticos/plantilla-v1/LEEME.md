# Ventana Segura · Datos inventados

Los tres libros usan la [plantilla de importación v1](../../../docs/contratos/plantilla-importacion.md). Cada hoja lleva la marca «Datos inventados» en la nota de `A1` y en el encabezado de impresión. Las fechas y horas son texto, tal como las recibe la plantilla.

| Libro | Uso |
| --- | --- |
| `ventana-segura-sintetico.xlsx` | Planificación y pruebas de una semana. 12 estaciones, 11 interestaciones, 6 pozos, 1 patio, 8 actividades, 15 ítems de checklist (3 críticos) y 60 intervenciones de 5 empresas en 7 noches. |
| `ventana-segura-sintetico-errores.xlsx` | Mismas filas y catálogos con 8 casos añadidos a las 4 advertencias del escenario base. |
| `ventana-segura-fila-corregida.xlsx` | Solo el encabezado de `intervenciones` y la fila reparada `IOT-S-056` para reimportar en el mismo entorno una vez cargado el catálogo de zonas. |

Las noches empiezan del **10 al 16 de diciembre de 2026**, en hora local de la simulación. La ventana ficticia va de **22:00 a 05:00**. Las horas anteriores a las 05:00 pertenecen a la fecha calendario siguiente.

## Casos de planificación

Las reglas remiten al [catálogo v1](../../../docs/producto/reglas-v1.json) y a su [semántica](../../../docs/producto/REGLAS.md). Las filas y parámetros descritos son de prueba.

| Noche | IOT | Caso | Resultado esperado |
| --- | --- | --- | --- |
| 10 dic. | `001` y `002` | Interestación N-R, vía 1, de 23:30 a 23:55. Una orden pide corte de tracción y la otra pide energía. | `R01` por misma zona y vía. `R02` si no se aporta una confirmación de aislamiento compartible. |
| 10 dic. | `003` y `004` | Bombas de emergencia A y B de Estación Río, ambas vías, de 00:45 a 01:10. Las dos quedan fuera de servicio en la simulación. | `R01` por misma zona y vía. `R03` con el contexto sintético indicado abajo. |
| 10 dic. | `005` | Estación Lago. La intervención termina a las 05:10. | `R04` con apertura a las 05:00 y restitución sin margen. También advierte al importar. |
| 11 dic. | `013` y `014` | Estación Faro, vía 2, de 23:30 a 23:45. | `R01` por misma zona y vía. |
| 11 dic. | `014` y `015` | En Estación Faro, vía 2, una termina a las 23:55 y la otra empieza a esa hora. | Control negativo de `R01`. Son intervalos contiguos. |
| 12 dic. | `021` y `022` | Estación Faro (vía 1) e Interestación F-PR (ambas), de 23:25 a 23:40. Posiciones consecutivas en `orden_lineal`. | `R01` por adyacencia deducida. |
| 13 dic. | `029` y `030` | Estación Brisa y Pozo P-03, vía 1, de 00:30 a 00:45. Sus códigos se declaran adyacentes. | `R01` por adyacencia explícita. |
| 14 dic. | `037` | Pozo P-06. Celdas de inicio y fin de hora vacías. | Aviso «hora no consta». Evaluar la ventana completa; en este lote queda sin conflicto `R01`. |
| 14 dic. | `038` | Estación Álamo. `confianza=baja`. | Advertencia de importación. El catálogo no asigna una regla de conflicto a este caso. |
| 14 dic. | `039` | Interestación A-L. `requiere_corte_traccion` vacío en zona electrificada de la simulación. | Advertencia de importación. `R02` debe tratar ese dato como desconocido si se evalúa una interferencia. |

Todos los números de la tabla llevan el prefijo `IOT-S-`. Para `R03`, el consumidor aporta dos subsistemas de clase `bombeo` en `EST-R`, asociados a «Bombas pluviales A» (`IOT-S-003`) y «Bombas pluviales B» (`IOT-S-004`). Debe marcarlos fuera de servicio durante sus respectivos intervalos y configurar el máximo simultáneo en 1. Para `R04` se configura la apertura por zona a las 05:00 del día siguiente al inicio de la noche. La plantilla v1 carece de columnas para estos parámetros y estados.

Para la inspección de demo, abre `IOT-S-003`. El primer ítem de `BOM-A` es una medida crítica en cm con rango ficticio 30–50. El ensayo puede registrar una medida fuera de rango y abrir un hallazgo crítico. Al intentar aprobar, el estado del hallazgo permite comprobar `R05`. Los XLSX aportan el checklist y la orden, y el ensayo crea el hallazgo y su evidencia.

## Avisos de importación

Las ocho alteraciones se añaden al libro base, que conserva las advertencias de la fila 6 (horario de servicio), 38 (hora no consta), 39 (confianza baja) y 40 (corte de tracción desconocido). La copia cubre los seis errores y las seis advertencias del contrato.

| Fila Excel en `intervenciones` | IOT de origen | Alteración | Resultado esperado |
| --- | --- | --- | --- |
| 54 | `IOT-S-053` | `descripcion` queda vacía. | Error · obligatoria vacía. |
| 55 | `IOT-S-054` | `zona=ZONA-S-INEXISTENTE`. | Error · zona inexistente. |
| 56 | `IOT-S-055` | `fecha_inicio=2026-02-30`. | Error · fecha inválida. |
| 57 | `IOT-S-056` | `hora_fin=02:45` en la misma fecha que `hora_inicio=22:05`. | Error · fin antes que inicio. |
| 58 | `IOT-S-057` | `codigo_actividad=ACT-S-INEXISTENTE`. | Error · actividad inexistente. |
| 59 | `IOT-S-058` | Los identificadores de orden e IOT se duplican de la fila 53 (`IOT-S-052`). | Error · id duplicado. |
| 60 | `IOT-S-059` | `via=lateral`. | Advertencia · fuera de vocabulario. |
| 1 | Encabezado | Columna adicional `nota_demo`, con valor en la fila 61. | Advertencia · columna desconocida. |

Para ensayar la corrección, importa la copia de errores en un entorno limpio. En la fila 57 cambia `hora_fin` a **22:40** y reimporta solo esa fila. El libro de una fila ya incluye el cambio y usa el código de zona que cargó el primer lote. Ensaya el libro base y la copia de errores en entornos separados porque comparten identificadores.

El contrato advierte sobre empresas fuera de su vocabulario. Por eso, con su lista estándar se esperan avisos de empresa para los cinco alias ficticios. El validador prueba esa lista y comprueba los casos sembrados con los alias permitidos únicamente en su perfil de prueba. Para el aviso de corte desconocido, ese perfil considera electrificadas las interestaciones.

## Regenerar y validar

Desde la raíz del repo, con Python 3.10 o superior:

```sh
python3 -m venv /tmp/compufest-plantilla-v1
/tmp/compufest-plantilla-v1/bin/python -m pip install 'openpyxl==3.1.5'
/tmp/compufest-plantilla-v1/bin/python -B fixtures/sinteticos/plantilla-v1/generar.py
/tmp/compufest-plantilla-v1/bin/python -B fixtures/sinteticos/plantilla-v1/validar.py
```

Ambos scripts aceptan un directorio alternativo como argumento. El validador abre los XLSX y comprueba el esquema, las referencias, los vocabularios, las advertencias y los casos de programación con la semántica de catálogo. La integración con el importador y el motor de la aplicación se prueba aparte cuando esos cortes consumen los libros.
