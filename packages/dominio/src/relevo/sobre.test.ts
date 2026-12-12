import { createHash, randomUUID } from 'node:crypto';
import {
  cifrarSobre, descifrarSobre, generarCifradoRelevo, generarFirmaRelevo, publicarClave, verificarFirma,
} from './crypto.js';
import { describe, expect, test } from 'vitest';
import {
  LIMITES_RELEVO, TIPOS_RELEVO, crc32Hex, crearReunion, jsonCanonico, leerTextoRelevo, sellarSobre, textoUnico, trocear, verificarSobre,
  type CabeceraSobre, type SobreRelevo,
} from './sobre.js';

// Datos inventados: ningún identificador procede del Metro.
const servidorId = randomUUID();
const dispositivoId = randomUUID();
const intervencionId = randomUUID();
const receptor = { actorId: 'supervisor', dispositivoId: randomUUID() };
const firmaDePrueba = await generarFirmaRelevo();
const cifradoDePrueba = await generarCifradoRelevo();
const claveDeDestino = await publicarClave(cifradoDePrueba.publicKey);
const sellar = (contenido: CabeceraSobre) => sellarSobre(contenido, firmaDePrueba.privateKey);
const cifrar = async (contenido: CabeceraSobre) => cifrarSobre(await sellar(contenido), claveDeDestino);

function evento(tipo: string, versionBase: number, datos: Record<string, unknown>) {
  return {
    id: randomUUID(), dispositivoId, intervencionId, versionBase,
    capturadoEnDispositivo: '2026-12-10T23:15:00.000Z', tipo, datos,
  };
}

function comentario(texto: string) {
  // El comentario viaja en la forma de POST /v2/eventos: el trabajo va dentro de payload.
  const { intervencionId: trabajo, ...resto } = evento('comentario-agregado', 3, {});
  const metadatos: Partial<typeof resto> = { ...resto };
  delete metadatos.datos;
  return { ...metadatos, payload: { intervencionId: trabajo, texto } };
}

function cabecera(eventos: unknown[] = [
  evento('respuesta-checklist', 1, { orden: 1, valor: 20 }),
  evento('hallazgo-registrado', 2, {
    hallazgoId: randomUUID(), clase: 'observacion', severidad: 'menor', descripcion: 'Tornillo flojo de prueba',
  }),
  comentario('Sin novedad'),
].map((valor) => JSON.parse(JSON.stringify(valor)))): CabeceraSobre {
  return {
    v: 2, servidorId, revisionPermisos: 'rev-sintetica', dispositivoId, actorId: 'mantenedor', receptor,
    creado: '2026-12-10T23:20:00.000Z', eventos: eventos as CabeceraSobre['eventos'],
  };
}

const barajar = <T,>(lista: T[]) => lista
  .map((valor, i) => ({ valor, clave: (i * 7919) % 13 }))
  .sort((a, b) => a.clave - b.clave)
  .map(({ valor }) => valor);

