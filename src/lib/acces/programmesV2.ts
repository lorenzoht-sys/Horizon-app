// Écritures des programmes V2 (programmes → programme_seances →
// programme_exercices, planning hebdomadaire dans programme_planning).
//
// Extrait de useProgrammeV2.updateProgramme (lot Q-84b, 2026-12) pour être
// testable avec un faux client : le client est passé en paramètre.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { JourProgramme, TypeProgramme } from '../../types';

export interface ExerciceAEnregistrer {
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

const JOURS: JourProgramme[] = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

export async function enregistrerModificationProgramme(
  client: SupabaseClient,
  id: string,
  data: ProgrammeAEnregistrer,
  genererId: () => string,
): Promise<boolean> {
  // 1. Mettre à jour les infos du programme
  const { error: progError } = await client.from('programmes').update({
    nom: data.nom,
    titre: data.nom,
    objectif: data.objectif ?? null,
    objectif_seances_autonomes: data.objectifSeancesAutonomes ?? null,
    message_motivation: data.messageMotivation ?? null,
    type: data.type,
  }).eq('id', id);
  if (progError) { console.error('Erreur update programme:', progError); return false; }

  // 2. Récupérer les IDs des séances existantes pour supprimer leurs exercices
  const { data: existingSeances } = await client
    .from('programme_seances').select('id').eq('programme_id', id);
  if (existingSeances && existingSeances.length > 0) {
    await client.from('programme_exercices')
      .delete().in('seance_id', existingSeances.map((s: { id: string }) => s.id));
  }

  // 3. Supprimer planning et séances existants
  await client.from('programme_planning').delete().eq('programme_id', id);
  await client.from('programme_seances').delete().eq('programme_id', id);

  // 4. Re-créer séances + exercices
  const tempIdToRealId: Record<string, string> = {};
  for (let i = 0; i < data.seances.length; i++) {
    const seance = data.seances[i];
    const seanceId = genererId();
    tempIdToRealId[seance.tempId] = seanceId;

    await client.from('programme_seances').insert({
      id: seanceId, programme_id: id, nom: seance.nom,
      description: seance.description ?? null, ordre: i + 1,
    });

    for (let j = 0; j < seance.exercices.length; j++) {
      const ex = seance.exercices[j];
      await client.from('programme_exercices').insert({
        id: genererId(), seance_id: seanceId, nom: ex.nom,
        categorie: ex.categorie ?? null, description: ex.description ?? null,
        conseil_securite: ex.conseilSecurite ?? null,
        series: ex.series ?? null, repetitions: ex.repetitions ?? null,
        duree_secondes: ex.dureeSecondes ?? null, ordre: j + 1,
      });
    }
  }

  // 5. Re-créer le planning
  for (const jour of JOURS) {
    const tempId = data.planning[jour];
    if (!tempId) continue;
    const seanceId = tempIdToRealId[tempId];
    if (!seanceId) continue;
    await client.from('programme_planning').insert({
      id: genererId(), programme_id: id, seance_id: seanceId, jour,
    });
  }

  return true;
}
