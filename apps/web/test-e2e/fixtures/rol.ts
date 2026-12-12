import { expect, type Page } from '@playwright/test';

const rotulos = {
  Supervisor: 'Supervisor|Sup\\.',
  Mantenedor: 'Mantenedor|Mant\\.',
  Operador: 'Operador|Oper\\.',
} as const;

export async function elegirRol(page: Page, nombre: keyof typeof rotulos) {
  const chip = page.getByRole('banner').getByRole('button', { name: new RegExp(`^(${Object.values(rotulos).join('|')})( Demo\\b.*)?$`) });
  await chip.click();
  const menu = page.getByRole('menu', { name: 'Rol simulado' });
  await menu.getByRole('menuitemradio', { name: nombre, exact: true }).click();
  await expect(menu).toBeHidden();
  await expect(chip).toHaveAccessibleName(new RegExp(`^(${rotulos[nombre]})( Demo\\b.*)?$`));
}
