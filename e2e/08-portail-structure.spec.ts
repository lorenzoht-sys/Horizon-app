import { test, expect } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { skipUnlessE2E, env } from './helpers.js';
import { clientAdminTest } from './nettoyageTest.js';

// Ce fichier dépendait d'une structure de démo (token E2E_STRUCTURE_TOKEN,
// par défaut 'staging-token-demo-0001') censée être posée par
// scripts/seed-staging.sql — jamais rejoué sur le projet Supabase de staging
// actuel, donc absente (constaté le 2026-09-28 : le portail répond 401 pour
// ce token). tests/security/rls.spec.ts a le même symptôme et s'en
// accommode par un avertissement suivi d'un retour anticipé.
//
// Plutôt que recréer cette fixture de démo partagée, chaque test ci-dessous
// crée sa PROPRE structure, avec un participant et un bilan dédiés, et
// nettoie les trois par identifiant précis dans un `finally`. Aucune donnée
// partagée (Camille, Julien, la structure de démo) n'est lue ni modifiée :
// zéro dépendance à un état préexistant.

interface FixtureStructure {
  structureId: string;
  token: string;
  participantId: string;
  nomComplet: string;
  coursId: string;
}

// Le praticien propriétaire est résolu via l'API Admin Auth (par email),
// jamais via un participant existant — pour ne dépendre d'aucune donnée de
// démo préexistante.
//
// Auto-nettoyante en cas d'échec partiel : un premier essai (avant l'ajout du
// consentement RGPD requis par trigger, voir plus bas) a laissé deux
// structures orphelines — la création du participant avait échoué APRÈS
// celle de la structure, et l'appel entier se trouvait hors du try/finally
// de l'appelant, qui ne s'exécute jamais si cette fonction elle-même lève.
// Chaque étape annule donc ici ce qu'elle vient de créer avant de
// propager l'erreur, plutôt que de compter sur l'appelant.
async function creerFixtureStructure(admin: SupabaseClient, marqueur: string): Promise<FixtureStructure> {
  const { data: usersPage, error: usersErr } = await admin.auth.admin.listUsers();
  const praticien = usersErr ? undefined : usersPage.users.find(u => u.email === env.praticienEmail);
  if (!praticien) throw new Error(`Praticien e2e introuvable (${env.praticienEmail}) : ${usersErr?.message ?? 'aucune correspondance'}`);

  const { data: structure, error: structureErr } = await admin
    .from('structures')
    .insert({
      praticien_id: praticien.id,
      nom: `E2E ${marqueur}`,
      contact_email: 'e2e-structure@test.local',
      token_acces: `e2e-${marqueur}`,
      actif: true,
    })
    .select('id, token_acces')
    .single();
  if (structureErr || !structure) throw new Error(`Création structure (fixture e2e) échouée : ${structureErr?.message}`);

  try {
    const prenom = 'Test';
    const nom = `E2E${marqueur}`;
    const { data: participant, error: participantErr } = await admin
      .from('participants')
      .insert({
        praticien_id: praticien.id,
        structure_id: structure.id,
        prenom,
        nom,
        date_naissance: '1950-01-01',
        // Trigger BEFORE INSERT trg_participants_consentement_rgpd_creation
        // (supabase/migrations/20260913_rgpd_consentement_creation.sql) :
        // refuse toute création sans rgpd.consentementObtenu === true, y
        // compris via service_role.
        rgpd: { consentementObtenu: true, consentementDate: new Date().toISOString().slice(0, 10), methodeConsentement: 'numerique' },
      })
      .select('id')
      .single();
    if (participantErr || !participant) throw new Error(`Création participant (fixture e2e) échouée : ${participantErr?.message}`);

    try {
      // Cinq mesures renseignées : la route en tire un niveau par repère
      // (src/lib/profilPortail.ts) et n'envoie que ces niveaux ; le test de
      // colonnes vérifie qu'aucune mesure ne part sur le fil.
      const { error: bilanErr } = await admin
        .from('bilans')
        .insert({
          participant_id: participant.id,
          praticien_id: praticien.id,
          date: new Date().toISOString().slice(0, 10),
          type: 'initial',
          equilibre_droite: 12,
          chair_stand_30: 14,
          hand_grip_droite: 22,
          tug_3m: 7.5,
          tm6_distance_metres: 350,
        });
      if (bilanErr) throw new Error(`Création bilan (fixture e2e) échouée : ${bilanErr.message}`);
      // Programme avec un suivi déclaré par le bénéficiaire : le test de colonnes vérifie que ni
      // les exercices ni ce suivi ne partent vers le portail (audit du 23/11/2026).
      const { error: programmeErr } = await admin
        .from('programmes')
        .insert({
          participant_id: participant.id,
          praticien_id: praticien.id,
          date_debut: new Date().toISOString().slice(0, 10),
          titre: 'Programme E2E',
          objectif: 'Équilibre',
          exercices: [{ nom: 'Exercice E2E' }],
          suivi_semaines: [{ semaine: 1, note: 'suivi E2E' }],
          actif: true,
        });
      if (programmeErr) throw new Error(`Création programme (fixture e2e) échouée : ${programmeErr.message}`);
    } catch (err) {
      await admin.from('participants').delete().eq('id', participant.id);
      throw err;
    }

    // Cours collectif réalisé de la structure, bénéficiaire présent (audit du 02/12/2026 : le portail
    // ignorait les cours collectifs). La participation porte une note et des ressentis : le test de
    // colonnes vérifie qu'ils ne partent pas vers le portail.
    // `cours_collectifs.structure_id` est en ON DELETE SET NULL : supprimer la structure ne supprime pas
    // le cours, il est donc nettoyé par son identifiant (nettoyerFixtureStructure).
    const { data: cours, error: coursErr } = await admin
      .from('cours_collectifs')
      .insert({
        praticien_id: praticien.id,
        structure_id: structure.id,
        titre: 'Cours E2E',
        date: new Date().toISOString().slice(0, 10),
        heure_debut: '10:00',
        duree_minutes: 60,
        mode_facturation: 'structure',
        statut: 'realise',
      })
      .select('id')
      .single();
    if (coursErr || !cours) {
      await admin.from('participants').delete().eq('id', participant.id);
      throw new Error(`Création cours collectif (fixture e2e) échouée : ${coursErr?.message}`);
    }
    const { error: presenceErr } = await admin
      .from('participations_cours_collectifs')
      .insert({ cours_id: cours.id, participant_id: participant.id, statut_presence: 'present', notes: 'note E2E', ressenti_borg: 5, ressenti_bienetre: 4 });
    if (presenceErr) {
      await admin.from('cours_collectifs').delete().eq('id', cours.id);
      await admin.from('participants').delete().eq('id', participant.id);
      throw new Error(`Création présence (fixture e2e) échouée : ${presenceErr.message}`);
    }

    return { structureId: structure.id, token: structure.token_acces as string, participantId: participant.id, nomComplet: `${prenom} ${nom}`, coursId: cours.id };
  } catch (err) {
    await admin.from('structures').delete().eq('id', structure.id);
    throw err;
  }
}

