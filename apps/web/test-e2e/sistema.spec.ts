import { expect, test } from '@playwright/test';

test('TMP-102: la galería presenta la marca vigente', async ({ page }) => {
  await page.goto('/sistema');
  await expect(page.getByRole('heading', { name: 'Marca y mascota' })).toBeVisible();
  await expect(page.getByText(/Marcador neutro hasta MARCA-V3/)).toHaveCount(0);
});

// Galería v4 (TMP-72): todas las primitivas en claro y en Túnel, sin desbordes, con foco visible y con la
// cabecera compacta. Es la ruta que el propietario revisa por el túnel de Cloudflare.
for (const ancho of [320, 390, 768, 1280]) {
  for (const tunel of [false, true]) {
    test(`/sistema a ${ancho} px en ${tunel ? 'Túnel' : 'claro'}: sin desbordes, cabecera compacta y estados con forma`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: 900 });
      await page.goto('/sistema');
      await expect(page.getByRole('heading', { name: 'Primitivas y estados', level: 1 })).toBeVisible();
      if (tunel) {
        await page.getByRole('banner').getByRole('button', { name: 'Modo Túnel' }).click();
        await expect(page.locator('html')).toHaveAttribute('data-modo', 'tunel');
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(ancho);
      const cabecera = await page.evaluate(() => Math.round(document.querySelector('header.barra')!.getBoundingClientRect().height));
      // A 320 px el nombre del rol puede bajar de fila. A 390 px cabe junto a los demás mandos.
      if (ancho === 320) expect(cabecera).toBeLessThanOrEqual(104);
      else if (ancho === 390 || ancho >= 1280) expect(cabecera).toBeLessThanOrEqual(56);
      else expect(cabecera).toBeLessThanOrEqual(56 + 48);
      await expect(page.getByRole('banner').getByRole('button', { name: 'Supervisor', exact: true })).toBeVisible();

      // Cada chip de estado lleva icono de forma además del color y la palabra.
      const chips = page.locator('.ui-pastilla:not([data-tono="neutro"])');
      expect(await chips.count()).toBeGreaterThan(5);
      expect(await chips.evaluateAll((lista) => lista.filter((chip) => !chip.querySelector('svg')).map((chip) => chip.textContent))).toEqual([]);

      // Ningún texto de interfaz baja de 14 px (16 en Túnel) dentro de la galería.
      const minimo = tunel ? 16 : 14;
      const pequenos = await page.locator('main').evaluate((principal, min) => [...principal.querySelectorAll<HTMLElement>('*')]
        .filter((nodo) => nodo.childElementCount === 0 && nodo.textContent?.trim() && nodo.checkVisibility() && !nodo.closest('.visualmente-oculto'))
        .filter((nodo) => parseFloat(getComputedStyle(nodo).fontSize) < min)
        .map((nodo) => `${nodo.textContent!.trim().slice(0, 24)} (${getComputedStyle(nodo).fontSize})`), minimo);
      expect(pequenos).toEqual([]);

      // El popover se abre con teclado y devuelve el foco al cerrar.
      const abrir = page.getByRole('button', { name: 'Abrir popover' });
      await abrir.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('dialog', { name: 'Detalle del turno' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(abrir).toBeFocused();
      const anillo = await abrir.evaluate((boton) => {
        const estilo = getComputedStyle(boton);
        return { estilo: estilo.outlineStyle, ancho: parseFloat(estilo.outlineWidth) };
      });
      expect(anillo.estilo).not.toBe('none');
      expect(anillo.ancho).toBeGreaterThanOrEqual(2);

      // El botón bloqueado sigue en la secuencia de Tab y ni Enter, ni Espacio, ni el clic lo activan: su onClick
      // mostraría «Vía liberada». El de carga anuncia que está ocupado sin cambiar de ancho.
      const bloqueado = page.getByRole('button', { name: 'Liberar vía' }).last();
      await expect(bloqueado).toHaveAttribute('aria-disabled', 'true');
      const carga = page.getByRole('button', { name: 'Probar carga' });
      await carga.focus();
      await page.keyboard.press('Tab');
      await expect(bloqueado).toBeFocused();
      const url = page.url();
      await page.keyboard.press('Enter');
      await page.keyboard.press('Space');
      await bloqueado.click({ force: true }); // Playwright no pulsa lo que tiene aria-disabled sin forzar
      await expect(bloqueado).toBeFocused();
      await expect(page.getByText('Vía liberada')).toHaveCount(0);
      expect(page.url()).toBe(url);
      const antes = (await carga.boundingBox())!.width;
      await carga.click();
      await expect(carga).toHaveAttribute('aria-busy', 'true');
      expect(Math.abs((await carga.boundingBox())!.width - antes)).toBeLessThanOrEqual(1);

      // Texto al 200 % (raíz de 32 px), en el móvil: ninguna caja ni texto de la galería sale de la pantalla
      // ni queda recortado. Mide cada elemento visible, no solo la anchura del documento (P1-3).
      if (ancho <= 390) {
        await page.evaluate(() => { document.documentElement.style.fontSize = '32px'; });
        await expect.poll(() => page.locator('main').evaluate((principal) => {
          const limite = window.innerWidth;
          const fallos: string[] = [];
          for (const nodo of [principal, ...principal.querySelectorAll<HTMLElement>('*')]) {
            if (!(nodo instanceof HTMLElement) || !nodo.checkVisibility()) continue;
            if (nodo.closest('[aria-hidden="true"], .visualmente-oculto')) continue;
            const estilo = getComputedStyle(nodo);
            if (estilo.clipPath.startsWith('inset(50%')) continue; // resumen accesible del progreso, oculto a la vista
            const caja = nodo.getBoundingClientRect();
            if (caja.width === 0) continue;
            const nombre = `${nodo.tagName.toLowerCase()}.${nodo.className} «${(nodo.textContent ?? '').trim().slice(0, 24)}»`;
            if (caja.left < -0.5 || caja.right > limite + 0.5) fallos.push(`fuera ${nombre} [${Math.round(caja.left)}, ${Math.round(caja.right)}]`);
            // Contenido más ancho que su caja (texto cortado por overflow o derramado); la insignia del icono sobresale a propósito.
            if (estilo.display !== 'inline' && nodo.clientWidth > 0 && nodo.textContent?.trim()
              && !nodo.querySelector(':scope > .ui-insignia') && nodo.scrollWidth > nodo.clientWidth + 1) {
              fallos.push(`recortado ${nombre} ${nodo.scrollWidth} > ${nodo.clientWidth}`);
            }
          }
          return fallos;
        })).toEqual([]);
      }
    });
  }
}

