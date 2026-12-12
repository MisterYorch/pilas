import type { DocumentoBusqueda, RespuestaBusqueda } from './contrato.js';

export * from './contrato.js';

export type FiltrosBusqueda = { tipo?: DocumentoBusqueda['tipo']; limite?: number };
export type Vectorizar = (textos: readonly string[], uso: 'passage' | 'query') => Promise<readonly Float32Array[]>;

const tokenizar = (texto: string) =>
  texto.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').match(/[\p{L}\p{N}]+/gu) ?? [];

const textoDocumento = ({ titulo, descripcion, referencia }: DocumentoBusqueda) =>
  [titulo, descripcion, referencia].filter(Boolean).join('\n');

function contar(terminos: string[]) {
  const frecuencias = new Map<string, number>();
  for (const termino of terminos) frecuencias.set(termino, (frecuencias.get(termino) ?? 0) + 1);
  return frecuencias;
}

function crearCorpus(documentos: readonly DocumentoBusqueda[]) {
  const porId = new Map(documentos.map((documento) => [documento.id, { ...documento }]));
  const frecuenciaDocumental = new Map<string, number>();
  let totalTerminos = 0;
  const filas = Array.from(porId.values(), (documento) => {
    const texto = textoDocumento(documento);
    const terminos = tokenizar(texto);
    const frecuencias = contar(terminos);
    for (const termino of frecuencias.keys()) {
      frecuenciaDocumental.set(termino, (frecuenciaDocumental.get(termino) ?? 0) + 1);
    }
    totalTerminos += terminos.length;
    return { documento, texto, frecuencias, longitud: terminos.length };
  });
  return { porId, filas, frecuenciaDocumental, promedio: totalTerminos / filas.length || 1 };
}

type Corpus = ReturnType<typeof crearCorpus>;

function bm25(corpus: Corpus, texto: string) {
  const pesos = new Map(Array.from(new Set(tokenizar(texto)), (termino) => {
    const n = corpus.frecuenciaDocumental.get(termino) ?? 0;
    return [termino, Math.log1p((corpus.filas.length - n + 0.5) / (n + 0.5))];
  }));
  const k1 = 1.2;
  const b = 0.75;
  return ({ frecuencias, longitud }: Corpus['filas'][number]) => {
    const ajuste = k1 * (1 - b + b * longitud / corpus.promedio);
    let puntaje = 0;
    for (const [termino, peso] of pesos) {
      const tf = frecuencias.get(termino) ?? 0;
      puntaje += peso * tf * (k1 + 1) / (tf + ajuste);
    }
    return puntaje;
  };
}

function magnitud(vector: Float32Array) {
  let suma = 0;
  for (const valor of vector) suma += valor * valor;
  return Math.sqrt(suma);
}

function coseno(a: Float32Array, b: Float32Array, normaA: number, normaB: number) {
  let producto = 0;
  for (let i = 0; i < a.length; i++) producto += a[i]! * b[i]!;
  return Math.min(1, producto / (normaA * normaB));
}

export function crearIndiceBusqueda(vectorizar?: Vectorizar) {
  let actual: { corpus: Corpus; vectores?: readonly Float32Array[]; normas?: number[] } = { corpus: crearCorpus([]) };
  let version = 0;

  async function indexar(documentos: readonly DocumentoBusqueda[]) {
    const siguiente = ++version;
    const corpus = crearCorpus(documentos);
    let vectores: readonly Float32Array[] | undefined;
    let normas: number[] | undefined;
    if (vectorizar && corpus.filas.length) {
      try {
        const calculados = await vectorizar(corpus.filas.map(({ texto }) => texto), 'passage');
        const magnitudes = calculados.map(magnitud);
        if (calculados.length === corpus.filas.length &&
          calculados.every((vector, i) => vector.length === calculados[0]!.length &&
            Number.isFinite(magnitudes[i]) && magnitudes[i]! > 0)) {
          vectores = calculados;
          normas = magnitudes;
        }
      } catch {
        // El corpus léxico sigue disponible aunque fallen los pesos del modelo.
      }
    }
    if (version === siguiente) actual = { corpus, vectores, normas };
  }

  async function ordenar(
    { corpus, vectores, normas }: typeof actual,
    texto: string,
    acepta: (documento: DocumentoBusqueda) => boolean,
    limite: number,
  ): Promise<RespuestaBusqueda> {
    if (!tokenizar(texto).length || !corpus.filas.some(({ documento }) => acepta(documento))) {
      return { modo: vectores ? 'semantico' : 'lexico', resultados: [] };
    }

    const puntuarLexico = bm25(corpus, texto);
    let modo: RespuestaBusqueda['modo'] = 'lexico';
    let puntuar = (i: number) => puntuarLexico(corpus.filas[i]!);
    if (vectores && normas && vectorizar) {
      try {
        const [consulta] = await vectorizar([texto], 'query');
        const norma = consulta ? magnitud(consulta) : 0;
        if (consulta && consulta.length === vectores[0]?.length && Number.isFinite(norma) && norma > 0) {
          modo = 'semantico';
          puntuar = (i) => coseno(consulta, vectores[i]!, norma, normas[i]!);
        }
      } catch {
        // Nunca se mezclan puntajes de ambos métodos en una respuesta.
      }
    }
    const resultados: RespuestaBusqueda['resultados'] = [];
    for (const [i, { documento }] of corpus.filas.entries()) {
      if (!acepta(documento)) continue;
      const puntaje = puntuar(i);
      if (!(puntaje > 0)) continue;

      // Solo se ordenan los mejores resultados vistos hasta aquí.
      let desde = 0;
      let hasta = resultados.length;
      while (desde < hasta) {
        const medio = Math.floor((desde + hasta) / 2);
        const anterior = resultados[medio]!;
        const orden = anterior.puntaje - puntaje || documento.id.localeCompare(anterior.id);
        if (orden < 0) hasta = medio;
        else desde = medio + 1;
      }
      if (desde >= limite) continue;
      if (resultados.length === limite) resultados.pop();
      resultados.splice(desde, 0, { ...documento, puntaje });
    }
    return { modo, resultados };
  }

  function buscar(texto: string, { tipo, limite = 12 }: FiltrosBusqueda = {}) {
    return ordenar(actual, texto, (documento) => !tipo || documento.tipo === tipo, limite);
  }

  async function parecidos(id: string, fueraDeVentana?: DocumentoBusqueda) {
    const origen = actual.corpus.porId.get(id) ?? fueraDeVentana;
    if (!origen) return null;
    return ordenar(actual, textoDocumento(origen),
      (documento) => documento.id !== id && (documento.tipo === 'falla' || documento.tipo === 'incidente'), 3);
  }

  return { indexar, buscar, parecidos };
}
