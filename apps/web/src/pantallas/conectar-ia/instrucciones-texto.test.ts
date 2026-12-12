import { describe, expect, test } from 'vitest';
import { textoInstrucciones } from './instrucciones-texto.js';

describe('instrucciones para el agente', () => {
  const base = { mcp: 'https://pilas.ejemplo/api/mcp', clave: 'clave-de-prueba' };

  test('llevan MCP con JSON-RPC, la cabecera con la clave y OpenAPI sin cabecera', () => {
    const texto = textoInstrucciones({ ...base, permiteSugerir: false, rol: 'supervisor' });
    expect(texto).toContain('MCP (Streamable HTTP): https://pilas.ejemplo/api/mcp. Si llamas desde un cliente HTTP, usa POST con JSON-RPC');
    expect(texto).toContain('sin cabecera Authorization en https://pilas.ejemplo/api/v2/ia/openapi.json');
    expect(texto).toContain('Authorization: Bearer clave-de-prueba');
    expect(texto).not.toContain('REST:');
    expect(texto).toContain('solo lectura');
    expect(texto).not.toContain('proponer_prioridad');
  });

  test('el supervisor con permiso de sugerir ve choques, cumplimiento y propuestas', () => {
    const texto = textoInstrucciones({ ...base, permiteSugerir: true, rol: 'supervisor' });
    expect(texto).toContain('listar_choques');
    expect(texto).toContain('cumplimiento');
    expect(texto).toContain('proponer_prioridad y proponer_nota');
    expect(texto).toContain('propone la prioridad');
  });

  test('al mantenedor nunca se le pide consultar ni priorizar choques', () => {
    for (const permiteSugerir of [false, true]) {
      const texto = textoInstrucciones({ ...base, permiteSugerir, rol: 'mantenedor' });
      expect(texto).not.toContain('listar_choques');
      expect(texto).not.toContain('proponer_prioridad');
      expect(texto).not.toContain('cumplimiento');
      expect(texto).not.toMatch(/choques hay/);
      expect(texto).toContain('lista mis trabajos de esta noche');
    }
  });
});