// Nettoyage ciblé par identifiant précis, jamais par filtre large : supprimer
// le participant emporte son bilan et sa présence par ON DELETE CASCADE ; le
// cours et la structure sont supprimés séparément, chacun par son identifiant.
async function nettoyerFixtureStructure(admin: SupabaseClient, fixture: Pick<FixtureStructure, 'structureId' | 'participantId' | 'coursId'>): Promise<void> {
  await admin.from('participants').delete().eq('id', fixture.participantId);
  await admin.from('cours_collectifs').delete().eq('id', fixture.coursId);
  await admin.from('structures').delete().eq('id', fixture.structureId);
}

test.describe('Portail structure', () => {
  test.beforeEach(() => skipUnlessE2E());

  test('un token valide affiche les patients rattachés à la structure', async ({ page }) => {
    const admin = clientAdminTest();
    test.skip(!admin, 'SUPABASE_TEST_SERVICE_ROLE_KEY non défini (voir e2e/README.md) — impossible de créer la fixture structure');

    const fixture = await creerFixtureStructure(admin!, `portail-ui-${Date.now()}`);
    try {
      await page.goto(`/structure/${fixture.token}`);

      // Refonte du 02/12/2026 : le portail ouvre sur un accueil ; les bénéficiaires ont leur rubrique.
      await expect(page.getByRole('heading', { name: 'Prochaines séances' })).toBeVisible();
      await page.getByRole('button', { name: 'Bénéficiaires', exact: true }).click();
      await expect(page.getByText(fixture.nomComplet)).toBeVisible();
      // Un seul bilan : présenté comme le bilan initial, jamais comme une progression.
      await expect(page.getByText('Bilan initial réalisé')).toBeVisible();

      // Le cours collectif réalisé compte comme une séance réalisée, sous son titre, avec sa présence.
      await page.getByRole('button', { name: 'Séances', exact: true }).click();
      await expect(page.getByText(/1 séance réalisée en/)).toBeVisible();
      await expect(page.getByText('Cours E2E')).toBeVisible();

      // La fiche : bilan initial comme point de départ, lu par repère (jamais de mesure brute).
      await page.getByRole('button', { name: 'Bénéficiaires', exact: true }).click();
      await page.getByRole('button', { name: new RegExp(fixture.nomComplet) }).click();
      await expect(page.getByText(/c'est le point de départ/i)).toBeVisible();
      await expect(page.getByText('Force des jambes')).toBeVisible();
      await expect(page.getByText('À travailler en priorité :')).toBeVisible();
    } finally {
      await nettoyerFixtureStructure(admin!, fixture);
    }
  });

  // Garde-fou de non-régression sur ce que le portail met SUR LE FIL.
  //
  // `api/structure/data.ts` renvoyait `select('*')` sur `participants`, donc
  // le `code_acces` de chaque bénéficiaire rattaché — un justificatif
  // d'identité qui ouvre son espace personnel en écriture, et qui n'expire
  // pas, là où le token structure expire. Corrigé le 2026-08-27 par une liste
  // explicite de colonnes.
  //
  // L'assertion porte sur l'ÉGALITÉ de l'ensemble des clés, pas seulement sur
  // l'absence de `code_acces` : toute colonne ajoutée un jour au `select`
  // fera échouer ce test tant que quelqu'un ne l'aura pas délibérément
  // inscrite ici. C'est le seul moyen d'empêcher la fuite de revenir par une
  // colonne à laquelle personne n'a pensé.
  test('le portail ne met sur le fil que les colonnes autorisées (jamais le code d\'accès)', async ({ request }) => {
    const admin = clientAdminTest();
    test.skip(!admin, 'SUPABASE_TEST_SERVICE_ROLE_KEY non défini (voir e2e/README.md) — impossible de créer la fixture structure');

    const fixture = await creerFixtureStructure(admin!, `portail-colonnes-${Date.now()}`);
    try {
      const res = await request.get('/api/structure/data', {
        headers: { 'x-structure-token': fixture.token },
      });
      expect(res.status()).toBe(200);

      const body = await res.json();
      expect(
        Array.isArray(body.participants) && body.participants.length > 0,
        'fixture structure e2e vide — ce test ne prouverait rien'
      ).toBe(true);

      const autorisees = [
        'archive', 'bilans', 'date_creation', 'date_naissance', 'id', 'nom', 'prenom',
        'programmes', 'structure_id',
      ];
      for (const p of body.participants) {
        expect(Object.keys(p).sort()).toEqual(autorisees);
      }

      // Même exigence un cran plus bas, sur les bilans imbriqués : ils
      // portaient `notes_professionnelles`, `points_vigilance`, `notes_bilan`
      // et `interpretation_ia` — les notes internes du praticien. Depuis le
      // 02/12/2026, plus aucune mesure : l'identifiant, la date et un niveau
      // de 1 à 5 par repère, calculé côté serveur (src/lib/profilPortail.ts).
      const bilanAutorisees = ['date', 'id', 'profil'];
      const reperes = ['endurance', 'equilibre', 'jambes', 'mobilite', 'prehension', 'souplesse'];
      const bilans = body.participants.flatMap((p: { bilans?: unknown[] }) => p.bilans ?? []);
      expect(
        bilans.length,
        'fixture structure e2e sans bilan — cette partie du test ne prouverait rien'
      ).toBeGreaterThan(0);
      for (const b of bilans) {
        expect(Object.keys(b as object).sort()).toEqual(bilanAutorisees);
        const profil = (b as { profil: Record<string, number> }).profil;
        for (const [cle, note] of Object.entries(profil)) {
          expect(reperes).toContain(cle);
          expect([1, 2, 3, 4, 5]).toContain(note);
        }
      }
      // La fixture mesure 5 repères (équilibre, jambes, préhension, marche, lever-marcher).
      expect(Object.keys((bilans[0] as { profil: object }).profil).sort()).toEqual(['endurance', 'equilibre', 'jambes', 'mobilite', 'prehension']);

      // Programmes : ce que le portail affiche, rien d'autre (ni exercices ni suivi déclaré).
      const programmeAutorisees = ['actif', 'date_creation', 'id', 'nom', 'objectif', 'titre'];
      const programmes = body.participants.flatMap((p: { programmes?: unknown[] }) => p.programmes ?? []);
      expect(programmes.length, 'fixture structure e2e sans programme — cette partie du test ne prouverait rien').toBeGreaterThan(0);
      for (const pr of programmes) {
        expect(Object.keys(pr as object).sort()).toEqual(programmeAutorisees);
      }

      // Onglet Facturation retiré le 02/12/2026 (ébauche `factures_suivi`) : ni factures ni tarif.
      expect(body.factures).toBeUndefined();
      expect(Object.keys(body.structure).sort()).toEqual(['actif', 'id', 'nom']);

      // Cours collectifs et présences (02/12/2026) : le titre du cours (séances à venir) mais pas son
      // programme ; sur la présence, ni la note du praticien ni les ressentis, pourtant renseignés.
      expect(body.cours.length, 'fixture structure e2e sans cours').toBeGreaterThan(0);
      for (const c of body.cours) {
        expect(Object.keys(c as object).sort()).toEqual(['date', 'duree_minutes', 'heure_debut', 'id', 'statut', 'titre']);
      }
      expect(body.presences.length, 'fixture structure e2e sans présence').toBeGreaterThan(0);
      for (const pr of body.presences) {
        expect(Object.keys(pr as object).sort()).toEqual(['cours_id', 'participant_id', 'statut_presence']);
      }
      for (const r of body.suiviBilans) {
        expect(Object.keys(r as object).sort()).toEqual(['date_ponctuel', 'frequence_mois', 'participant_id', 'suivi']);
      }
      for (const b of body.bilansPlanifies) {
        expect(Object.keys(b as object).sort()).toEqual(['date', 'participant_id']);
      }
    } finally {
      await nettoyerFixtureStructure(admin!, fixture);
    }
  });

  // Retour de Pierre du 23/11/2026 : un bénéficiaire archivé reste visible, classé « accompagnement
  // terminé », avec les mêmes colonnes qu'avant (aucune information en plus).
  test('un bénéficiaire archivé reste visible, marqué comme accompagnement terminé', async ({ request }) => {
    const admin = clientAdminTest();
    test.skip(!admin, 'SUPABASE_TEST_SERVICE_ROLE_KEY non défini (voir e2e/README.md) — impossible de créer la fixture structure');

    const fixture = await creerFixtureStructure(admin!, `portail-archive-${Date.now()}`);
    try {
      const lire = async () => {
        const res = await request.get('/api/structure/data', { headers: { 'x-structure-token': fixture.token } });
        expect(res.status()).toBe(200);
        return ((await res.json()).participants as { id: string; archive: boolean }[]).find(p => p.id === fixture.participantId);
      };
      expect((await lire())?.archive).toBe(false);

      const { error } = await admin!.from('participants').update({ archive: true }).eq('id', fixture.participantId);
      if (error) throw new Error(`Archivage (fixture e2e) échoué : ${error.message}`);
      const archive = await lire();
      expect(archive?.archive).toBe(true);
      expect(Object.keys(archive as object).sort()).toEqual([
        'archive', 'bilans', 'date_creation', 'date_naissance', 'id', 'nom', 'prenom', 'programmes', 'structure_id',
      ]);
    } finally {
      await nettoyerFixtureStructure(admin!, fixture);
    }
  });

  test('un token invalide affiche un message d\'accès non autorisé', async ({ page }) => {
    await page.goto('/structure/token-invalide-0000');

    await expect(page.getByText('Accès non autorisé')).toBeVisible();
    await expect(page.getByText('Ce lien est invalide ou a expiré.')).toBeVisible();
  });
});
