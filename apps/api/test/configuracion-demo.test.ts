import { expect, test } from 'vitest';
import { leerConfiguracionDemo } from '../src/configuracion-demo.js';

test('la empresa configurada conserva el nombre visible y usa la misma clave que el importador', () => {
  expect(leerConfiguracionDemo({}).empresaMantenedor)
    .toEqual({ nombre: 'Empresa Ficticia', clave: 'empresa ficticia', configurada: false });
  expect(leerConfiguracionDemo({ PILAS_EMPRESA_MANTENEDOR: '  Empresa NubE\u0301  ' }).empresaMantenedor)
    .toEqual({ nombre: 'Empresa NubÉ', clave: 'empresa nubé', configurada: true });
  expect(leerConfiguracionDemo({ PILAS_EMPRESA_MANTENEDOR: ' ' }).empresaMantenedor.clave).toBe('empresa ficticia');
  expect(() => leerConfiguracionDemo({ PILAS_EMPRESA_MANTENEDOR: 'Empresa\nNube' })).toThrow('PILAS_EMPRESA_MANTENEDOR');
});

test('la noche de demo es una fecha civil válida y es opcional', () => {
  expect(leerConfiguracionDemo({}).nocheDemo).toBeUndefined();
  expect(leerConfiguracionDemo({ PILAS_NOCHE_DEMO: '2028-02-29' }).nocheDemo).toBe('2028-02-29');
  for (const fecha of ['2026-02-29', '2026-2-20', '2026-02-20T05:00:00Z', '9999-12-31']) {
    expect(() => leerConfiguracionDemo({ PILAS_NOCHE_DEMO: fecha })).toThrow('PILAS_NOCHE_DEMO');
  }
});
