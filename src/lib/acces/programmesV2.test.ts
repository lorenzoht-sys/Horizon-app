// Lot Q-84b (2026-12) : modifier un programme ne doit jamais effacer
// l'historique du bénéficiaire (seances_patient, exercices_realises,
// retours_seance) ni ignorer une erreur d'écriture.
//
// Avant le correctif, l'enregistrement supprimait tous les exercices (refusé
// en silence par la clé NO ACTION dès qu'un exercice avait été réalisé), puis
// toutes les séances : la cascade effaçait les séances réalisées et leurs
// exercices réalisés, et détachait les retours de séance.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { FauxBase } from './fauxClientProgrammes';
import { enregistrerModificationProgramme, type ProgrammeAEnregistrer } from './programmesV2';

let compteur = 0;
const genererId = () => `nouveau-${++compteur}`;

function baseAvecHistorique() {
  return new FauxBase({
    programmes: [{ id: 'p1', participant_id: 'b1', nom: 'Programme', type: 'domicile' }],
    programme_seances: [
      { id: 's-a', programme_id: 'p1', nom: 'Séance A', description: null, ordre: 1 },
      { id: 's-b', programme_id: 'p1', nom: 'Séance B', description: null, ordre: 2 },
    ],
    programme_exercices: [
      { id: 'e-a1', seance_id: 's-a', nom: 'Squat', ordre: 1 },
      { id: 'e-a2', seance_id: 's-a', nom: 'Fente', ordre: 2 },
      { id: 'e-b1', seance_id: 's-b', nom: 'Marche', ordre: 1 },
    ],
    programme_planning: [
      { id: 'pl-1', programme_id: 'p1', seance_id: 's-a', jour: 'lundi' },
      { id: 'pl-2', programme_id: 'p1', seance_id: 's-b', jour: 'jeudi' },
    ],
    // Le bénéficiaire a réalisé la séance A (deux exercices) et laissé un retour.
    seances_patient: [{ id: 'sp-1', participant_id: 'b1', programme_id: 'p1', seance_id: 's-a', date_seance: '2026-12-01' }],
    exercices_realises: [
      { id: 'er-1', seance_patient_id: 'sp-1', exercice_id: 'e-a1', realise: true },
      { id: 'er-2', seance_patient_id: 'sp-1', exercice_id: 'e-a2', realise: false },
    ],
    retours_seance: [{ id: 'r-1', participant_id: 'b1', seance_id: 'sp-1' }],
  });
}

/** Payload tel que ProgrammePage le construit depuis le programme chargé
 *  (progV2ToWizard : tempId = identifiant en base). */
function payloadInchange(): ProgrammeAEnregistrer {
  return {
    nom: 'Programme',
    type: 'domicile',
    seances: [
      { tempId: 's-a', nom: 'Séance A', exercices: [
        { tempId: 'e-a1', nom: 'Squat', series: 3, repetitions: 10 },
        { tempId: 'e-a2', nom: 'Fente', series: 3, repetitions: 10 },
      ] },
      { tempId: 's-b', nom: 'Séance B', exercices: [{ tempId: 'e-b1', nom: 'Marche', dureeSecondes: 600 }] },
    ],
    planning: { lundi: 's-a', jeudi: 's-b' },
  };
}

