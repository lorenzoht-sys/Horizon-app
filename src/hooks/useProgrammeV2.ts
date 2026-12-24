import { seanceFaite } from '../lib/raisonsPatient';
import { useState, useEffect, useCallback } from 'react';
import { toast } from 'sonner';
import { supabase } from '../lib/supabase';
import { erreurEcriture } from '../lib/ecritureCiblee';
import {
  creerProgramme, enregistrerModificationProgramme, type ClientProgrammes, type ProgrammeAEnregistrer, type ResultatEnregistrement,
} from '../lib/acces/programmesV2';
import type {
  ProgrammeV2, ProgrammeSeanceV2, ProgrammeExerciceV2,
  ProgrammePlanningV2, TypeProgramme, JourProgramme,
} from '../types';

// ── Mappers DB → TS ──────────────────────────────────────────────────────────

function rowToExercice(row: Record<string, unknown>): ProgrammeExerciceV2 {
  return {
    id: row.id as string,
    seanceId: row.seance_id as string,
    nom: (row.nom as string) ?? '',
    categorie: (row.categorie as string | null) ?? undefined,
    description: (row.description as string | null) ?? undefined,
    conseilSecurite: (row.conseil_securite as string | null) ?? undefined,
    series: (row.series as number | null) ?? undefined,
    repetitions: (row.repetitions as number | null) ?? undefined,
    dureeSecondes: (row.duree_secondes as number | null) ?? undefined,
    charge: (row.charge as string | null) ?? undefined,
    recuperationSecondes: (row.recuperation_secondes as number | null) ?? undefined,
    exerciceId: (row.bibliotheque_id as string | null) ?? undefined,
    niveau: (row.niveau as '1' | '2' | '3' | null) ?? undefined,
    ordre: (row.ordre as number) ?? 0,
  };
}

function rowToSeance(row: Record<string, unknown>, exercices: ProgrammeExerciceV2[]): ProgrammeSeanceV2 {
  return {
    id: row.id as string,
    programmeId: row.programme_id as string,
    nom: (row.nom as string) ?? '',
    description: (row.description as string | null) ?? undefined,
    ordre: (row.ordre as number) ?? 0,
    exercices,
  };
}

function rowToPlanning(row: Record<string, unknown>): ProgrammePlanningV2 {
  return {
    id: row.id as string,
    programmeId: row.programme_id as string,
    seanceId: row.seance_id as string,
    jour: row.jour as JourProgramme,
  };
}

function rowToProgrammeV2(
  row: Record<string, unknown>,
  seances: ProgrammeSeanceV2[],
  planning: ProgrammePlanningV2[],
): ProgrammeV2 {
  return {
    id: row.id as string,
    participantId: row.participant_id as string,
    nom: (row.nom as string | null) ?? (row.titre as string | null) ?? '',
    objectif: (row.objectif as string | null) ?? undefined,
    messageMotivation: (row.message_motivation as string | null) ?? undefined,
    type: ((row.type as TypeProgramme | null) ?? 'domicile') as TypeProgramme,
    actif: (row.actif as boolean) ?? true,
    createdAt: (row.created_at as string | null) ?? (row.date_creation as string | null) ?? '',
    seances,
    planning,
    objectifSeancesAutonomes: (row.objectif_seances_autonomes as number | null) ?? undefined,
  };
}

// Le client réel, vu par l'interface minimale de l'enregistrement. Relayé
// plutôt qu'annoté (`const c: ClientProgrammes = supabase`) : comparer les
// signatures génériques de postgrest-js fait échouer tsc (TS2589).
const clientProgrammes: ClientProgrammes = {
  rpc: async (fonction, args) => {
    const { data, error } = await supabase.rpc(fonction, args);
    return { data, error };
  },
};

// ── Hook ─────────────────────────────────────────────────────────────────────

interface SeancesAutonomesStats {
  count: number;
  dates: string[];
}

