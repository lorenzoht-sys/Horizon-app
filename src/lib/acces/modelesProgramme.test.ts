import { describe, expect, it, vi } from 'vitest';
import { enregistrerModele, type ClientModeles, type ModeleAEnregistrer } from './modelesProgramme';

// Les règles d'écriture (transaction, propriétaire, planning) sont dans la fonction SQL enregistrer_modele et
// testées contre une vraie base (tests/db/modele-enregistrement.spec.ts). Ici : ce que le client envoie et
// comment il lit la réponse.

function fauxClient(reponse: { data: unknown; error: { message: string; code?: string } | null }) {
  const appels: Array<{ fonction: string; args: Record<string, unknown> }> = [];
  const client: ClientModeles = {
    rpc: (fonction, args) => {
      appels.push({ fonction, args: JSON.parse(JSON.stringify(args)) as Record<string, unknown> });
      return Promise.resolve(reponse);
    },
  };
  return { client, appels };
}

const modele: ModeleAEnregistrer = {
  nom: 'Équilibre',
  type: 'domicile',
  objectifSeancesAutonomes: 3,
  seances: [
    { tempId: 'seance-1', nom: 'Séance 1', exercices: [{ nom: 'Squat', series: 3, repetitions: 10 }] },
    { tempId: 'seance-2', nom: 'Séance 2', description: 'Calme', exercices: [{ nom: 'Marche', dureeSecondes: 600, categorie: 'Endurance' }] },
  ],
  planning: { lundi: 'seance-1', jeudi: 'seance-2', mardi: null },
};

const SANS_REGLAGE = { charge: null, recuperation_secondes: null, bibliotheque_id: null, niveau: null };

describe('enregistrerModele', () => {
  it('envoie un seul appel à enregistrer_modele, champs absents à null', async () => {
    const { client, appels } = fauxClient({ data: 'id-cree', error: null });
    await enregistrerModele(client, null, modele);
    expect(appels).toEqual([{
      fonction: 'enregistrer_modele',
      args: {
        p_modele_id: null,
        p_contenu: {
          nom: 'Équilibre', objectif: null, objectif_seances_autonomes: 3, message_motivation: null, type: 'domicile',
          seances: [
            { ref: 'seance-1', nom: 'Séance 1', description: null, exercices: [
              { nom: 'Squat', categorie: null, description: null, conseil_securite: null, series: 3, repetitions: 10, duree_secondes: null, ...SANS_REGLAGE },
            ] },
            { ref: 'seance-2', nom: 'Séance 2', description: 'Calme', exercices: [
              { nom: 'Marche', categorie: 'Endurance', description: null, conseil_securite: null, series: null, repetitions: null, duree_secondes: 600, ...SANS_REGLAGE },
            ] },
          ],
          planning: { lundi: 'seance-1', jeudi: 'seance-2', mardi: null },
        },
      },
    }]);
  });

  it('création : renvoie l\'identifiant donné par la base', async () => {
    const { client } = fauxClient({ data: 'id-cree', error: null });
    expect(await enregistrerModele(client, null, modele)).toBe('id-cree');
  });

  it('modification : transmet l\'identifiant du modèle et renvoie celui de la base', async () => {
    const { client, appels } = fauxClient({ data: 'id-existant', error: null });
    expect(await enregistrerModele(client, 'id-existant', modele)).toBe('id-existant');
    expect(appels[0].args.p_modele_id).toBe('id-existant');
  });

  it('refus de la base : null (rien n\'a été écrit)', async () => {
    const erreur = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { client } = fauxClient({ data: null, error: { message: 'Modèle introuvable', code: 'P0002' } });
    expect(await enregistrerModele(client, 'autre', modele)).toBeNull();
    expect(erreur).toHaveBeenCalled();
    erreur.mockRestore();
  });

  it('réponse sans identifiant : null plutôt qu\'un faux succès', async () => {
    const { client } = fauxClient({ data: null, error: null });
    expect(await enregistrerModele(client, null, modele)).toBeNull();
  });
});
