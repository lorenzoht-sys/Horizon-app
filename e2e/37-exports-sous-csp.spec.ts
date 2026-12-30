import { test, expect, type Page } from '@playwright/test';
import { skipUnlessPraticien, loginPraticien } from './helpers.js';

// Exports et imports qui reposent sur une bibliothèque tierce chargée dans le
// navigateur. Ajouté le 2026-11-11 avec le passage de la CSP du mode
// « Report-Only » au mode appliqué (PR #184) : le premier essai avait bloqué
// le WebAssembly puis les workers du générateur de la fiche bilan, seul export
// alors couvert (04-export-pdf-bilan). Chaque test vérifie le résultat ET
// l'absence de violation de la CSP dans la console.
//
// | Parcours                         | Bibliothèque          |
// | -------------------------------- | --------------------- |
// | Export / import Excel            | xlsx                  |
//
// Le rapport d'évolution est vérifié dans
// mobile/25-comparaison-evolution-mobile, seul test à garantir les 2 bilans
// qu'il exige.
//
// Aucune écriture en base : l'import lit un fichier sans ligne de données,
// l'export ne fait que lire.

/** Relève les violations de la CSP. La barre d'outils Vercel (vercel.live),
 *  injectée sur les Preview et absente en production, est ignorée. */
function surveillerCsp(page: Page): string[] {
  const violations: string[] = [];
  page.on('console', msg => {
    const texte = msg.text();
    if (/Content Security Policy/i.test(texte) && !/vercel\.live/.test(texte)) violations.push(texte);
  });
  return violations;
}

test.describe('Exports et imports sous CSP appliquée', () => {
  test.beforeEach(() => skipUnlessPraticien());

  test('export Excel puis lecture d\'un fichier importé', async ({ page }) => {
    const violations = surveillerCsp(page);
    await loginPraticien(page);
    await page.goto('/');
    await page.getByRole('button', { name: 'Import Excel' }).click();

    const telechargement = page.waitForEvent('download', { timeout: 30000 });
    await page.getByRole('button', { name: /Exporter tous mes bénéficiaires en Excel/ }).click();
    expect((await telechargement).suggestedFilename()).toMatch(/\.xlsx$/);

    // Fichier réduit à sa ligne d'en-tête : la bibliothèque le lit en entier,
    // mais aucune ligne n'est à insérer.
    await page.locator('input[type="file"][accept=".xlsx,.xls,.csv"]').setInputFiles({
      name: 'import-vide.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('Nom;Prénom;Date de naissance\n', 'utf-8'),
    });
    await expect(page.getByText('Import terminé')).toBeVisible({ timeout: 15000 });
    expect(violations).toEqual([]);
  });
});
