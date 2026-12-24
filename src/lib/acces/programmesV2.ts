// Écritures des programmes V2 (programmes → programme_seances →
// programme_exercices, planning hebdomadaire dans programme_planning).
//
// Historique :
//   - lot Q-84b (PR #276, 2026-12) : plus de « tout supprimer puis tout
//     recréer ». seances_patient.seance_id → programme_seances est en ON DELETE
//     CASCADE : chaque modification effaçait les séances réalisées par le
//     bénéficiaire. Les éléments conservés gardent leur identifiant, seuls les
//     retirés sont supprimés, et jamais s'ils ont un historique ;
//   - lot Q-51 (2026-12-14) : ces règles passent dans la fonction SQL
//     enregistrer_programme (migration 20261214100000), en une transaction.
//     Elle ferme les deux faiblesses de la version en plusieurs requêtes : une
//     validation du bénéficiaire arrivée entre le contrôle d'historique et la
//     suppression (verrous FOR UPDATE), et un programme à moitié modifié après
//     une erreur en cours de route (il n'y a plus de statut « partiel »).
//
//   - 23/12/2026 (20261230100000) : retirer un élément déjà réalisé ne se refuse
//     plus. Il est archivé (retire_le) et son historique reste : sinon, un
//     exercice qui fait mal ne pouvait pas quitter le programme. Les lectures
//     filtrent retire_le ;
//   - 26/12/2026 : la création suit le même chemin (creer_programme, migration
//     20261226100000). Avant, une séance ou un exercice refusé était ignoré et
//     l'écran annonçait quand même « Programme créé ».
//
// Le client ne calcule plus ce qui est conservé ou retiré : la base le décide
// à partir des identifiants qu'elle connaît, sous verrou. Il envoie le
// formulaire tel quel ; `ref` est l'identifiant en base d'un élément existant
// (progV2ToWizard, ProgrammePage.tsx) ou un identifiant provisoire pour un ajout.
import type { TypeProgramme } from '../../types';
import type { PlanningSemaine } from '../planningSemaine';

interface ExerciceAEnregistrer {
  /** Identifiant en base pour un exercice existant (voir progV2ToWizard). */
  tempId?: string;
  nom: string;
  categorie?: string;
  description?: string;
  conseilSecurite?: string;
  series?: number;
  repetitions?: number;
  dureeSecondes?: number;
  charge?: string;
  recuperationSecondes?: number;
  exerciceId?: string;
  niveau?: '1' | '2' | '3';
}

interface SeanceAEnregistrer {
  tempId: string;
  nom: string;
  description?: string;
  exercices: ExerciceAEnregistrer[];
}

export interface ProgrammeAEnregistrer {
  nom: string;
  objectif?: string;
  objectifSeancesAutonomes?: number;
  messageMotivation?: string;
  type: TypeProgramme;
  seances: SeanceAEnregistrer[];
  planning: PlanningSemaine;
}

// Sous-ensemble du client Supabase utilisé ici. Le faux client des tests
// (fauxClientProgrammes.ts) l'implémente ; le client réel y est relayé dans
// useProgrammeV2.ts.
export interface ErreurRpc { message: string; code?: string }
export interface ReponseRpc { data: unknown; error: ErreurRpc | null }
export interface ClientProgrammes {
  rpc(fonction: string, args: Record<string, unknown>): PromiseLike<ReponseRpc>;
}

const MESSAGE_ERREUR_MISE_A_JOUR = 'Erreur lors de la mise à jour';

/** Refus métier d'enregistrer_programme (filet : historique invisible) : son
 *  message est rédigé pour le praticien. SQLSTATE restrict_violation. */
const CODE_REFUS_HISTORIQUE = '23001';

export type ResultatEnregistrement =
  | { ok: true }
  | { ok: false; message: string };

/** Contenu envoyé à enregistrer_programme : colonnes de la base, `null` pour
 *  un champ absent (comme les écritures colonne par colonne d'avant). */
function contenuPourLaBase(data: ProgrammeAEnregistrer) {
  return {
    nom: data.nom,
    objectif: data.objectif ?? null,
    objectif_seances_autonomes: data.objectifSeancesAutonomes ?? null,
    message_motivation: data.messageMotivation ?? null,
    type: data.type,
    seances: data.seances.map(s => ({
      ref: s.tempId,
      nom: s.nom,
      description: s.description ?? null,
      exercices: s.exercices.map(ex => ({
        ref: ex.tempId ?? null,
        nom: ex.nom,
        categorie: ex.categorie ?? null,
        description: ex.description ?? null,
        conseil_securite: ex.conseilSecurite ?? null,
        series: ex.series ?? null,
        repetitions: ex.repetitions ?? null,
        duree_secondes: ex.dureeSecondes ?? null,
        charge: ex.charge ?? null,
        recuperation_secondes: ex.recuperationSecondes ?? null,
        bibliotheque_id: ex.exerciceId ?? null,
        niveau: ex.niveau ?? null,
      })),
    })),
    planning: data.planning,
  };
}

export async function enregistrerModificationProgramme(
  client: ClientProgrammes,
  id: string,
  data: ProgrammeAEnregistrer,
): Promise<ResultatEnregistrement> {
  const { error } = await client.rpc('enregistrer_programme', {
    p_programme_id: id,
    p_contenu: contenuPourLaBase(data),
  });
  if (!error) return { ok: true };
  if (error.code === CODE_REFUS_HISTORIQUE) return { ok: false, message: error.message };
  console.error('Erreur update programme:', error);
  return { ok: false, message: MESSAGE_ERREUR_MISE_A_JOUR };
}

/** Crée le programme complet, ou rien. */
export async function creerProgramme(
  client: ClientProgrammes,
  participantId: string,
  data: ProgrammeAEnregistrer,
): Promise<boolean> {
  const { error } = await client.rpc('creer_programme', {
    p_participant_id: participantId,
    p_contenu: contenuPourLaBase(data),
  });
  if (error) console.error('Erreur création programme:', error);
  return !error;
}
