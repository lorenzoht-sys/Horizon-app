import { test, expect } from '@playwright/test';
import { skipUnlessE2E } from './helpers.js';
import { clientAdminTest } from './nettoyageTest.js';

test.describe('Limitation des tentatives de connexion patient', () => {
  // Une reprise rejouerait jusqu'à 6 tentatives de connexion patient
  // (/api/patient/session) sur le quota partagé par tout le run (5 tentatives
  // / 15 min / IP, voir CLAUDE.md) : un échec de ce fichier doit se lire tel quel.
  test.describe.configure({ retries: 0 });

  test.beforeEach(() => skipUnlessE2E());

  test('un code invalide répété déclenche une limitation (429)', async ({ request }) => {
    // Horodatage AVANT la première tentative : sert au nettoyage ci-dessous.
    const debut = new Date().toISOString();
    let limited = false;

    try {
      // 5 tentatives / 15 min / IP (api/_lib/patientAuth.ts). L'état du rate
      // limit peut déjà être partiellement consommé par de précédentes
      // exécutions de la suite : on boucle donc jusqu'à 6 fois et on accepte
      // un 429 dès qu'il survient.
      for (let i = 0; i < 6; i++) {
        const res = await request.post('/api/patient/session', {
          data: { code: 'code-invalide-e2e' },
        });

        if (res.status() === 429) {
          const body = await res.json();
          expect(body.error).toContain('Trop de tentatives');
          limited = true;
          break;
        }

        expect(res.status()).toBe(401);
      }

      expect(limited).toBe(true);
    } finally {
      // Nettoyage ciblé : les tentatives de connexion patient (ip +
      // created_at, aucune donnée utilisateur) enregistrées pendant CE test —
      // épuiser volontairement son quota ici bloquerait sinon TOUT AUTRE test
      // de connexion patient du même run CI pendant les 15 minutes suivantes
      // (même IP de sortie du runner). Constaté :
      // 32-signalement-absence-seance.spec.ts s'est fait bloquer par ce test
      // à répétition avant ce correctif.
      // Depuis le lot Q-8C2 (2026-12-11), la table limites_debit porte aussi
      // les limites de l'assistant et de l'activité patient : le filtre porte
      // la portée ET une fenêtre de temps bornée des deux côtés. La borne
      // haute garde une minute de marge : created_at vient de l'horloge de la
      // base, `fin` de celle du runner, et une tentative laissée derrière
      // suffirait à bloquer les tests suivants.
      const fin = new Date(Date.now() + 60_000).toISOString();
      const admin = clientAdminTest();
      if (admin) {
        await admin.from('limites_debit').delete()
          .eq('portee', 'connexion_patient')
          .gte('created_at', debut)
          .lte('created_at', fin);
      }
    }
  });
});
