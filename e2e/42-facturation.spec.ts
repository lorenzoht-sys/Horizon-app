import { test, expect } from '@playwright/test';
import { skipUnlessPraticien, loginPraticien } from './helpers.js';

// Écran unique « Facturation » (/factures/mois, 2026-12-03). Lecture seule : l'écran s'ouvre depuis la barre
// latérale sur « Mon mois », les trois onglets se chargent sans erreur (totaux, échéances, plafond hors SAP,
// année), la navigation entre les mois fonctionne et l'écran tient sur un téléphone. Rien n'est facturé,
// validé ni réglé sur le staging. Nécessite les migrations 20261203120000 et 20261203130000 sur le staging.
test.describe('Facturation, écran unique', () => {
  test.beforeEach(() => skipUnlessPraticien());

  test('les trois onglets se chargent, sur ordinateur puis sur téléphone', async ({ page }, testInfo) => {
    const erreurs: string[] = [];
    page.on('pageerror', err => erreurs.push(err.message));

    await loginPraticien(page);
    await page.getByRole('link', { name: 'Factures', exact: true }).first().click();
    await expect(page).toHaveURL(/\/factures\/mois$/);
    await expect(page.getByRole('heading', { name: 'Facturation', level: 1 })).toBeVisible({ timeout: 20000 });
    await expect(page.getByRole('tab', { name: 'Mon mois' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('totaux-mois')).toContainText('Réalisé');
    await expect(page.getByRole('alert')).toHaveCount(0);

    const mois = await page.getByTestId('mois-affiche').textContent();
    await page.getByRole('button', { name: 'Mois précédent' }).click();
    await expect(page.getByTestId('mois-affiche')).not.toHaveText(mois ?? '');

    await page.getByRole('tab', { name: 'Mes obligations' }).click();
    await expect(page).toHaveURL(/onglet=obligations/);
    await expect(page.getByRole('heading', { name: 'Prochaines échéances' })).toBeVisible();
    await expect(page.getByTestId('plafond-hors-sap')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Chiffres à déclarer' })).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);

    await page.getByRole('tab', { name: 'Mon année' }).click();
    await expect(page.getByRole('heading', { name: 'Chiffre d\'affaires facturé par mois' })).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);

    await page.setViewportSize({ width: 390, height: 844 });
    for (const onglet of ['Mon mois', 'Mes obligations', 'Mon année']) {
      await page.getByRole('tab', { name: onglet }).click();
      const largeur = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(largeur, onglet).toBeLessThanOrEqual(390);
    }

    await page.screenshot({ path: testInfo.outputPath('facturation.png'), fullPage: true });
    expect(erreurs).toEqual([]);
  });
});
