// Écritures des programmes V2 (programmes → programme_seances →
// programme_exercices, planning hebdomadaire dans programme_planning).
//
// Extrait de useProgrammeV2.updateProgramme (lot Q-84b, 2026-12) pour être
// testable avec un faux client : le client est passé en paramètre.
//
// Pourquoi plus de « tout supprimer puis tout recréer » (lot Q-84b) : dans le
// schéma, seances_patient.seance_id → programme_seances est en ON DELETE
// CASCADE (et exercices_realises suit seances_patient en cascade), alors que
// exercices_realises.exercice_id → programme_exercices est en NO ACTION. La
// suppression des exercices échouait donc en silence dès qu'un exercice avait
// été réalisé, puis la suppression des séances passait et effaçait par
// cascade les séances réalisées par le bénéficiaire, leurs exercices
// réalisés, et détachait ses retours de séance. Désormais :
//   - séances et exercices conservés sont mis à jour en place, par identifiant ;
//   - seuls les éléments retirés sont supprimés ;
//   - un élément retiré qui a un historique bloque l'enregistrement AVANT toute
//     écriture (aucune colonne d'archivage n'existe : le garder en silence
//     ferait diverger le programme de ce que le praticien a saisi, le
//     supprimer effacerait l'historique) ;
//   - chaque erreur arrête l'enregistrement et est renvoyée à l'appelant.
import type { JourProgramme, TypeProgramme } from '../../types';
import { planifierModification, type ElementExistant, type ExerciceExistant } from '../programmeModification';

export interface ExerciceAEnregistrer {
  /** Identifiant en base pour un exercice existant (voir progV2ToWizard). */
  tempId?: string;
  nom: string;
  categorie?: string;
  description?: string;
  conseilSecurite?: string;
  series?: number;
  repetitions?: number;
  dureeSecondes?: number;
}

export interface SeanceAEnregistrer {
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
  planning: Partial<Record<JourProgramme, string | null>>;
}

// Sous-ensemble du client Supabase réellement utilisé ici. Le faux client des
// tests (fauxClientProgrammes.ts) l'implémente directement ; le client réel y
// est relayé méthode par méthode, sans transtypage (useProgrammeV2.ts).
export interface ReponseRequete { data: unknown; error: unknown }
export interface RequeteFiltrable extends PromiseLike<ReponseRequete> {
  eq(colonne: string, valeur: string): RequeteFiltrable;
  in(colonne: string, valeurs: string[]): RequeteFiltrable;
}
export interface TableProgramme {
  select(colonnes: string): RequeteFiltrable;
  insert(ligne: Record<string, unknown>): PromiseLike<ReponseRequete>;
  update(valeurs: Record<string, unknown>): RequeteFiltrable;
  delete(): RequeteFiltrable;
}
export interface ClientProgrammes { from(table: string): TableProgramme }

const JOURS: JourProgramme[] = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

export const MESSAGE_ERREUR_MISE_A_JOUR = 'Erreur lors de la mise à jour';

/** `partiel` : des écritures ont eu lieu avant l'échec (l'appelant recharge). */
export type ResultatEnregistrement =
  | { ok: true }
  | { ok: false; partiel: boolean; message: string };

function colonnesExercice(ex: ExerciceAEnregistrer, ordre: number) {
  return {
    nom: ex.nom,
    categorie: ex.categorie ?? null, description: ex.description ?? null,
    conseil_securite: ex.conseilSecurite ?? null,
    series: ex.series ?? null, repetitions: ex.repetitions ?? null,
    duree_secondes: ex.dureeSecondes ?? null, ordre,
  };
}

