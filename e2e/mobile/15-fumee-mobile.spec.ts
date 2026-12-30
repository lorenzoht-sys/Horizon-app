import { test, expect, type Page } from '@playwright/test';
import { skipUnlessPraticien, loginPraticien, env } from '../helpers.js';

// Tests de fumée du projet Playwright "Mobile" (viewport 390×844, voir
// playwright.config.ts) — fondation avant les chantiers de fusion
// mobile/desktop (archivés, cours collectifs, tournée, bilan…).
//
// Ce ne sont PAS des tests exhaustifs : un test par écran listé dans le
// chantier, qui vérifie seulement que l'écran se charge sans erreur
// console, que son élément principal est visible, et que
// BarreNavigationMobile (src/components/layout/BarreNavigationMobile.tsx)
// est présente et utilisable. La couverture fonctionnelle détaillée reste
// dans les specs desktop numérotées (01 à 14).
//
// EcranPaysage (bascule desktop en dessous de 768 px) est hors périmètre —
// voir le chantier.

// Bruit connu, indépendant de l'écran testé. Jusqu'au 27/11/2026, on ignorait
// aussi l'échec CORS des polices tierces (Google Fonts, cdn.jsdelivr.net) :
// l'en-tête de contournement Vercel (`extraHTTPHeaders`, playwright.config.ts)
// partait vers ces origines, qui le refusaient. Polices et icônes sont
// désormais servies par l'application : ce bruit n'existe plus, et une
// erreur de chargement redevient une vraie erreur.
function estBruitConnu(texte: string): boolean {
  // Barre d'outils des Previews Vercel : injectée par la plateforme, bloquée
  // par la CSP de l'application (attendu). Elle n'existe pas en production.
  return texte.includes('https://vercel.live/') && texte.includes('Content Security Policy');
}

function ecouterErreursConsole(page: Page): string[] {
  const erreurs: string[] = [];
  page.on('console', msg => {
    if (msg.type() === 'error' && !estBruitConnu(msg.text())) erreurs.push(msg.text());
  });
  page.on('pageerror', err => erreurs.push(`pageerror: ${err.message}`));
  return erreurs;
}

function barreNav(page: Page) {
  return page.getByRole('navigation', { name: 'Navigation principale' });
}

