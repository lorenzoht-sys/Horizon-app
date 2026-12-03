import { test, expect } from '@playwright/test';
import { skipUnlessE2E } from './helpers.js';

// Lien personnel d'une facture (2026-12-03, PR #259). Les destinataires ouvrent ce lien depuis leur
// messagerie, le plus souvent sur un téléphone, sans compte : la page /facture/<jeton> doit rester publique
// (jamais l'écran de connexion, y compris sous le seuil mobile où l'espace praticien bascule sur AppMobile)
// et refuser proprement un lien inconnu.
//
// Aucune donnée créée : un jeton bien formé mais inconnu passe par l'Edge Function facture-lien du staging,
// ce qui vérifie aussi qu'elle est déployée et que l'origine du Preview est admise (CORS). Le parcours avec
// un vrai lien (e-mail, page, PDF) a été recetté à la main sur staging le 2026-12-03.

const JETON_INCONNU = 'A'.repeat(43);

test.describe('Lien de facture — page publique', () => {
  test.beforeEach(() => skipUnlessE2E());

  for (const [nom, viewport] of [['ordinateur', { width: 1400, height: 900 }], ['téléphone', { width: 390, height: 844 }]] as const) {
    test(`${nom} : lien inconnu refusé par la fonction, sans passer par la connexion`, async ({ page }) => {
      await page.setViewportSize(viewport);
      const reponse = await page.goto(`/facture/${JETON_INCONNU}`);
      expect(reponse?.headers()['x-robots-tag']).toContain('noindex');
      expect(reponse?.headers()['referrer-policy']).toBe('no-referrer');
      await expect(page.getByTestId('facture-lien-refus')).toBeVisible();
      await expect(page.getByText('Ce lien est invalide.')).toBeVisible();
      await expect(page.getByText('Document introuvable')).toBeVisible();
      expect(new URL(page.url()).pathname).toBe(`/facture/${JETON_INCONNU}`);
    });
  }

  test('lien mal formé : refusé sans appel au serveur', async ({ page }) => {
    let appels = 0;
    page.on('request', r => { if (r.url().includes('/functions/v1/facture-lien')) appels++; });
    await page.goto('/facture/trop-court');
    await expect(page.getByText('Ce lien est invalide.')).toBeVisible();
    expect(appels).toBe(0);
  });
});
