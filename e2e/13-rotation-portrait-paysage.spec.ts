import { test, expect } from '@playwright/test';
import { skipUnlessPraticien, loginPraticien } from './helpers.js';
import { clientAdminTest } from './nettoyageTest.js';

// Sous 768 px l'espace pro affiche l'interface mobile, au-dessus l'interface
// desktop (App.tsx). Le praticien tourne VOLONTAIREMENT son téléphone pour
// atteindre les écrans desktop : la bascule est voulue, la perte de la saisie
// en cours ne l'est pas.
const PORTRAIT = { width: 390, height: 844 };
const PAYSAGE = { width: 844, height: 390 };
// La clé porte l'identifiant du praticien (01/01/2027) : participant_brouillon_<praticien>_nouveau.
const FIN_CLE_BROUILLON_CREATION = '_nouveau';

test.describe('Rotation portrait ↔ paysage', () => {
  test.beforeEach(() => skipUnlessPraticien());

  test.afterEach(async ({ page }) => {
    // Ne pas laisser de brouillon pour les tests suivants (02-creation-patient).
    await page.evaluate(fin => Object.keys(localStorage).filter(c => c.startsWith('participant_brouillon_') && c.endsWith(fin)).forEach(c => localStorage.removeItem(c)), FIN_CLE_BROUILLON_CREATION).catch(() => {});
  });

  test('la saisie d’un nouveau bénéficiaire survit à la rotation, dans les deux sens', async ({ page }) => {
    await loginPraticien(page);
    await page.setViewportSize(PORTRAIT);
    await page.goto('/participants/nouveau');

    const nom = `Rotation${Date.now()}`;
    // Même formulaire dans les deux sens depuis le 22/12/2026.
    await page.getByPlaceholder('Dupont', { exact: true }).fill(nom);

    // Paysage : même URL, formulaire complet, saisie reprise.
    await page.setViewportSize(PAYSAGE);
    await expect(page.getByRole('button', { name: 'Suivant →' })).toBeVisible();
    await expect(page.getByPlaceholder('Dupont', { exact: true })).toHaveValue(nom);

    // Retour en portrait : saisie toujours là.
    await page.setViewportSize(PORTRAIT);
    await expect(page.getByRole('button', { name: 'Suivant →' })).toBeVisible();
    await expect(page.getByPlaceholder('Dupont', { exact: true })).toHaveValue(nom);
  });

  test('le consentement reste obligatoire pour un brouillon commencé en portrait', async ({ page }) => {
    await loginPraticien(page);
    await page.setViewportSize(PORTRAIT);
    await page.goto('/participants/nouveau');
    await page.getByPlaceholder('Jean', { exact: true }).fill('Test');
    await page.getByPlaceholder('Dupont', { exact: true }).fill(`Rgpd${Date.now()}`);

    await page.setViewportSize(PAYSAGE);
    // Obligatoire depuis la fermeture du trou « date de naissance jamais
    // vérifiée dans l'assistant par étapes » (bug 03, docs/archive/PLAN-BETA.md) :
    // sans elle, submit() bloque ici avec un message différent et le test
    // ne peut jamais atteindre la vérification du consentement RGPD visée.
    await page.getByPlaceholder('JJ/MM/AAAA').fill('12/05/1957');
    for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Suivant →' }).click();
    await page.getByRole('button', { name: '1 séance/semaine', exact: true }).click();
    await page.getByRole('button', { name: 'Suivant →' }).click();
    await page.getByRole('button', { name: 'Créer la fiche' }).click();

    await expect(page.getByText(/consentement RGPD du bénéficiaire est obligatoire/)).toBeVisible();
    await expect(page).toHaveURL(/\/participants\/nouveau$/);
  });

  test('création rapide sur téléphone : l’essentiel suffit, le consentement reste exigé', async ({ page }) => {
    const nom = `Rapide${Date.now()}`;
    await loginPraticien(page);
    await page.setViewportSize(PORTRAIT);
    await page.goto('/participants/nouveau');
    await page.getByPlaceholder('Jean', { exact: true }).fill('E2E');
    await page.getByPlaceholder('Dupont', { exact: true }).fill(nom);
    await page.getByPlaceholder('JJ/MM/AAAA').fill('12/05/1957');

    // Sans consentement : rien n'est créé, on arrive à l'étape où le recueillir.
    await page.getByRole('button', { name: 'Créer maintenant, compléter plus tard' }).click();
    await expect(page.getByText(/consentement RGPD du bénéficiaire est obligatoire/)).toBeVisible();
    await expect(page).toHaveURL(/\/participants\/nouveau$/);

    await page.getByLabel('Le bénéficiaire a été informé et a consenti').check();
    await page.getByRole('button', { name: 'Créer la fiche' }).click();
    await page.waitForURL(/\/participant\/[0-9a-fA-F-]+$/, { timeout: 15000 });
    const id = page.url().split('/').pop()!;
    try {
      await expect(page.getByText(nom).first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    } finally {
      const admin = clientAdminTest();
      if (admin) await admin.from('participants').delete().eq('id', id).eq('nom', nom);
    }
  });
});
