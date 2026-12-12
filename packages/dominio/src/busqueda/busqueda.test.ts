import { describe, expect, it } from 'vitest';
import { crearIndiceBusqueda, type DocumentoBusqueda } from './index.js';

const documentos: DocumentoBusqueda[] = [
  { id: 'plan-1', tipo: 'intervencion', titulo: 'Ensayo del motor hidráulico', referencia: 'TALLER-81' },
  { id: 'punto-1', tipo: 'checklist', titulo: 'Verificar presión en la línea hidráulica' },
  { id: 'falla-1', tipo: 'falla', titulo: 'Motor hidráulico inmóvil' },
  { id: 'inc-1', tipo: 'incidente', titulo: 'Mancha de pintura en el almacén' },
];

describe('índice de búsqueda', () => {
  it('busca con BM25, sin distinguir tildes, y filtra por tipo', async () => {
    const indice = crearIndiceBusqueda();
    await indice.indexar(documentos);
    const resultado = await indice.buscar('HIDRAULICO motor', { tipo: 'falla' });
    expect(resultado).toMatchObject({ modo: 'lexico', resultados: [{ id: 'falla-1' }] });
    expect(resultado.resultados[0]?.puntaje).toBeGreaterThan(0);
    expect((await indice.buscar('taller-81')).resultados.map(({ id }) => id)).toEqual(['plan-1']);
    expect((await indice.buscar('')).resultados).toEqual([]);
  });

  it('busca por significado con el mismo contrato y propone solo antecedentes distintos', async () => {
    const indice = crearIndiceBusqueda(async (textos) =>
      textos.map((texto) => Float32Array.from(texto.includes('pintura') ? [0, 1] : [1, 0])),
    );
    await indice.indexar(documentos);
    expect(await indice.buscar('La bomba se detuvo', { tipo: 'intervencion' })).toMatchObject({
      modo: 'semantico', resultados: [{ id: 'plan-1', puntaje: 1 }],
    });
    expect(await indice.parecidos('plan-1')).toMatchObject({
      modo: 'semantico', resultados: [{ id: 'falla-1', puntaje: 1 }],
    });
    expect((await indice.parecidos('falla-1'))?.resultados).toEqual([]);
    expect(await indice.parecidos('desconocido')).toBeNull();
  });

  it('usa BM25 si falla la indexación o si falla la inferencia de una consulta', async () => {
    const roto = crearIndiceBusqueda(async () => { throw new Error('sin modelo'); });
    const consultaRota = crearIndiceBusqueda(async (textos, uso) => {
      if (uso === 'query') throw new Error('sin inferencia');
      return textos.map(() => Float32Array.from([1, 0]));
    });
    for (const indice of [roto, consultaRota]) {
      await indice.indexar(documentos);
      expect(await indice.parecidos('plan-1')).toMatchObject({
        modo: 'lexico', resultados: [{ id: 'falla-1' }],
      });
    }
  });

  it('conserva los 50 mejores resultados y desempata por identificador', async () => {
    const indice = crearIndiceBusqueda(async (textos) => textos.map((texto) =>
      Float32Array.from(texto === 'Motor destacado' ? [1, 0] : [1, 1]),
    ));
    const antecedentes = Array.from({ length: 60 }, (_, i): DocumentoBusqueda => ({
      id: `falla-${String(i).padStart(2, '0')}`, tipo: 'falla', titulo: 'Motor de prueba',
    })).reverse();
    await indice.indexar([...antecedentes, { id: 'ultimo', tipo: 'falla', titulo: 'Motor destacado' }]);
    const resultado = await indice.buscar('Motor destacado', { limite: 50 });
    expect(resultado.resultados.map(({ id }) => id)).toEqual([
      'ultimo', ...antecedentes.slice().reverse().slice(0, 49).map(({ id }) => id),
    ]);
  });

  it('reemplaza el corpus y conserva la última indexación incluso si termina antes', async () => {
    const indice = crearIndiceBusqueda(async (textos) => {
      if (textos.some((texto) => texto.includes('pintura'))) {
        await new Promise((resolver) => setTimeout(resolver, 10));
      }
      return textos.map(() => Float32Array.from([1, 0]));
    });
    await Promise.all([indice.indexar(documentos), indice.indexar(documentos.slice(0, 1))]);
    expect((await indice.buscar('motor')).resultados.map(({ id }) => id)).toEqual(['plan-1']);
  });
});
