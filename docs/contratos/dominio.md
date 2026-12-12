# Contrato · Dominio

Dueño · TMP-11 · Consumidores · `apps/api`, `apps/web` · Versión · 1 · Estado · Vigente · Código · `packages/dominio/src/contratos/` y `packages/dominio/src/conflictos/`

## Esquemas

Los esquemas Zod exportan Empresa, Sistema, Zona, Actividad, Intervencion, Regla, Conflicto, ItemChecklist, Hallazgo, EventoEntrega y ResultadoCumplimiento. `Zona` usa `ordenLineal` y puede declarar `adyacentes`; `Actividad` conserva `periodicidadTexto` y `periodicidadDias`. `Intervencion` usa exactamente los campos de la plantilla vigente: `numeroOrden`, `numeroIot`, `empresa`, `sistema`, `responsable`, `cuadrilla`, `tipo`, `codigoActividad`, `inicio`, `fin`, `zona`, `via`, `zonasEstacion`, `categoriaRiesgo`, `requiereCorteTraccion`, `requiereEnergia`, `descripcion`, `fuente`, `confianza`. Requiere al menos uno entre `numeroOrden` y `numeroIot`. `ItemChecklist` sigue las columnas de la hoja checklist.

## Evaluación de conflictos

`evaluarConflictos(intervenciones, reglas?, catalogo?): Conflicto[]` es pura y determinista. Sin reglas explícitas usa el [catálogo v1](../producto/reglas-v1.json) y ejecuta R01 (proximidad) y R02 (tracción y energía). `cargarCatalogoReglas(datos)` valida catálogos que el consumidor puede suministrar como tercer argumento. Los resultados del catálogo incluyen decisión, severidad, explicación para lectura, explicación del catálogo, versión y parámetros. Los otros tipos de regla quedan disponibles como datos para sus cortes.

R01 evalúa solapes en la misma zona o adyacentes. Si alguna zona declara `adyacentes`, se usan las listas. Si ninguna declara lista, se deduce por diferencia de uno en `ordenLineal`. Un solape confirmado en la misma zona usa la severidad del catálogo. R01 entre zonas adyacentes queda en `alerta`. Las vías disjuntas se excluyen si el catálogo pide compararlas. Una vía ausente deja R01 en `indeterminado` con `alerta`. R02 coteja el requerimiento explícito de corte de un trabajo y el de energía de otro. Considera la relación de zona del catálogo y conserva una decisión indeterminada si falta vía. No verifica protecciones eléctricas.

Una lista explícita de objetos `Regla` conserva la evaluación del esqueleto para los tipos `proximidad` y `traccion-energia` y sus identificadores. Los intervalos siguen siendo semiabiertos. Si una hora no consta se usan los límites convencionales de la fecha del esqueleto.

## Cambios permitidos

Los esquemas rechazan campos extra en los tres esquemas de importación y fechas/horas con formato inválido. Los cambios incompatibles requieren versión nueva y migración.