// Dictamen REV2-V4 P2-2: el popover abierto cabe en el viewport aun en Túnel a 320 px con el texto al 200 %. Lo que
// no cabe se desplaza dentro de él, y su última línea se alcanza sin mover la página.
for (const alto of [844, 480]) {
  test(`el popover abierto cabe a 320 × ${alto} px en Túnel con texto al 200 % (REV2 P2-2)`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: alto });
    await page.goto('/sistema');
    await expect(page.getByRole('heading', { name: 'Primitivas y estados', level: 1 })).toBeVisible();
    await page.getByRole('banner').getByRole('button', { name: 'Modo Túnel' }).click();
    await page.evaluate(() => { document.documentElement.style.fontSize = '32px'; });
    const abrir = page.getByRole('button', { name: 'Abrir popover' });
    await abrir.scrollIntoViewIfNeeded();
    await abrir.focus();
    await page.keyboard.press('Enter');
    const dialogo = page.getByRole('dialog', { name: 'Detalle del turno' });
    await expect(dialogo).toBeVisible();
    await page.waitForTimeout(400); // fin de la entrada (160 ms) y del reposicionamiento
    const medida = await dialogo.evaluate((caja) => {
      const r = caja.getBoundingClientRect();
      caja.scrollTop = caja.scrollHeight;
      const ultima = [...caja.querySelectorAll('*')].filter((n) => n.childElementCount === 0 && n.textContent?.trim()).at(-1)!;
      const u = ultima.getBoundingClientRect();
      return { arriba: r.top, abajo: r.bottom, ultimaAbajo: u.bottom, cajaAbajo: caja.getBoundingClientRect().bottom, alto: innerHeight };
    });
    expect(medida.arriba, 'el popover empieza dentro del viewport').toBeGreaterThanOrEqual(0);
    expect(medida.abajo, 'el popover termina dentro del viewport').toBeLessThanOrEqual(medida.alto);
    expect(medida.ultimaAbajo, 'la última línea se alcanza dentro del popover').toBeLessThanOrEqual(medida.cajaAbajo + 0.5);
    await page.keyboard.press('Escape');
    await expect(abrir).toBeFocused();
  });
}
