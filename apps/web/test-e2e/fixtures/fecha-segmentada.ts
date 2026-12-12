import { expect, type Locator } from '@playwright/test';

export async function escribirFecha(grupo: Locator, iso: string) {
  const digitos = iso.split('-').reverse().join('');
  const dia = grupo.getByRole('spinbutton', { name: 'día', exact: true });
  await dia.focus();
  await dia.press('ControlOrMeta+a');
  await dia.page().keyboard.type(digitos);
}

export async function comprobarFecha(grupo: Locator, iso: string) {
  const [anio, mes, dia] = iso.split('-');
  await expect(grupo.getByRole('spinbutton', { name: 'día', exact: true })).toHaveValue(dia);
  await expect(grupo.getByRole('spinbutton', { name: 'mes', exact: true })).toHaveValue(mes);
  await expect(grupo.getByRole('spinbutton', { name: 'año', exact: true })).toHaveValue(anio);
}