test.describe('Fumée mobile (390×844)', () => {
  test.beforeEach(() => skipUnlessPraticien());

  test('connexion puis affichage de l\'accueil (EcranAujourdhui)', async ({ page }) => {
    const erreurs = ecouterErreursConsole(page);
    await loginPraticien(page);

    await expect(page.getByText(/Bonjour /)).toBeVisible();
    await expect(barreNav(page)).toBeVisible();
    expect(erreurs, erreurs.join('\n')).toEqual([]);
  });

  test('navigation vers la liste des bénéficiaires (EcranPatients)', async ({ page }) => {
    const erreurs = ecouterErreursConsole(page);
    await loginPraticien(page);

    await barreNav(page).getByRole('button', { name: 'Bénéfic.' }).click();

    await expect(page).toHaveURL(/\?onglet=beneficiaires/);
    await expect(page.getByText('Mes bénéficiaires')).toBeVisible();
    await expect(barreNav(page)).toBeVisible();
    expect(erreurs, erreurs.join('\n')).toEqual([]);
  });

  test('ouverture d\'une fiche bénéficiaire (ParticipantProfile, route fusionnée)', async ({ page }) => {
    const erreurs = ecouterErreursConsole(page);
    await loginPraticien(page);

    await barreNav(page).getByRole('button', { name: 'Bénéfic.' }).click();
    await page.getByText(`${env.patientPrenom} ${env.patientNom}`).first().click();
    await page.waitForURL(/\/participant\/[0-9a-fA-F-]+$/);

    // Route fusionnée (estRouteInterfaceUnique, src/lib/routesMobile.ts) :
    // même composant qu'en desktop, servi par le cadre commun (App.tsx).
    await expect(page.getByRole('heading', { name: `${env.patientPrenom} ${env.patientNom}` })).toBeVisible();
    await expect(barreNav(page)).toBeVisible();
    expect(erreurs, erreurs.join('\n')).toEqual([]);
  });

  test('navigation vers l’agenda (EcranAgenda)', async ({ page }) => {
    const erreurs = ecouterErreursConsole(page);
    await loginPraticien(page);

    // Agenda déplacé dans « Plus » le 2026-11-24 (la Carte prend sa place dans la barre).
    await barreNav(page).getByRole('button', { name: 'Plus' }).click();
    await page.getByRole('button', { name: 'Agenda', exact: true }).click();

    await expect(page).toHaveURL(/\/agenda$/);
    await expect(page.getByText('+ Nouvelle séance')).toBeVisible();
    await expect(barreNav(page)).toBeVisible();
    expect(erreurs, erreurs.join('\n')).toEqual([]);
  });

  test('onglet Carte : la carte des bénéficiaires s’ouvre sur téléphone (2026-11-24)', async ({ page }) => {
    const erreurs = ecouterErreursConsole(page);
    await loginPraticien(page);

    await barreNav(page).getByRole('button', { name: 'Carte' }).click();

    await expect(page).toHaveURL(/\/map$/);
    await expect(page.getByRole('heading', { name: /Carte des bénéficiaires/ })).toBeVisible();
    await expect(barreNav(page)).toBeVisible();
    expect(erreurs, erreurs.join('\n')).toEqual([]);
  });

  test('navigation vers les paramètres (SettingsPage fusionné)', async ({ page }) => {
    const erreurs = ecouterErreursConsole(page);
    await loginPraticien(page);

    await barreNav(page).getByRole('button', { name: 'Plus' }).click();
    await page.getByRole('button', { name: 'Paramètres' }).click();

    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByText('Paramètres', { exact: true })).toBeVisible();
    // Exception volontaire, confirmée dans plusieurs chantiers (dont la
    // fusion des paramètres, AppMobile.tsx case 'parametres') : écran de
    // formulaire, avecBarre=false — contrairement à tous les autres écrans
    // de ce fichier, la barre de navigation NE doit PAS être visible ici.
    // Cette assertion vérifiait auparavant `toBeVisible()`, ce qui ne
    // correspondait pas au comportement réel de l'app (échec pré-existant).
    await expect(barreNav(page)).toBeHidden();
    expect(erreurs, erreurs.join('\n')).toEqual([]);
  });

  // Compte rendu de séance (dicté jusqu'au 30/12/2026, saisi depuis le retrait de l'IA) : ouvert puis refermé, rien
  // n'est enregistré. Le bouton d'enregistrement est mesuré dans l'écran, au-dessus de la barre basse.
  test('compte rendu de séance : le formulaire s\'ouvre et son bouton est atteignable', async ({ page }) => {
    const erreurs = ecouterErreursConsole(page);
    await loginPraticien(page);

    await barreNav(page).getByRole('button', { name: 'Bénéfic.' }).click();
    await page.getByText(`${env.patientPrenom} ${env.patientNom}`).first().click();
    await page.waitForURL(/\/participant\/[0-9a-fA-F-]+$/);
    await page.getByRole('button', { name: 'Compte rendu de séance' }).filter({ visible: true }).first().click();

    const fenetre = page.getByRole('dialog', { name: 'Compte rendu de séance' });
    const enregistrer = fenetre.getByRole('button', { name: 'Enregistrer' });
    // Vide, il effacerait le rappel « prochaine séance » du compte rendu précédent.
    await expect(enregistrer).toBeDisabled();
    const boite = (await enregistrer.boundingBox())!;
    expect(boite.y + boite.height).toBeLessThanOrEqual(page.viewportSize()!.height);
    await fenetre.getByRole('button', { name: 'Fermer' }).click();
    await expect(fenetre).toBeHidden();
    expect(erreurs, erreurs.join('\n')).toEqual([]);
  });

  test('barre de navigation : 5 onglets', async ({ page }) => {
    const erreurs = ecouterErreursConsole(page);
    await loginPraticien(page);

    await expect(barreNav(page).getByRole('button')).toHaveCount(5);
    expect(erreurs, erreurs.join('\n')).toEqual([]);
  });
});
