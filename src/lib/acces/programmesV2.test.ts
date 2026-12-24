// Enregistrement d'un programme modifié, côté client (lot Q-51, 2026-12-14).
//
// Les règles métier (identifiants conservés, refus de retirer une séance ou un
// exercice déjà réalisé, verrous, transaction) sont dans la fonction SQL
// enregistrer_programme et testées sur une vraie base locale
// (tests/db/programme-enregistrement.spec.ts). Ici : ce que le client envoie,
// et comment il traduit la réponse pour l'écran (mêmes messages qu'avant).
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { FauxClientRpc } from './fauxClientProgrammes';
import { creerProgramme, enregistrerModificationProgramme, type ProgrammeAEnregistrer } from './programmesV2';

/** Payload tel que ProgrammePage le construit depuis le programme chargé
 *  (progV2ToWizard : tempId = identifiant en base), plus un ajout. */
function payload(): ProgrammeAEnregistrer {
  return {
    nom: 'Programme',
    objectif: 'Marcher',
    type: 'domicile',
    seances: [
      { tempId: 's-a', nom: 'Séance A', exercices: [
        { tempId: 'e-a1', nom: 'Squat', series: 3, repetitions: 10 },
        { tempId: 'tmp-y', nom: 'Pont', conseilSecurite: 'Dos à plat' },
      ] },
      { tempId: 'tmp-c', nom: 'Séance C', description: 'Nouvelle', exercices: [{ nom: 'Marche', dureeSecondes: 600 }] },
    ],
    planning: { lundi: 's-a', jeudi: 'tmp-c', vendredi: null },
  };
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

const SANS_REGLAGE = { charge: null, recuperation_secondes: null, bibliotheque_id: null, niveau: null };

describe('enregistrerModificationProgramme : un seul appel à enregistrer_programme', () => {
  it('envoie tout le formulaire en un appel, en colonnes de la base, null pour un champ absent', async () => {
    const client = new FauxClientRpc();

    const res = await enregistrerModificationProgramme(client, 'p1', payload());

    expect(res).toEqual({ ok: true });
    expect(client.appels).toEqual([{
      fonction: 'enregistrer_programme',
      args: {
        p_programme_id: 'p1',
        p_contenu: {
          nom: 'Programme',
          objectif: 'Marcher',
          objectif_seances_autonomes: null,
          message_motivation: null,
          type: 'domicile',
          seances: [
            { ref: 's-a', nom: 'Séance A', description: null, exercices: [
              { ref: 'e-a1', nom: 'Squat', categorie: null, description: null, conseil_securite: null, series: 3, repetitions: 10, duree_secondes: null, ...SANS_REGLAGE },
              { ref: 'tmp-y', nom: 'Pont', categorie: null, description: null, conseil_securite: 'Dos à plat', series: null, repetitions: null, duree_secondes: null, ...SANS_REGLAGE },
            ] },
            { ref: 'tmp-c', nom: 'Séance C', description: 'Nouvelle', exercices: [
              { ref: null, nom: 'Marche', categorie: null, description: null, conseil_securite: null, series: null, repetitions: null, duree_secondes: 600, ...SANS_REGLAGE },
            ] },
          ],
          planning: { lundi: 's-a', jeudi: 'tmp-c', vendredi: null },
        },
      },
    }]);
  });
});

describe('enregistrerModificationProgramme : traduction des refus et erreurs', () => {
  it('affiche tel quel le refus de retirer un élément déjà réalisé (restrict_violation)', async () => {
    const message = 'La séance « Séance A » a déjà été réalisée par le bénéficiaire : elle ne peut pas être retirée du programme.';
    const client = new FauxClientRpc({ code: '23001', message });

    const res = await enregistrerModificationProgramme(client, 'p1', payload());

    expect(res).toEqual({ ok: false, message });
    expect(console.error).not.toHaveBeenCalled();
  });

  it.each([
    ['programme introuvable (autre praticien)', { code: 'P0002', message: 'Programme introuvable' }],
    ['contrainte de la base', { code: '23502', message: 'null value in column "nom"' }],
    ['réseau', { message: 'TypeError: Failed to fetch' }],
  ])('garde le message générique pour toute autre erreur : %s', async (_cas, erreur) => {
    const client = new FauxClientRpc(erreur);

    const res = await enregistrerModificationProgramme(client, 'p1', payload());

    // Plus de champ `partiel` : la fonction est transactionnelle, un échec ne
    // laisse aucune écriture.
    expect(res).toEqual({ ok: false, message: 'Erreur lors de la mise à jour' });
    expect(console.error).toHaveBeenCalledOnce();
  });
});

describe('creerProgramme : tout ou rien', () => {
  it('un seul appel à creer_programme, avec le même contenu que la modification', async () => {
    const creation = new FauxClientRpc();
    const modification = new FauxClientRpc();
    expect(await creerProgramme(creation, 'benef-1', payload())).toBe(true);
    await enregistrerModificationProgramme(modification, 'p1', payload());
    expect(creation.appels).toHaveLength(1);
    expect(creation.appels[0].fonction).toBe('creer_programme');
    expect(creation.appels[0].args).toEqual({
      p_participant_id: 'benef-1', p_contenu: modification.appels[0].args.p_contenu,
    });
  });

  it('une erreur n\'est jamais annoncée comme un succès', async () => {
    const client = { rpc: async () => ({ data: null, error: { message: 'panne', code: '57014' } }) };
    expect(await creerProgramme(client, 'benef-1', payload())).toBe(false);
  });
});
