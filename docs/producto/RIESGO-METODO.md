<!-- Método sin datos del Metro. -->
# Método explicable de priorización de auditorías

## Alcance

El puntaje ordena intervenciones para revisión humana; no estima probabilidad de accidente ni autoriza trabajos. Sus entradas conservan la fuente y el período. Un dato ausente queda como `sin dato`, nunca como cero. Los pesos y topes son parámetros de configuración local que requieren validación de la titular y de personal técnico; los valores propuestos abajo son iniciales, no calibrados con resultados operacionales.

## Función pura en TypeScript

```ts
type NivelRiesgo = "bajo" | "medio" | "alto";
type Factor = "plan" | "fallas" | "atraso" | "vueltas" | "emergencia";

type EntradaRiesgo = {
  riesgoPlan?: NivelRiesgo | null;       // solo categoría explícita de la intervención
  fallasRecientes?: number | null;       // conteo para zona+sistema+período declarado
  minutosAtraso?: number | null;         // suma atribuible a la zona+sistema, si existe
  vueltasCanceladas?: number | null;     // suma atribuible a la zona+sistema, si existe
  tocaSistemaEmergencia?: boolean | null; // false es dato; null/ausente es sin dato
};

type ConfigRiesgo = {
  pesos: Record<Factor, number>;
  topes: { fallas: number; atrasoMin: number; vueltas: number };
};

type ResultadoRiesgo = {
  puntaje: number | null; // 0–100; null si no hay factores utilizables
  cobertura: number;      // porcentaje del peso total respaldado por datos
  factoresUsados: Factor[];
  factoresSinDato: Factor[];
};

const CONFIG_INICIAL: ConfigRiesgo = {
  pesos: { plan: 0.35, fallas: 0.25, atraso: 0.15, vueltas: 0.15, emergencia: 0.10 },
  topes: { fallas: 5, atrasoMin: 60, vueltas: 1 },
};

export function puntuarIntervencion(
  entrada: EntradaRiesgo,
  config: ConfigRiesgo = CONFIG_INICIAL,
): ResultadoRiesgo {
  const niveles: Record<NivelRiesgo, number> = { bajo: 0, medio: 0.5, alto: 1 };
  const factores: Partial<Record<Factor, number>> = {};
  const nivel = entrada.riesgoPlan;
  if (nivel === "bajo" || nivel === "medio" || nivel === "alto") factores.plan = niveles[nivel];
  const normalizar = (n: number | null | undefined, tope: number) =>
    typeof n === "number" && Number.isFinite(n) && n >= 0 && tope > 0
      ? Math.min(n / tope, 1)
      : undefined;
  const fallas = normalizar(entrada.fallasRecientes, config.topes.fallas);
  const atraso = normalizar(entrada.minutosAtraso, config.topes.atrasoMin);
  const vueltas = normalizar(entrada.vueltasCanceladas, config.topes.vueltas);
  if (fallas !== undefined) factores.fallas = fallas;
  if (atraso !== undefined) factores.atraso = atraso;
  if (vueltas !== undefined) factores.vueltas = vueltas;
  if (typeof entrada.tocaSistemaEmergencia === "boolean")
    factores.emergencia = entrada.tocaSistemaEmergencia ? 1 : 0;

  const totalPesos = Object.values(config.pesos).reduce((a, b) => a + Math.max(0, b), 0);
  const factoresUsados = (Object.keys(config.pesos) as Factor[])
    .filter((f) => factores[f] !== undefined && config.pesos[f] > 0);
  const pesoDisponible = factoresUsados.reduce((a, f) => a + config.pesos[f], 0);
  const suma = factoresUsados.reduce((a, f) => a + factores[f]! * config.pesos[f], 0);
  const factoresSinDato = (Object.keys(config.pesos) as Factor[])
    .filter((f) => factores[f] === undefined && config.pesos[f] > 0);
  return {
    puntaje: pesoDisponible === 0 ? null : Math.round((100 * suma / pesoDisponible) * 100) / 100,
    cobertura: totalPesos === 0 ? 0 : Math.round((100 * pesoDisponible / totalPesos) * 100) / 100,
    factoresUsados,
    factoresSinDato,
  };
}
```

Fórmula: para cada factor disponible, se normaliza a `[0,1]`; el resultado es `100 × suma(valor × peso) / suma(pesos disponibles)`. Los factores ausentes no aportan cero y se excluyen del denominador. `cobertura` advierte cuánto del peso configurado tiene evidencia. Si no hay ninguno, no existe puntaje.

## Interpretación y normalización

- `riesgoPlan`: solo transformar una categoría explícita `bajo/medio/alto` de la intervención (0/0,5/1). Un texto de peligro de un plan, por sí solo, no se convierte a nivel de riesgo.
- `fallasRecientes`: contar avisos dentro de una ventana declarada, después de normalizar ubicación y sistema. Normalización inicial: `min(conteo / tope, 1)`. No unir activos o categorías por similitud textual.
- `minutosAtraso` y `vueltasCanceladas`: normalizar cada total con su tope configurable. Solo usar atribuciones explícitas a la misma zona y sistema; si el informe solo dice «Sistema» o «Tren», conservarlo sin clasificar, no repartirlo entre sistemas.
- `tocaSistemaEmergencia`: `true` solo si el vínculo de la intervención con PCI, salida de emergencia u otro sistema de emergencia está documentado; `false` solo cuando se verificó que no aplica. En otro caso es `sin dato`.
- Zona: conservar siempre el texto fuente y agregar un alias con regla y confianza. Usar código explícito del plan/leyenda o nombre de estación inequívoco. Un código compuesto o global sin tramo identificable queda sin mapear; no inferir estación padre.
- Mostrar puntaje, cobertura, período, fuente por factor y factores sin dato en la interfaz. Los pesos/tope cambian sin migrar registros históricos: guardar versión de configuración para cada cálculo.

## Casos sintéticos de prueba

Con `CONFIG_INICIAL` (solo datos ficticios):

1. Todos los factores al máximo (`alto`, 5 fallas, 60 min, 1 vuelta, emergencia `true`) → puntaje `100`, cobertura `100`.
2. Solo `riesgoPlan: "alto"` → puntaje `100`, cobertura `35` (corregido por C-AUDITAR: solo hay un factor con dato); muestra cuatro factores `sin dato`.
3. Todos los campos ausentes → puntaje `null`, cobertura `0`; no genera orden de prioridad artificial.
4. `riesgoPlan: "bajo"`, `fallasRecientes: 0`, emergencia `false`, atraso y vueltas ausentes → puntaje `0`, cobertura `70`; ceros y `false` explícitos son datos, no ausencias.

Estas pruebas son ejemplos para implementar después; no usan datos del Metro ni calibran pesos.
