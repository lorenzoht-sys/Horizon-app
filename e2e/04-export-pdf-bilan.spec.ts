import { test, expect } from '@playwright/test';
import { skipUnlessPraticien, loginPraticien, ouvrirFicheParticipant, env } from './helpers.js';

test.describe('Export PDF d\'un bilan', () => {
  test.beforeEach(() => skipUnlessPraticien());

  test('un praticien peut générer le PDF d\'un bilan existant', async ({ page }) => {
    // 60 s et non les 30 s par défaut (2026-11-12) : ce parcours enchaîne la
    // connexion, la fiche du bénéficiaire (jusqu'à 15 s, voir plus bas) puis la
    // page du bilan, qui recharge à son tour toute la liste des bénéficiaires.
    // Sur 25 exécutions de CI relevées le 2026-11-12, il a dépassé 30 s trois
    // fois au premier essai, toujours en attendant le bouton d'export, et est
    // passé au second. C'est le budget du test qui était trop court pour trois
    // pages chargées à la suite, pas l'export qui échouait.
    test.setTimeout(60_000);
    await loginPraticien(page);
    await ouvrirFicheParticipant(page, `${env.patientPrenom} ${env.patientNom}`);

    // Ouvre un bilan de la timeline. Ciblé par son href plutôt que
    // par son libellé : la page porte plusieurs éléments contenant « Voir »
    // (« Voir complet → », « Voir l'espace bénéficiaire »), et le lien du
    // bilan est le seul qui pointe vers /bilan/.
    // `:not([href$="new"])` exclut le lien « nouveau bilan »
    // (/participant/<id>/bilan/new), qui partage le même préfixe d'URL.
    // Le plus ANCIEN bilan (dernier de la liste), jamais le plus récent (22/12/2026) : 03, 19 et 25 créent
    // des bilans pour ce même bénéficiaire puis les suppriment, en parallèle. Le plus récent pouvait
    // disparaître après le clic : la page restait sur « Bilan introuvable » et le test expirait.
    const lienBilan = page.locator('a[href*="/bilan/"]:not([href$="new"]):not([href$="edit"])').last();
    // 15 s et non les 5 s par défaut : la fiche du bénéficiaire enchaîne de nombreux appels Supabase avant
    // d'afficher ses bilans (49 sur le parcours, dont 5 lectures participants + bilans + programmes à 0,72-0,77 s
    // chacune, mesuré le 2026-10-18 dans une trace CI). Au premier essai, la page restait sur « Chargement… »
    // au bout de 5 s (capture CI du 2026-10-18) : le lien n'était pas encore rendu, ce n'était pas un défaut.
    await expect(lienBilan).toBeVisible({ timeout: 15000 });
    await lienBilan.click();

    // `toHaveURL` plutôt que `waitForURL` : la navigation est côté client
    // (React Router), donc aucun événement `load` ne survient — ce que
    // `waitForURL` attend par défaut.
    await expect(page).toHaveURL(/\/bilan\/[0-9a-fA-F-]+$/);

    // Erreurs de console gardées pour le message d'échec : si le PDF ne sort
    // pas, la cause (ressource bloquée par la CSP, exception du générateur)
    // est dans la console, pas dans « waiting for event download ».
    const erreursConsole: string[] = [];
    page.on('console', msg => { if (msg.type() === 'error') erreursConsole.push(msg.text()); });
    page.on('pageerror', err => erreursConsole.push(`pageerror: ${err.message}`));

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: /Fiche bilan PDF/ }).click();
    const download = await downloadPromise.catch(err => {
      throw new Error(`${(err as Error).message}\nConsole du navigateur :\n${erreursConsole.join('\n') || '(aucune erreur)'}`);
    });

    expect(download.suggestedFilename()).toMatch(/\.pdf$/i);
  });
});
