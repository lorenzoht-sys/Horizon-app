import { lireProgrammesActifs, lireSeancesProgramme, lireExercicesProgramme, lirePlanningProgramme } from '../../lib/acces/assistant';
import { formatExerciceLigne, type ProgrammeResume } from '../../utils/assistantContexte';

/** Charge les programmes actifs d'un patient directement depuis Supabase (requête
 *  scopée, pas de hook réactif) — un hook keyed sur le patient sélectionné
 *  introduirait un risque de lire les données de l'ancien patient au moment
 *  où runAction() construit le prompt juste après la sélection. */
export async function chargerProgrammeActif(patientId: string): Promise<ProgrammeResume | null> {
  const { data: progRows } = await lireProgrammesActifs(patientId);
  const resumes = await Promise.all(((progRows ?? []) as Record<string, unknown>[]).map(resumerProgramme));
  if (resumes.length <= 1) return resumes[0] ?? null;
  // Plusieurs programmes (23/12/2026) : avant, un seul était lu, au hasard. Chaque exercice garde le nom du sien.
  const joindre = (valeurs: (string | null)[]) => valeurs.filter(Boolean).join(' ; ') || null;
  return {
    titre: resumes.map(r => r.titre).join(' + '),
    objectif: joindre(resumes.map(r => r.objectif)),
    messageMotivation: joindre(resumes.map(r => r.messageMotivation)),
    lignesExercices: resumes.flatMap(r => r.lignesExercices.map(l => `[${r.titre}] ${l}`)),
  };
}

async function resumerProgramme(row: Record<string, unknown>): Promise<ProgrammeResume> {
  const { data: seanceRows } = await lireSeancesProgramme(row.id);
  const seances = (seanceRows ?? []) as { id: string }[];
  const [exRes, planRes] = await Promise.all([
    seances.length > 0
      ? lireExercicesProgramme(seances.map(s => s.id))
      : Promise.resolve({ data: [] as Record<string, unknown>[] }),
    lirePlanningProgramme(row.id),
  ]);
  const exRows = (exRes.data ?? []) as Record<string, unknown>[];
  const planRows = (planRes.data ?? []) as Record<string, unknown>[];

  const lignes = seances.flatMap(s => {
    const jours = planRows.filter(p => p.seance_id === s.id).map(p => p.jour as string);
    return exRows
      .filter(e => e.seance_id === s.id)
      .map(e => formatExerciceLigne(
        { nom: (e.nom as string) ?? '', series: (e.series as number) ?? undefined, repetitions: (e.repetitions as number) ?? undefined, dureeSecondes: (e.duree_secondes as number) ?? undefined, charge: (e.charge as string) ?? undefined, recuperationSecondes: (e.recuperation_secondes as number) ?? undefined },
        jours,
      ));
  });
  return {
    titre: (row.nom as string) || (row.titre as string) || 'Programme',
    objectif: (row.objectif as string) || null,
    messageMotivation: (row.message_motivation as string) || null,
    lignesExercices: lignes,
  };
}