export async function enregistrerModificationProgramme(
  client: ClientProgrammes,
  id: string,
  data: ProgrammeAEnregistrer,
  genererId: () => string,
): Promise<ResultatEnregistrement> {
  let partiel = false;
  const echec = (etape: string, error: unknown): ResultatEnregistrement => {
    console.error(`Erreur update programme (${etape}):`, error);
    return { ok: false, partiel, message: MESSAGE_ERREUR_MISE_A_JOUR };
  };

  // 1. État actuel et historique des éléments retirés : lectures seules.
  const { data: seancesLues, error: errSeances } = await client
    .from('programme_seances').select('id, nom').eq('programme_id', id);
  if (errSeances) return echec('lecture des séances', errSeances);
  const seancesExistantes = (seancesLues ?? []) as ElementExistant[];

  let exercicesExistants: ExerciceExistant[] = [];
  if (seancesExistantes.length > 0) {
    const { data: exLus, error: errEx } = await client
      .from('programme_exercices').select('id, seance_id, nom')
      .in('seance_id', seancesExistantes.map(s => s.id));
    if (errEx) return echec('lecture des exercices', errEx);
    exercicesExistants = (exLus ?? []) as ExerciceExistant[];
  }

  const plan = planifierModification(seancesExistantes, exercicesExistants, data.seances);

  if (plan.seancesRetirees.length > 0) {
    const { data: realisees, error } = await client
      .from('seances_patient').select('seance_id')
      .in('seance_id', plan.seancesRetirees.map(s => s.id));
    if (error) return echec('historique des séances', error);
    const avecHistorique = new Set(((realisees ?? []) as Array<{ seance_id: string }>).map(r => r.seance_id));
    const bloquante = plan.seancesRetirees.find(s => avecHistorique.has(s.id));
    if (bloquante) {
      return {
        ok: false, partiel: false,
        message: `La séance « ${bloquante.nom} » a déjà été réalisée par le bénéficiaire : elle ne peut pas être retirée du programme.`,
      };
    }
  }

  if (plan.exercicesRetires.length > 0) {
    const { data: realises, error } = await client
      .from('exercices_realises').select('exercice_id')
      .in('exercice_id', plan.exercicesRetires.map(e => e.id));
    if (error) return echec('historique des exercices', error);
    const avecHistorique = new Set(((realises ?? []) as Array<{ exercice_id: string }>).map(r => r.exercice_id));
    const bloquant = plan.exercicesRetires.find(e => avecHistorique.has(e.id));
    if (bloquant) {
      return {
        ok: false, partiel: false,
        message: `L'exercice « ${bloquant.nom} » a déjà été réalisé par le bénéficiaire : il ne peut pas être retiré du programme.`,
      };
    }
  }

  // 2. Infos du programme.
  const { error: progError } = await client.from('programmes').update({
    nom: data.nom,
    titre: data.nom,
    objectif: data.objectif ?? null,
    objectif_seances_autonomes: data.objectifSeancesAutonomes ?? null,
    message_motivation: data.messageMotivation ?? null,
    type: data.type,
  }).eq('id', id);
  if (progError) return echec('programme', progError);
  partiel = true;

  // 3. Séances et exercices : en place si conservés, insérés sinon.
  const tempIdToRealId: Record<string, string> = {};
  for (let i = 0; i < data.seances.length; i++) {
    const seance = data.seances[i];
    const colonnes = { nom: seance.nom, description: seance.description ?? null, ordre: i + 1 };
    let seanceId: string;
    if (plan.seancesConservees.has(seance.tempId)) {
      seanceId = seance.tempId;
      const { error } = await client.from('programme_seances').update(colonnes)
        .eq('id', seanceId).eq('programme_id', id);
      if (error) return echec('séance', error);
    } else {
      seanceId = genererId();
      const { error } = await client.from('programme_seances').insert({ id: seanceId, programme_id: id, ...colonnes });
      if (error) return echec('séance', error);
    }
    tempIdToRealId[seance.tempId] = seanceId;

    for (let j = 0; j < seance.exercices.length; j++) {
      const ex = seance.exercices[j];
      const colonnesEx = colonnesExercice(ex, j + 1);
      if (ex.tempId && plan.exercicesConserves.has(ex.tempId)) {
        const { error } = await client.from('programme_exercices').update(colonnesEx)
          .eq('id', ex.tempId).eq('seance_id', seanceId);
        if (error) return echec('exercice', error);
      } else {
        const { error } = await client.from('programme_exercices')
          .insert({ id: genererId(), seance_id: seanceId, ...colonnesEx });
        if (error) return echec('exercice', error);
      }
    }
  }

  // 4. Exercices retirés (sans historique, vérifié plus haut). Une clé
  //    NO ACTION refuse encore la suppression si un historique est apparu
  //    depuis la lecture : l'erreur est alors renvoyée, plus avalée.
  if (plan.exercicesRetires.length > 0) {
    const { error } = await client.from('programme_exercices').delete()
      .in('id', plan.exercicesRetires.map(e => e.id));
    if (error) return echec('suppression des exercices retirés', error);
  }

  // 5. Planning : aucune table ne le référence, il est recréé comme avant.
  const { error: errPlanning } = await client.from('programme_planning').delete().eq('programme_id', id);
  if (errPlanning) return echec('suppression du planning', errPlanning);
  for (const jour of JOURS) {
    const tempId = data.planning[jour];
    if (!tempId) continue;
    const seanceId = tempIdToRealId[tempId];
    if (!seanceId) continue;
    const { error } = await client.from('programme_planning').insert({
      id: genererId(), programme_id: id, seance_id: seanceId, jour,
    });
    if (error) return echec('planning', error);
  }

  // 6. Séances retirées (sans historique, vérifié plus haut), en dernier :
  //    leurs exercices sont déjà partis, la cascade ne touche plus rien.
  if (plan.seancesRetirees.length > 0) {
    const { error } = await client.from('programme_seances').delete()
      .in('id', plan.seancesRetirees.map(s => s.id)).eq('programme_id', id);
    if (error) return echec('suppression des séances retirées', error);
  }

  return { ok: true };
}
