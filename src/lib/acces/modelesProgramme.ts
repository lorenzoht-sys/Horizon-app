// Écritures des modèles de programme : une ligne de programmes_modeles, séances, exercices et planning dans
// sa colonne `contenu` (depuis le 2026-12-22 ; quatre tables avant).
//
// Historique : jusqu'au lot Q-51 (second volet, 2026-12-16), useProgrammesModeles.ts écrivait un modèle par
// une suite de requêtes. La modification supprimait toutes les séances puis les réinsérait une par une sans
// vérifier les erreurs : une coupure en cours de route laissait un modèle vidé, et l'écran annonçait quand
// même « Modèle mis à jour ! ». Création et modification passent désormais par la fonction SQL
// enregistrer_modele (migration 20261216100000), en une transaction : tout est écrit, ou rien.
import type { TypeProgramme } from '../../types';
import type { PlanningSemaine } from '../planningSemaine';

export interface ModeleAEnregistrer {
  nom: string;
  objectif?: string;
  objectifSeancesAutonomes?: number;
  messageMotivation?: string;
  type: TypeProgramme;
  seances: Array<{
    /** Référence de la séance dans le formulaire ; le planning la désigne par elle. */
    tempId: string;
    nom: string;
    description?: string;
    exercices: Array<{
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
    }>;
  }>;
  planning: PlanningSemaine;
}

// Sous-ensemble du client Supabase utilisé ici (le client réel est relayé dans useProgrammesModeles.ts).
export interface ClientModeles {
  rpc(fonction: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>;
}

/** Contenu envoyé à enregistrer_modele : colonnes de la base, `null` pour un champ absent (comme les
 *  écritures colonne par colonne d'avant). */
function contenuModelePourLaBase(data: ModeleAEnregistrer) {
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

/**
 * Crée (`id` null) ou modifie un modèle. Renvoie son identifiant, ou null si la base a refusé : dans ce cas
 * rien n'a été écrit (transaction annulée).
 */
export async function enregistrerModele(
  client: ClientModeles,
  id: string | null,
  data: ModeleAEnregistrer,
): Promise<string | null> {
  const { data: modeleId, error } = await client.rpc('enregistrer_modele', {
    p_modele_id: id,
    p_contenu: contenuModelePourLaBase(data),
  });
  if (error) {
    console.error(id ? 'Erreur update modèle:' : 'Erreur création modèle:', error);
    return null;
  }
  return typeof modeleId === 'string' ? modeleId : null;
}
