import { test, expect, type Page } from '@playwright/test';
import { skipUnlessPraticien, loginPraticien, env } from '../helpers.js';

// Chantier fusion /archives (mobile) : /archives est désormais une route
// fusionnée (estRouteInterfaceUnique, src/lib/routesMobile.ts), servie par
// ArchivesPage directement comme /participant/:id. Ce test archive un
// bénéficiaire depuis sa fiche mobile, vérifie qu'il apparaît dans
// /archives, le désarchive depuis la page elle-même (ArchivesPage.tsx,
// bouton « Désarchiver / Réactiver »), et vérifie son retour dans la liste
// active — le point d'accès depuis l'onglet « Plus » (EcranPlus,
// AppMobile.tsx) sert à y naviguer.
//
// Utilise Julien (E2E_PATIENT_CODE_2), pas Camille : Julien n'a ni bilan ni
// programme (voir e2e/README.md), donc rien à nettoyer hors l'état
// d'archivage lui-même — désarchivé dans un `finally`, pour que 05/08/10
// (specs desktop qui dépendent de lui) restent utilisables même si une
// assertion échoue ici en cours de route.
//
// Limite connue : ce nettoyage reste piloté par l'UI (comme le reste de la
// suite, voir e2e/helpers.ts). Un crash du navigateur en plein milieu du
// test laisserait Julien archivé — à vérifier manuellement (page /archives)
// si ce test s'interrompt anormalement plutôt que d'échouer proprement.

function barreNav(page: Page) {
  return page.getByRole('navigation', { name: 'Navigation principale' });
}

test.describe('Archivage d\'un bénéficiaire (mobile, /archives fusionnée)', () => {
  test.beforeEach(() => skipUnlessPraticien());

  test('archiver depuis la fiche, retrouver dans /archives, désarchiver, retrouver dans la liste active', async ({ page }) => {
    const nomComplet = `${env.patientPrenom2} ${env.patientNom2}`;
    await loginPraticien(page);

    // Vrai dès que l'UI a confirmé le désarchivage : le `finally` n'a alors
    // rien à rattraper (et n'attend pas 10 s pour rien).
    let desarchive = false;
    try {
      // ── Archiver depuis la fiche mobile ──────────────────────────────
      await barreNav(page).getByRole('button', { name: 'Bénéfic.' }).click();
      await page.getByText(nomComplet).first().click();
      await page.waitForURL(/\/participant\/[0-9a-fA-F-]+$/);

      await page.getByRole('button', { name: 'Autres actions' }).click();
      await page.getByRole('button', { name: 'Archiver' }).click();
      // Confirmation (30/11/2026) : l'archivage retire par défaut les rendez-vous à venir. Ce
      // bénéficiaire est partagé par d'autres tests (05/08/10) : on garde ses rendez-vous.
      const confirmation = page.getByRole('dialog', { name: 'Confirmer l\'archivage' });
      const retirer = confirmation.getByRole('checkbox');
      // La case n'apparaît qu'une fois les rendez-vous comptés, et seulement s'il y en a.
      if (await retirer.waitFor({ state: 'visible', timeout: 5000 }).then(() => true, () => false)) await retirer.uncheck();
      await confirmation.getByRole('button', { name: 'Archiver' }).click();
      await expect(page.getByText(/archivé\(e\), son dossier est conservé/)).toBeVisible({ timeout: 10000 });

      // ── Point d'accès mobile vers /archives (EcranPlus) ──────────────
      await barreNav(page).getByRole('button', { name: 'Plus' }).click();
      await page.getByRole('button', { name: /Bénéficiaires archivés/ }).click();
      await expect(page).toHaveURL(/\/archives$/);

      // Route fusionnée : ArchivesPage directement, même que sur desktop.
      // 10 s comme les autres attentes réseau : le 16/12/2026 (CI de la PR 307),
      // la liste a mis plus de 5 s à quitter « Chargement… » et le test a échoué ici.
      await expect(page.getByText(nomComplet).first()).toBeVisible({ timeout: 10000 });
      await expect(barreNav(page)).toBeVisible();

      // ── Désarchiver depuis la page elle-même ─────────────────────────
      await page.getByRole('button', { name: `Désarchiver / Réactiver ${nomComplet}` }).click();
      await expect(page.getByText(/de nouveau parmi les bénéficiaires actifs/)).toBeVisible({ timeout: 10000 });
      desarchive = true;
    } finally {
      // Filet de sécurité : si une assertion ci-dessus a échoué avant le
      // désarchivage, on retente ici plutôt que de laisser Julien archivé.
      // On attend la fin du chargement de la liste : un simple isVisible()
      // répondait « non » pendant « Chargement… », laissait Julien archivé et
      // faisait échouer en cascade 5 autres specs (CI de la PR 307, 16/12/2026).
      if (!desarchive) {
        await page.goto('/archives').catch(() => {});
        const bouton = page.getByRole('button', { name: `Désarchiver / Réactiver ${nomComplet}` });
        if (await bouton.waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false)) {
          await bouton.click().catch(() => {});
          await page.getByText(/de nouveau parmi les bénéficiaires actifs/)
            .waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
        }
      }
    }

    // ── Retour dans la liste active ────────────────────────────────────
    await barreNav(page).getByRole('button', { name: 'Bénéfic.' }).click();
    await expect(page.getByText(nomComplet).first()).toBeVisible();
  });
});
