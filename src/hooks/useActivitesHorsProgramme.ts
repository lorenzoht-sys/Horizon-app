import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import { utilisateurCourant } from '../lib/session';
import type { Exercice } from '../types';
import { toast } from 'sonner';
import { erreurEcriture } from '../lib/ecritureCiblee';

// Avant le 24/12/2026, l'interrupteur changeait à l'écran même si la base avait refusé.
function signalerEchec(error: { message: string }) {
  console.error('Activités hors programme :', error);
  toast.error('Le réglage n’a pas pu être enregistré. Réessayez.');
}

interface TestEtalonResultatRow {
  testId: string;
  valeur: number;
  dateTest: string;
}

interface ExerciceLibreActivationRow {
  id: string;
  exerciceId: string;
  nom: string;
  description: string | null;
  consigneSecurite: string | null;
  categorie: string | null;
  actif: boolean;
}

interface ExerciceLibreValidationRow {
  exerciceId: string;
  date: string;
  fait: boolean;
}

// Une table pour les deux types d'activité, une pour leurs saisies (20261224100000).
interface ActiviteDb {
  id: string; type: 'test' | 'exercice'; reference: string; nom: string | null; description: string | null;
  consigne_securite: string | null; categorie: string | null; actif: boolean;
}
interface ResultatDb {
  type: 'test' | 'exercice'; reference: string; date: string; valeur: number | null; fait: boolean | null;
}

// Gère les deux activités hors programme (tests étalons chronométrés +
// exercices libres assignés à un patient), distinctes du programme structuré.
// Rien n'est visible côté patient sans activation explicite ici.
export function useActivitesHorsProgramme(participantId: string) {
  const [praticienId, setPraticienId] = useState<string | null>(null);
  const [testsActivations, setTestsActivations] = useState<Record<string, boolean>>({});
  const [testsResultats, setTestsResultats] = useState<TestEtalonResultatRow[]>([]);
  const [exercicesActivations, setExercicesActivations] = useState<ExerciceLibreActivationRow[]>([]);
  const [exercicesValidations, setExercicesValidations] = useState<ExerciceLibreValidationRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    utilisateurCourant().then((user) => {
      if (user) setPraticienId(user.id);
    });
  }, []);

  const load = useCallback(async () => {
    if (!participantId) { setLoading(false); return; }
    setLoading(true);

    const [activitesRes, resultatsRes] = await Promise.all([
      supabase.from('activites_autonomes').select('id, type, reference, nom, description, consigne_securite, categorie, actif').eq('participant_id', participantId),
      // Du plus récent au plus ancien : au-delà de 1 000 lignes (plafond d'une lecture), ce sont les plus
      // anciennes saisies qui manquent, jamais les dernières.
      supabase.from('activites_autonomes_resultats').select('type, reference, date, valeur, fait').eq('participant_id', participantId).order('date', { ascending: false }),
    ]);
    const activites = (activitesRes.data ?? []) as ActiviteDb[];
    const resultats = (resultatsRes.data ?? []) as ResultatDb[];

    setTestsActivations(Object.fromEntries(activites.filter(a => a.type === 'test').map(a => [a.reference, a.actif])));

    setTestsResultats(resultats.filter(r => r.type === 'test').reverse().map(r => ({
      testId: r.reference, valeur: r.valeur ?? 0, dateTest: r.date,
    })));

    setExercicesActivations(activites.filter(a => a.type === 'exercice').map(a => ({
      id: a.id, exerciceId: a.reference, nom: a.nom ?? '',
      description: a.description, consigneSecurite: a.consigne_securite,
      categorie: a.categorie, actif: a.actif,
    })));

    setExercicesValidations(resultats.filter(r => r.type === 'exercice').map(r => ({
      exerciceId: r.reference, date: r.date, fait: r.fait ?? false,
    })));

    setLoading(false);
  }, [participantId]);

  useEffect(() => { void load(); }, [load]);

  const toggleTestEtalon = useCallback(async (testId: string, actif: boolean) => {
    if (!praticienId) return;
    const error = erreurEcriture(await supabase.from('activites_autonomes').upsert({
      participant_id: participantId, type: 'test', reference: testId, praticien_id: praticienId, actif,
    }, { onConflict: 'participant_id,type,reference' }).select('id'));
    if (error) { signalerEchec(error); return; }
    setTestsActivations(prev => ({ ...prev, [testId]: actif }));
  }, [participantId, praticienId]);

  const assignerExerciceLibre = useCallback(async (ex: Exercice) => {
    if (!praticienId) return;
    const error = erreurEcriture(await supabase.from('activites_autonomes').upsert({
      participant_id: participantId,
      type: 'exercice',
      reference: ex.id,
      praticien_id: praticienId,
      nom: ex.nom,
      description: ex.description ?? null,
      consigne_securite: ex.consigneSecurite ?? null,
      categorie: ex.categorie ?? null,
      actif: true,
    }, { onConflict: 'participant_id,type,reference' }).select('id'));
    if (error) { signalerEchec(error); return; }
    await load();
  }, [participantId, praticienId, load]);

  const toggleExerciceLibre = useCallback(async (exerciceId: string, actif: boolean) => {
    const error = erreurEcriture(await supabase.from('activites_autonomes').update({ actif })
      .eq('participant_id', participantId).eq('type', 'exercice').eq('reference', exerciceId).select('id'));
    if (error) { signalerEchec(error); return; }
    setExercicesActivations(prev => prev.map(e => e.exerciceId === exerciceId ? { ...e, actif } : e));
  }, [participantId]);

  return {
    loading,
    testsActivations,
    testsResultats,
    exercicesActivations,
    exercicesValidations,
    toggleTestEtalon,
    assignerExerciceLibre,
    toggleExerciceLibre,
  };
}