describe('sobre del relevo', () => {
  test('sella cada evento y la cabecera con SHA-256 sobre JSON canónico', async () => {
    const sobre = await sellar(cabecera());
    expect(sobre.hashes.eventos).toHaveLength(3);
    for (const [i, valor] of sobre.eventos.entries()) {
      expect(sobre.hashes.eventos[i]).toBe(createHash('sha256').update(jsonCanonico(valor)).digest('hex'));
    }
    const { hashes, eventos, firma, ...resto } = sobre;
    expect(firma).toHaveLength(86);
    expect(eventos).toHaveLength(3);
    expect(hashes.sobre).toBe(createHash('sha256').update(jsonCanonico({ ...resto, eventos: hashes.eventos })).digest('hex'));
    expect(jsonCanonico({ b: 1, a: [{ d: 2, c: 'x' }] })).toBe('{"a":[{"c":"x","d":2}],"b":1}');
  });

  test('la firma del sobre corresponde al dispositivo y al destino, incluso con hashes recalculados', async () => {
    const propia = await generarFirmaRelevo();
    const ajena = await generarFirmaRelevo();
    const firmado = await sellarSobre(cabecera(), propia.privateKey);
    const publica = await publicarClave(propia.publicKey);
    expect(propia.privateKey.extractable).toBe(false);
    expect(await verificarFirma('emision', firmado.hashes.sobre, firmado.firma, publica)).toBe(true);
    expect(await verificarFirma('emision', firmado.hashes.sobre, firmado.firma, await publicarClave(ajena.publicKey))).toBe(false);
    expect(await verificarFirma('confirmacion', firmado.hashes.sobre, firmado.firma, publica)).toBe(false);
    const otroDestino = await sellarSobre({ ...cabecera(), receptor: { actorId: 'supervisor', dispositivoId: randomUUID() } }, propia.privateKey);
    expect(await verificarFirma('emision', otroDestino.hashes.sobre, firmado.firma, publica)).toBe(false);
    const sinFirma: Partial<SobreRelevo> = { ...firmado };
    delete sinFirma.firma;
    expect(await verificarSobre(sinFirma, { servidorId })).toMatchObject({ ok: false });
  });

  test('los QR y el portapapeles ocultan el texto y solo descifra la clave de destino', async () => {
    const destino = await generarCifradoRelevo();
    const otro = await generarCifradoRelevo();
    const firmado = await sellarSobre(cabecera([comentario('Texto sintético privado')]), (await generarFirmaRelevo()).privateKey);
    const cifrado = await cifrarSobre(firmado, await publicarClave(destino.publicKey));
    const copia = textoUnico(cifrado);
    const leido = leerTextoRelevo(copia);
    expect(JSON.stringify(leido)).not.toContain('Texto sintético privado');
    expect(JSON.stringify(leido)).not.toContain(firmado.actorId);
    await expect(descifrarSobre(leido, otro.privateKey)).rejects.toThrow();
    await expect(descifrarSobre(leido, destino.privateKey)).resolves.toEqual(firmado);
  });

  test('verifica un sobre íntegro y devuelve las propuestas por el mismo esquema del registro común', async () => {
    const resultado = await verificarSobre(await sellar(cabecera()), { servidorId });
    expect(resultado.ok).toBe(true);
    if (!resultado.ok) return;
    expect(resultado.propuestas.map(({ tipo }) => tipo)).toEqual(['respuesta-checklist', 'hallazgo-registrado', 'comentario-agregado']);
    // El comentario viaja en la forma de POST /v2/eventos y se lee en la forma interna.
    expect(resultado.propuestas[2]).toMatchObject({ intervencionId, datos: { texto: 'Sin novedad' } });
  });

  test('rechaza un hash roto: evento alterado, hash cambiado o cabecera alterada', async () => {
    const sobre = await sellar(cabecera());
    const alterado = structuredClone(sobre) as SobreRelevo & { eventos: Array<{ datos: { valor: number } }> };
    alterado.eventos[0]!.datos.valor = 99;
    expect(await verificarSobre(alterado, { servidorId })).toMatchObject({ ok: false, codigo: 'HASH_ROTO' });

    const hashCambiado = structuredClone(sobre);
    hashCambiado.hashes.eventos[1] = 'f'.repeat(64);
    expect(await verificarSobre(hashCambiado, { servidorId })).toMatchObject({ ok: false, codigo: 'HASH_ROTO' });

    const cabeceraAlterada = { ...structuredClone(sobre), actorId: 'supervisor' };
    expect(await verificarSobre(cabeceraAlterada, { servidorId })).toMatchObject({ ok: false, codigo: 'HASH_ROTO' });

    const desordenado = { ...structuredClone(sobre), eventos: [...sobre.eventos].reverse() };
    expect(await verificarSobre(desordenado, { servidorId })).toMatchObject({ ok: false, codigo: 'HASH_ROTO' });
  });

  test('rechaza un sobre fuera de alcance: otro servidor o eventos de otro dispositivo', async () => {
    expect(await verificarSobre(await sellar(cabecera()), { servidorId: randomUUID() }))
      .toMatchObject({ ok: false, codigo: 'FUERA_DE_ALCANCE' });
    const ajeno = { ...evento('respuesta-checklist', 1, { orden: 2, valor: true }), dispositivoId: randomUUID() };
    expect(await verificarSobre(await sellar(cabecera([ajeno])), { servidorId }))
      .toMatchObject({ ok: false, codigo: 'FUERA_DE_ALCANCE' });
  });

  test('solo viajan capturas de campo: aprobaciones y planificación esperan al Wi-Fi', async () => {
    expect([...TIPOS_RELEVO].sort()).toEqual(['comentario-agregado', 'hallazgo-registrado', 'intervencion-iniciada', 'respuesta-checklist']);
    const aprobacion = evento('aprobacion-registrada', 4, {});
    expect(await verificarSobre(await sellar(cabecera([aprobacion])), { servidorId }))
      .toMatchObject({ ok: false, codigo: 'TIPO_NO_ADMITIDO' });
  });

  test('no admite fotos, ids repetidos, eventos inválidos ni más eventos que el límite', async () => {
    const conFoto = evento('respuesta-checklist', 1, { orden: 1, valor: true, evidencias: ['a'.repeat(64)] });
    expect(await verificarSobre(await sellar(cabecera([conFoto])), { servidorId }))
      .toMatchObject({ ok: false, codigo: 'FOTO_NO_ADMITIDA' });
    const uno = evento('respuesta-checklist', 1, { orden: 1, valor: true });
    expect(await verificarSobre(await sellar(cabecera([uno, uno])), { servidorId }))
      .toMatchObject({ ok: false, codigo: 'DATOS_INVALIDOS' });
    expect(await verificarSobre(await sellar(cabecera([{ ...uno, tipo: 'inventado' }])), { servidorId }))
      .toMatchObject({ ok: false, codigo: 'DATOS_INVALIDOS' });
    const muchos = Array.from({ length: LIMITES_RELEVO.eventos + 1 }, (_, i) => evento('respuesta-checklist', i, { orden: 1, valor: i }));
    expect(await verificarSobre(await sellar(cabecera(muchos)), { servidorId }))
      .toMatchObject({ ok: false, codigo: 'FORMATO' });
    expect(await verificarSobre({ v: 2 }, { servidorId })).toMatchObject({ ok: false, codigo: 'FORMATO' });
  });
});