export function useProgrammeV2(participantId: string) {
  const [programmes, setProgrammes] = useState<ProgrammeV2[]>([]);
  const [loading, setLoading] = useState(true);
  const [seancesAutonomesStats, setSeancesAutonomesStats] = useState<Record<string, SeancesAutonomesStats>>({});

  const [erreurLecture, setErreurLecture] = useState(false);

  const load = useCallback(async () => {
    if (!participantId) { setLoading(false); return; }
    setLoading(true);

    // Une lecture ratée ne doit jamais ressembler à « aucun programme » ni à un programme vide : le
    // praticien le recréerait, ou l'enregistrerait sans ses séances. On garde ce qui est affiché.
    const lectureRatee = (erreur: { message: string }) => {
      console.error('Erreur chargement programmes:', erreur.message);
      toast.error('Les programmes n’ont pas pu être chargés. Vérifiez votre connexion et rechargez la page.', { id: 'programmes-lecture' });
      setErreurLecture(true);
      setLoading(false);
    };

    const { data: progRows, error: erreurProgrammes } = await supabase
      .from('programmes')
      .select('*')
      .eq('participant_id', participantId)
      .order('created_at', { ascending: false });

    if (erreurProgrammes) { lectureRatee(erreurProgrammes); return; }
    setErreurLecture(false);
    if (progRows.length === 0) { setProgrammes([]); setSeancesAutonomesStats({}); setLoading(false); return; }

    // Load seances + planning for all programmes in parallel
    const [seancesRes, planningRes] = await Promise.all([
      supabase.from('programme_seances').select('*').in('programme_id', progRows.map(p => p.id)).is('retire_le', null).order('ordre'),
      supabase.from('programme_planning').select('*').in('programme_id', progRows.map(p => p.id)).order('ordre'),
    ]);

    const erreurContenu = seancesRes.error ?? planningRes.error;
    if (erreurContenu) { lectureRatee(erreurContenu); return; }

    const allSeanceRows = (seancesRes.data ?? []) as Record<string, unknown>[];
    const allPlanningRows = (planningRes.data ?? []) as Record<string, unknown>[];

    // Load exercices for all seances in parallel
    let allExerciceRows: Record<string, unknown>[] = [];
    if (allSeanceRows.length > 0) {
      const { data: exRows, error: erreurExercices } = await supabase
        .from('programme_exercices')
        .select('*')
        .in('seance_id', allSeanceRows.map(s => s.id as string))
        .is('retire_le', null)
        .order('ordre');
      if (erreurExercices) { lectureRatee(erreurExercices); return; }
      allExerciceRows = (exRows ?? []) as Record<string, unknown>[];
    }

    // Assemble full programmes
    const fullProgs = progRows.map(progRow => {
      const seanceRows = allSeanceRows.filter(s => s.programme_id === progRow.id);
      const planningRows = allPlanningRows.filter(p => p.programme_id === progRow.id);

      const seances = seanceRows.map(seanceRow => {
        const exerciceRows = allExerciceRows.filter(e => e.seance_id === seanceRow.id);
        const exercices = exerciceRows.map(rowToExercice);
        return rowToSeance(seanceRow, exercices);
      });

      const planning = planningRows.map(rowToPlanning);

      return rowToProgrammeV2(progRow as Record<string, unknown>, seances, planning);
    });

    setProgrammes(fullProgs);

    // Assiduité autonome : décompte + dates de validation par programme,
    // pour la progression "X / objectif" côté praticien.
    const { data: spRows } = await supabase
      .from('seances_patient')
      .select('programme_id, date_seance, statut')
      .in('programme_id', progRows.map(p => p.id))
      .order('date_seance', { ascending: false });

    const stats: Record<string, SeancesAutonomesStats> = {};
    for (const row of ((spRows ?? []) as { programme_id: string; date_seance: string; statut: string | null }[]).filter(seanceFaite)) {
      const entry = stats[row.programme_id] ?? { count: 0, dates: [] };
      entry.count += 1;
      if (entry.dates.length < 8) entry.dates.push(row.date_seance);
      stats[row.programme_id] = entry;
    }
    setSeancesAutonomesStats(stats);

    setLoading(false);
  }, [participantId]);

  useEffect(() => { void load(); }, [load]);

  // ── Create ──────────────────────────────────────────────────────────────────

  const createProgramme = useCallback(async (data: ProgrammeAEnregistrer): Promise<boolean> => {
    if (!await creerProgramme(clientProgrammes, participantId, data)) return false;
    await load();
    return true;
  }, [participantId, load]);

  // ── Update ───────────────────────────────────────────────────────────────────

  const updateProgramme = useCallback(async (
    id: string,
    data: ProgrammeAEnregistrer,
  ): Promise<ResultatEnregistrement> => {
    const resultat = await enregistrerModificationProgramme(clientProgrammes, id, data);
    // Transactionnel depuis le lot Q-51 : un échec n'a rien écrit, la liste
    // affichée reste celle de la base.
    if (resultat.ok) await load();
    return resultat;
  }, [load]);

  // ── Toggle actif ─────────────────────────────────────────────────────────────

  const toggleActif = useCallback(async (id: string, actif: boolean) => {
    const error = erreurEcriture(await supabase.from('programmes').update({ actif }).eq('id', id).select('id'));
    if (error) {
      console.error('Erreur activation programme:', error);
      toast.error('Le programme n’a pas pu être modifié. Réessayez.');
      return;
    }
    setProgrammes(prev => prev.map(p => p.id === id ? { ...p, actif } : p));
  }, []);

  // ── Delete ───────────────────────────────────────────────────────────────────

  /** Vrai si le programme a été supprimé (séances, planning et exercices suivent en cascade). */
  const deleteProgrammeV2 = useCallback(async (id: string): Promise<boolean> => {
    const error = erreurEcriture(await supabase.from('programmes').delete().eq('id', id).select('id'));
    if (error) {
      console.error('Erreur suppression programme:', error);
      toast.error('Le programme n’a pas pu être supprimé. Réessayez.');
      return false;
    }
    setProgrammes(prev => prev.filter(p => p.id !== id));
    return true;
  }, []);

  // ── Helpers ──────────────────────────────────────────────────────────────────

  function getSeancesAujourdHui(prog: ProgrammeV2): ProgrammeSeanceV2[] {
    const todayFR = new Date().toLocaleDateString('fr-FR', { weekday: 'long' }).toLowerCase() as JourProgramme;
    const seanceIds = prog.planning.filter(p => p.jour === todayFR).map(p => p.seanceId);
    return prog.seances.filter(s => seanceIds.includes(s.id));
  }

  function getJoursSemaine(prog: ProgrammeV2): JourProgramme[] {
    const jours = new Set(prog.planning.map(p => p.jour));
    const ordre: JourProgramme[] = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
    return ordre.filter(j => jours.has(j));
  }

  function countExercices(prog: ProgrammeV2): number {
    const seanceIds = new Set(prog.planning.map(p => p.seanceId));
    const seances = prog.seances.filter(s => seanceIds.has(s.id));
    return seances.length > 0 ? Math.max(...seances.map(s => s.exercices.length)) : 0;
  }

  return {
    programmes,
    loading,
    /** La dernière lecture a échoué : ne pas annoncer « aucun programme ». */
    erreurLecture,
    seancesAutonomesStats,
    createProgramme,
    updateProgramme,
    toggleActif,
    deleteProgrammeV2,
    reload: load,
    getSeancesAujourdHui,
    getJoursSemaine,
    countExercices,
  };
}
