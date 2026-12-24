import { test, expect } from '@playwright/test';
import { skipUnlessE2E, env, connecterPatient } from './helpers.js';

test.describe('Connexion patient', () => {
  // Une reprise rejouerait la connexion patient (/api/patient/session) sur le
  // quota partagé par tout le run (5 tentatives / 15 min / IP, voir CLAUDE.md) :
  // un échec de ce fichier doit se lire tel quel.
  test.describe.configure({ retries: 0 });

  test.beforeEach(() => skipUnlessE2E());

  test('un patient peut se connecter avec son code et voir son espace', async ({ page }) => {
    await connecterPatient(page);
    await expect(page.getByText(`Bonjour ${env.patientPrenom}`)).toBeVisible();
    // Accueil refait le 24/12/2026 : la séance du jour d'abord, le suivi dans « Progrès ».
    await expect(page.getByRole('heading', { name: /^(Ma séance|Mes séances) du jour$/ })).toBeVisible();
    await page.getByRole('button', { name: 'Progrès', exact: true }).click();
    await expect(page.getByText('Dernier bilan', { exact: true })).toBeVisible();
  });
});