describe('cuadros del QR animado', () => {
  test('trocea en cuadros numerados con CRC y los reúne en cualquier orden, con perdidos que vuelven y repetidos', async () => {
    const sobre = await cifrar(cabecera());
    const cuadros = trocear(sobre);
    expect(cuadros.length).toBeGreaterThan(3);
    for (const [i, cuadro] of cuadros.entries()) {
      expect(cuadro).toMatch(new RegExp(`^PILAS2:[0-9a-f]{12}:${i + 1}/${cuadros.length}:[0-9a-f]{8}:[A-Za-z0-9_-]+$`));
      expect(cuadro.length).toBeLessThanOrEqual(LIMITES_RELEVO.caracteresCuadro + 40);
    }

    const reunion = crearReunion();
    // Primera vuelta: la cámara pierde los cuadros 2 y 4 y lee otros dos veces.
    const primeraVuelta = barajar(cuadros.filter((_, i) => i !== 1 && i !== 3));
    for (const cuadro of primeraVuelta) expect(reunion.agregar(cuadro).tipo).toBe('nuevo');
    expect(reunion.agregar(primeraVuelta[0]!).tipo).toBe('repetido');
    expect(reunion.progreso()).toMatchObject({ recibidos: cuadros.length - 2, total: cuadros.length, faltan: [2, 4] });
    expect(reunion.sobre()).toBeUndefined();
    // Segunda vuelta del bucle: llegan los que faltaban, entre repetidos.
    for (const cuadro of [cuadros[0]!, cuadros[3]!, cuadros[0]!, cuadros[1]!]) reunion.agregar(cuadro);
    expect(reunion.progreso()).toMatchObject({ recibidos: cuadros.length, faltan: [] });
    expect(reunion.sobre()).toEqual(sobre);
    expect((await verificarSobre(await descifrarSobre(reunion.sobre(), cifradoDePrueba.privateKey), { servidorId })).ok).toBe(true);
  });

  test('descarta cuadros con CRC roto, ajenos o mal numerados sin perder lo reunido', async () => {
    const cuadros = trocear(await cifrar(cabecera()));
    const reunion = crearReunion();
    reunion.agregar(cuadros[0]!);
    const roto = cuadros[1]!.replace(/.$/, (letra) => (letra === 'A' ? 'B' : 'A'));
    expect(reunion.agregar(roto).tipo).toBe('danado');
    expect(reunion.agregar('https://ejemplo.invalid/qr').tipo).toBe('ajeno');
    const [prefijo, grupo, , crc, datos] = cuadros[1]!.split(':');
    expect(reunion.agregar([prefijo, grupo, `9/${cuadros.length}`, crc, datos].join(':')).tipo).toBe('danado');
    expect(reunion.agregar(`PILAS2:${grupo}:0/0:00000000:`).tipo).toBe('danado');
    expect(reunion.progreso()).toMatchObject({ recibidos: 1 });
  });

  test('un sobre nuevo del emisor reinicia la lectura', async () => {
    const primero = trocear(await cifrar(cabecera()));
    const segundo = trocear(await cifrar({ ...cabecera(), creado: '2026-12-10T23:25:00.000Z' }));
    const reunion = crearReunion();
    reunion.agregar(primero[0]!);
    expect(reunion.agregar(segundo[1]!).tipo).toBe('nuevo-sobre');
    expect(reunion.progreso()).toMatchObject({ recibidos: 1, total: segundo.length });
  });

  test('copiar como texto: un solo bloque que se pega y se lee por el mismo camino', async () => {
    const sobre = await cifrar(cabecera());
    const texto = textoUnico(sobre);
    expect(texto.split('\n')).toHaveLength(1);
    expect(leerTextoRelevo(`  ${texto}\n`)).toEqual(sobre);
    // También admite los cuadros pegados uno por línea, en cualquier orden.
    expect(leerTextoRelevo(barajar(trocear(sobre)).join('\n'))).toEqual(sobre);
    expect(leerTextoRelevo(trocear(sobre).slice(1).join('\n'))).toBeUndefined();
  });

  test('limita el número de cuadros y su tamaño aunque el CRC cuadre', () => {
    const cuadro = (n: number, datos: string) => {
      const cuerpo = `${'a'.repeat(12)}:1/${n}:${datos}`;
      const [grupo, numero, carga] = cuerpo.split(':');
      return `PILAS2:${grupo}:${numero}:${crc32Hex(cuerpo)}:${carga}`;
    };
    const reunion = crearReunion();
    expect(reunion.agregar(cuadro(2, 'QUJD')).tipo).toBe('nuevo');
    expect(crearReunion().agregar(cuadro(LIMITES_RELEVO.cuadros + 1, 'QUJD')).tipo).toBe('danado');
    expect(crearReunion().agregar(cuadro(2, 'A'.repeat(LIMITES_RELEVO.caracteresTexto + 1))).tipo).toBe('danado');
  });
});
