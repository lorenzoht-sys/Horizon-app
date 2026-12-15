import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import { enregistrerModele, type ClientModeles, type ModeleAEnregistrer } from '../lib/acces/modelesProgramme';
import type {
  ProgrammeModele, ModeleSeance, ModeleExercice,
  ModelePlanning, TypeProgramme, JourProgramme,
} from '../types';

// ── Mappers DB → TS ──────────────────────────────────────────────────────────

function rowToModeleExercice(row: Record<string, unknown>): ModeleExercice {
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
    ordre: (row.ordre as number) ?? 0,
  };
}

function rowToModeleSeance(row: Record<string, unknown>, exercices: ModeleExercice[]): ModeleSeance {
  return {
    id: row.id as string,
    modeleId: row.modele_id as string,
    nom: (row.nom as string) ?? '',
    description: (row.description as string | null) ?? undefined,
    ordre: (row.ordre as number) ?? 0,
    exercices,
  };
}

function rowToModelePlanning(row: Record<string, unknown>): ModelePlanning {
  return {
    id: row.id as string,
    modeleId: row.modele_id as string,
    seanceId: row.seance_id as string,
    jour: row.jour as JourProgramme,
  };
}

function rowToProgrammeModele(
  row: Record<string, unknown>,
  seances: ModeleSeance[],
  planning: ModelePlanning[],
): ProgrammeModele {
  return {
    id: row.id as string,
    nom: (row.nom as string) ?? '',
    objectif: (row.objectif as string | null) ?? undefined,
    messageMotivation: (row.message_motivation as string | null) ?? undefined,
    type: ((row.type as TypeProgramme | null) ?? 'domicile') as TypeProgramme,
    createdAt: (row.created_at as string | null) ?? '',
    seances,
    planning,
    objectifSeancesAutonomes: (row.objectif_seances_autonomes as number | null) ?? undefined,
  };
}

// ── Hook ─────────────────────────────────────────────────────────────────────

/** Données du formulaire de modèle (ModelesProgrammePage, AppliquerModeleModal). */
export type ProgrammeModeleFormData = ModeleAEnregistrer;

// Relais du client réel vers l'interface minimale de modelesProgramme.ts.
const clientModeles: ClientModeles = {
  rpc: async (fonction, args) => {
    const { data, error } = await supabase.rpc(fonction, args);
    return { data, error };
  },
};

export function useProgrammesModeles() {
  const [modeles, setModeles] = useState<ProgrammeModele[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);

    // RLS scope déjà à praticien_id = auth.uid(), pas de filtre applicatif nécessaire.
    const { data: modeleRows } = await supabase
      .from('programmes_modeles')
      .select('*')
      .order('created_at', { ascending: false });

    if (!modeleRows || modeleRows.length === 0) { setModeles([]); setLoading(false); return; }

    const [seancesRes, planningRes] = await Promise.all([
      supabase.from('programme_modele_seances').select('*').in('modele_id', modeleRows.map(m => m.id)).order('ordre'),
      supabase.from('programme_modele_planning').select('*').in('modele_id', modeleRows.map(m => m.id)),
    ]);

    const allSeanceRows = (seancesRes.data ?? []) as Record<string, unknown>[];
    const allPlanningRows = (planningRes.data ?? []) as Record<string, unknown>[];

    let allExerciceRows: Record<string, unknown>[] = [];
    if (allSeanceRows.length > 0) {
      const { data: exRows } = await supabase
        .from('programme_modele_exercices')
        .select('*')
        .in('seance_id', allSeanceRows.map(s => s.id as string))
        .order('ordre');
      allExerciceRows = (exRows ?? []) as Record<string, unknown>[];
    }

    const full = modeleRows.map(modeleRow => {
      const seanceRows = allSeanceRows.filter(s => s.modele_id === modeleRow.id);
      const planningRows = allPlanningRows.filter(p => p.modele_id === modeleRow.id);

      const seances = seanceRows.map(seanceRow => {
        const exerciceRows = allExerciceRows.filter(e => e.seance_id === seanceRow.id);
        const exercices = exerciceRows.map(rowToModeleExercice);
        return rowToModeleSeance(seanceRow, exercices);
      });

      const planning = planningRows.map(rowToModelePlanning);

      return rowToProgrammeModele(modeleRow as Record<string, unknown>, seances, planning);
    });

    setModeles(full);
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  // ── Create / Update ─────────────────────────────────────────────────────────
  // Une seule fonction SQL, une transaction (lot Q-51, second volet) : le modèle est écrit en entier ou pas
  // du tout. Avant, une erreur en cours de route laissait un modèle vidé ou incomplet.

  // Renvoie l'identifiant du modèle créé, ou null en cas d'échec (rien n'est créé).
  const createModele = useCallback(async (data: ProgrammeModeleFormData): Promise<string | null> => {
    const modeleId = await enregistrerModele(clientModeles, null, data);
    await load();
    return modeleId;
  }, [load]);

  // Renvoie false en cas d'échec : le modèle est alors inchangé.
  const updateModele = useCallback(async (id: string, data: ProgrammeModeleFormData): Promise<boolean> => {
    const modeleId = await enregistrerModele(clientModeles, id, data);
    await load();
    return modeleId !== null;
  }, [load]);

  // ── Delete ───────────────────────────────────────────────────────────────────

  const deleteModele = useCallback(async (id: string) => {
    // Cascade gère seances, planning, exercices.
    await supabase.from('programmes_modeles').delete().eq('id', id);
    setModeles(prev => prev.filter(m => m.id !== id));
  }, []);

  // ── Appliquer à un bénéficiaire ────────────────────────────────────────────
  // Un seul appel réseau : toute la copie en profondeur se fait dans la
  // fonction Postgres dupliquer_programme_modele (transaction unique).

  const appliquerModele = useCallback(async (modeleId: string, participantId: string): Promise<string | null> => {
    const { data, error } = await supabase.rpc('dupliquer_programme_modele', {
      p_modele_id: modeleId,
      p_participant_id: participantId,
    });
    if (error) { console.error('Erreur application du modèle:', error); return null; }
    return (data as string) ?? null;
  }, []);

  return {
    modeles,
    loading,
    createModele,
    updateModele,
    deleteModele,
    appliquerModele,
    reload: load,
  };
}