beforeEach(() => {
  compteur = 0;
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('enregistrerModificationProgramme : historique du bénéficiaire', () => {
  it('modifier un exercice d\'une séance réalisée conserve séances et exercices réalisés', async () => {
    const base = baseAvecHistorique();
    const payload = payloadInchange();
    payload.seances[0].exercices[0].repetitions = 12;

    const res = await enregistrerModificationProgramme(base.client, 'p1', payload, genererId);

    expect(base.ids('seances_patient')).toEqual(['sp-1']);
    expect(base.ids('exercices_realises')).toEqual(['er-1', 'er-2']);
    expect(base.tables.retours_seance[0].seance_id).toBe('sp-1');
    expect(res).toEqual({ ok: true });
  });

  it('met à jour séances et exercices en place, par identifiant', async () => {
    const base = baseAvecHistorique();
    const payload = payloadInchange();
    payload.seances[0].nom = 'Séance A bis';
    payload.seances[0].exercices[0].repetitions = 12;

    await enregistrerModificationProgramme(base.client, 'p1', payload, genererId);

    expect(base.ids('programme_seances')).toEqual(['s-a', 's-b']);
    expect(base.ids('programme_exercices')).toEqual(['e-a1', 'e-a2', 'e-b1']);
    expect(base.tables.programme_seances[0]).toMatchObject({ nom: 'Séance A bis', ordre: 1 });
    expect(base.tables.programme_exercices[0]).toMatchObject({ repetitions: 12, series: 3, ordre: 1 });
    // L'ordre suit la liste du formulaire, comme avant.
    expect(base.tables.programme_exercices[2]).toMatchObject({ duree_secondes: 600, series: null, ordre: 1 });
  });

  it('refuse de retirer une séance déjà réalisée, sans rien écrire', async () => {
    const base = baseAvecHistorique();
    const payload = payloadInchange();
    payload.seances = [payload.seances[1]];
    payload.planning = { jeudi: 's-b' };

    const res = await enregistrerModificationProgramme(base.client, 'p1', payload, genererId);

    expect(base.ids('seances_patient')).toEqual(['sp-1']);
    expect(base.ids('exercices_realises')).toEqual(['er-1', 'er-2']);
    expect(base.journal).toEqual([]);
    expect(res).toMatchObject({ ok: false, partiel: false });
    expect(res.ok === false && res.message).toContain('« Séance A »');
  });

  it('refuse de retirer un exercice déjà réalisé, sans rien écrire', async () => {
    const base = baseAvecHistorique();
    const payload = payloadInchange();
    payload.seances[0].exercices = [payload.seances[0].exercices[1]];

    const res = await enregistrerModificationProgramme(base.client, 'p1', payload, genererId);

    expect(res).toMatchObject({ ok: false, partiel: false });
    expect(res.ok === false && res.message).toContain('« Squat »');
    expect(base.journal).toEqual([]);
    expect(base.ids('programme_exercices')).toContain('e-a1');
  });

  it('retire une séance et un exercice sans historique, ajoute les nouveaux', async () => {
    const base = baseAvecHistorique();
    const payload = payloadInchange();
    payload.seances[1] = { tempId: 'tmp-c', nom: 'Séance C', exercices: [{ tempId: 'tmp-x', nom: 'Gainage' }] };
    payload.seances[0].exercices.push({ tempId: 'tmp-y', nom: 'Pont' });
    payload.planning = { lundi: 's-a', vendredi: 'tmp-c' };

    const res = await enregistrerModificationProgramme(base.client, 'p1', payload, genererId);

    expect(res).toEqual({ ok: true });
    // Identifiants dans l'ordre de création : Pont (séance A), puis séance C, puis Gainage.
    expect(base.ids('programme_seances')).toEqual(['s-a', 'nouveau-2']);
    expect(base.tables.programme_seances[1]).toMatchObject({ nom: 'Séance C', ordre: 2, programme_id: 'p1' });
    expect(base.ids('programme_exercices').sort()).toEqual(['e-a1', 'e-a2', 'nouveau-1', 'nouveau-3'].sort());
    expect(base.tables.programme_planning.map(p => [p.jour, p.seance_id])).toEqual([['lundi', 's-a'], ['vendredi', 'nouveau-2']]);
    expect(base.ids('seances_patient')).toEqual(['sp-1']);
    expect(base.ids('exercices_realises')).toEqual(['er-1', 'er-2']);
  });

  it('refuse de retirer une séance sans historique dont un exercice a un exercice réalisé rattaché ailleurs', async () => {
    // Inatteignable par l'application : api/patient/seance.ts n'accepte que
    // des exercices de la séance validée, et aucun écran n'insère dans
    // exercices_realises. Mais le schéma l'admet (seance_patient_id nullable,
    // politique praticien_gere_exercices_realises en écriture, données
    // anciennes) : ici « Marche » (séance B, jamais validée) est rattaché à la
    // séance réalisée de la séance A.
    const base = baseAvecHistorique();
    base.tables.exercices_realises.push({ id: 'er-3', seance_patient_id: 'sp-1', exercice_id: 'e-b1', realise: true });
    const payload = payloadInchange();
    payload.seances = [payload.seances[0]];
    payload.planning = { lundi: 's-a' };

    const res = await enregistrerModificationProgramme(base.client, 'p1', payload, genererId);

    expect(res).toMatchObject({ ok: false, partiel: false });
    expect(res.ok === false && res.message).toContain('« Marche »');
    expect(base.journal).toEqual([]);
    expect(base.ids('programme_seances')).toEqual(['s-a', 's-b']);
    expect(base.ids('exercices_realises')).toEqual(['er-1', 'er-2', 'er-3']);
  });
});

describe('enregistrerModificationProgramme : erreurs', () => {
  it('signale l\'échec de la mise à jour du programme, sans rien écrire d\'autre', async () => {
    const base = baseAvecHistorique();
    base.panne('programmes', 'update');
    const res = await enregistrerModificationProgramme(base.client, 'p1', payloadInchange(), genererId);
    expect(res).toEqual({ ok: false, partiel: false, message: 'Erreur lors de la mise à jour' });
    expect(base.journal).toEqual([]);
  });

  it('signale l\'échec de la lecture des séances existantes, sans rien écrire', async () => {
    const base = baseAvecHistorique();
    base.panne('programme_seances', 'select');
    const res = await enregistrerModificationProgramme(base.client, 'p1', payloadInchange(), genererId);
    expect(res).toMatchObject({ ok: false, partiel: false });
    expect(base.journal).toEqual([]);
  });

  it.each([
    ['programme_seances', 'insert'],
    ['programme_exercices', 'insert'],
    ['programme_planning', 'insert'],
  ] as const)('signale l\'échec de %s (%s) et s\'arrête', async (table, op) => {
    const base = new FauxBase({ programmes: [{ id: 'p1' }] });
    base.panne(table, op);
    const payload: ProgrammeAEnregistrer = {
      nom: 'P', type: 'domicile',
      seances: [{ tempId: 'tmp-a', nom: 'A', exercices: [{ tempId: 'tmp-x', nom: 'X' }] }],
      planning: { lundi: 'tmp-a' },
    };
    const res = await enregistrerModificationProgramme(base.client, 'p1', payload, genererId);
    expect(res).toEqual({ ok: false, partiel: true, message: 'Erreur lors de la mise à jour' });
  });

  it('signale l\'échec de la suppression d\'un exercice retiré', async () => {
    // Cas d'un historique invisible à la lecture préalable (RLS, ou écrit
    // entre la lecture et la suppression) : la clé NO ACTION refuse, et
    // l'erreur n'est plus avalée.
    const base = baseAvecHistorique();
    const payload = payloadInchange();
    payload.seances[1].exercices = [];
    base.panne('programme_exercices', 'delete');
    const res = await enregistrerModificationProgramme(base.client, 'p1', payload, genererId);
    expect(res).toMatchObject({ ok: false, partiel: true });
  });

  it.each([
    ['programme_seances'],
    ['programme_exercices'],
  ] as const)('signale l\'échec de la mise à jour en place d\'un élément existant (%s)', async table => {
    const base = baseAvecHistorique();
    base.panne(table, 'update');
    const res = await enregistrerModificationProgramme(base.client, 'p1', payloadInchange(), genererId);
    expect(res).toEqual({ ok: false, partiel: true, message: 'Erreur lors de la mise à jour' });
    // L'arrêt a lieu avant toute suppression : l'historique est intact.
    expect(base.journal.filter(op => op.startsWith('delete'))).toEqual([]);
    expect(base.ids('seances_patient')).toEqual(['sp-1']);
  });
});
