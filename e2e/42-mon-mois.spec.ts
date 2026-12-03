import { test, expect } from '@playwright/test';
import { skipUnlessPraticien, loginPraticien } from './helpers.js';

// « Mon mois » (/factures/mois, facturation lot 3, 2026-12-03). Lecture seule : l'écran se charge depuis la
// barre latérale, les totaux et les filtres s'affichent, la navigation entre les mois fonctionne, aucune
// erreur de page, et l'écran tient sur un téléphone. Aucune facturation ni aucun règlement n'est écrit sur le
// staging. Nécessite la migration 20261203120000 (releve_facturation_mois) sur le staging.
test.describe('Mon mois', () => {
  test.beforeEach(() => skipUnlessPraticien());

  test('l\'écran de fin de mois se charge, sur ordinateur puis sur téléphone', async ({ page }, testInfo) => {
    const erreurs: string[] = [];
    page.on('pageerror', err => erreurs.push(err.message));

    await loginPraticien(page);
    await page.getByRole('link', { name: 'Factures', exact: true }).first().click();
    await expect(page).toHaveURL(/\/factures\/mois$/);
    await expect(page.getByRole('heading', { name: 'Mon mois' })).toBeVisible({ timeout: 20000 });
    await expect(page.getByTestId('totaux-mois')).toContainText('Réalisé');
    await expect(page.getByRole('button', { name: /^Tous · \d+$/ })).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);

    const mois = await page.getByTestId('mois-affiche').textContent();
    await page.getByRole('button', { name: 'Mois précédent' }).click();
    await expect(page.getByTestId('mois-affiche')).not.toHaveText(mois ?? '');
    await expect(page.getByTestId('totaux-mois')).toBeVisible();

    await page.getByRole('button', { name: /^En attente · \d+$/ }).click();
    await expect(page.getByRole('button', { name: /^En attente · \d+$/ })).toHaveAttribute('aria-pressed', 'true');

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole('heading', { name: 'Mon mois' })).toBeVisible();
    const largeur = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(largeur).toBeLessThanOrEqual(390);

    await page.screenshot({ path: testInfo.outputPath('mon-mois.png'), fullPage: true });
    expect(erreurs).toEqual([]);
  });
});
