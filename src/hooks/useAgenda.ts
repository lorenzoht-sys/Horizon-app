import { useState, useEffect } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { addDays, differenceInDays } from 'date-fns';
import { toast } from 'sonner';
import type { Seance, StatutSeance } from '../types';
import { useParticipants } from './useParticipants';
import { supabase } from '../lib/supabase';
import { dbToSeance, seanceToDb } from '../lib/mappers';
import { lireToutesLesPages } from '../lib/acces/pagination';
import { heuresChevauchent, trouveChevauchements, ChevauchementError, messageErreurSeance } from '../utils/horaires';

function addMinutes(heure: string, minutes: number): string {
  const [h, m] = heure.split(':').map(Number);
  const total = h * 60 + m + minutes;
  const hh = Math.floor(total / 60) % 24;
  const mm = total % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}



// Contrat posé par la base (trigger seances_contrat_par_defaut, 20261201100000) quand un bilan automatique arrive
// sans contrat : relu à l'insertion pour que l'agenda local ne la croie pas « sans contrat ».
function avecContratPose(seances: Seance[], lues: { id: string; contrat_id: string | null }[] | null): Seance[] {
  const parId = new Map((lues ?? []).map(l => [l.id, l.contrat_id]));
  return seances.map(s => (s.contratId || !parId.get(s.id) ? s : { ...s, contratId: parId.get(s.id) ?? undefined }));
}

export function useAgenda() {
  const [seances, setSeances] = useState<Seance[]>([]);
  // Vrai une fois la première lecture terminée (2026-11-11). Sans ce signal,
  // un écran pouvait agir sur une liste encore vide : activer les bilans
  // automatiques avant la fin du chargement répondait « planifiez un premier
  // bilan » alors qu'un bilan de référence existait (vu en e2e, mobile/35).
  const [seancesChargees, setSeancesChargees] = useState(false);
  const { participants } = useParticipants();

  useEffect(() => {
    let cancelled = false;
    // Lecture paginée (2026-12-18, Q-61) : PostgREST plafonne à 1000 lignes et
    // taisait le reste. Départage `created_at` (même sens que le premier critère,
    // au plus près de l'ancien ordre des ex aequo) puis `id` (ordre total, pages
    // stables). `created_at` est nullable dans le schéma, d'où `nullsFirst: false`
    // explicite : les lignes sans date de création toujours en dernier.
    lireToutesLesPages((de, a) => supabase
      .from('seances')
      .select('*')
      .order('date', { ascending: true })
      .order('created_at', { ascending: true, nullsFirst: false })
      .order('id', { ascending: true })
      .range(de, a))
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) { console.error('Erreur chargement séances:', error); setSeancesChargees(true); return; }
        setSeances((data ?? []).map(dbToSeance));
        setSeancesChargees(true);
      });
    return () => { cancelled = true; };
  }, []);

  async function creerSeance(data: Omit<Seance, 'id'>): Promise<Seance> {
    const avant: Seance = { ...data, id: uuidv4() };
    const { data: lues, error } = await supabase.from('seances').insert(seanceToDb(avant)).select('id, contrat_id');
    if (error) {
      console.error('Erreur création séance:', error);
      const message = messageErreurSeance(error);
      toast.error(message);
      throw new Error(message);
    }
    const [nouvelle] = avecContratPose([avant], lues);
    setSeances(prev => [...prev, nouvelle]);
    return nouvelle;
  }

  async function bulkCreerSeances(
    data: Omit<Seance, 'id'>[],
    options?: { ignorerChevauchements?: boolean },
  ): Promise<Seance[]> {
    if (!options?.ignorerChevauchements) {
      const conflits = trouveChevauchements(seances, data);
      if (conflits.length > 0) throw new ChevauchementError(conflits);
    }
    const avant: Seance[] = data.map(d => ({ ...d, id: uuidv4() }));
    const { data: lues, error } = await supabase.from('seances').insert(avant.map(s => seanceToDb(s))).select('id, contrat_id');
    if (error) {
      console.error('Erreur bulk création séances:', error);
      const message = messageErreurSeance(error);
      toast.error(message);
      throw new Error(message);
    }
    const nouvelles = avecContratPose(avant, lues);
    setSeances(prev => [...prev, ...nouvelles]);
    return nouvelles;
  }

  // Retourne true si la modification a bien été persistée — permet aux appelants
  // (ex: ModalPlanificateur) de détecter un échec partiel plutôt que de supposer
  // un succès silencieux.
  async function modifierSeance(id: string, updates: Partial<Seance>): Promise<boolean> {
    const current = seances.find(s => s.id === id);
    if (!current) { console.error('Séance introuvable:', id); return false; }
    // Un bilan posé automatiquement puis déplacé à la main devient « le sien » : il perd son
    // marqueur, donc ni un changement de fréquence ni la désactivation ne le retirera (bilansAuto.ts).
    const deplace = current.bilanAuto && (
      (updates.date !== undefined && updates.date !== current.date) ||
      (updates.heureDebut !== undefined && updates.heureDebut !== current.heureDebut)
    );
    if (deplace) updates = { ...updates, bilanAuto: false };
    const merged = { ...current, ...updates };
    const { error } = await supabase.from('seances').update(seanceToDb(merged)).eq('id', id);
    if (error) { console.error('Erreur modification séance:', error); toast.error(messageErreurSeance(error)); return false; }
    setSeances(prev => prev.map(s => s.id === id ? { ...s, ...updates } : s));
    return true;
  }

  /**
   * « Tout confirmer » (retour de Pierre, 2026-11-24) : passe en « réalisée » les séances données.
   * Filtre explicite à chaque lot, jamais hérité d'une lecture : les identifiants précis ET
   * statut = 'planifiee' (une séance annulée ou réalisée entre-temps n'est pas touchée). Par lots de
   * 25 : chaque ligne déclenche le recalcul du brouillon de son mois (trigger de facturation).
   * Rend le nombre de séances réellement passées en « réalisée ».
   */
  async function marquerRealiseesEnGroupe(ids: readonly string[], onAvancement?: (faites: number) => void): Promise<{ faites: number; echec: boolean }> {
    let faites = 0;
    const modifiees: string[] = [];
    for (let i = 0; i < ids.length; i += 25) {
      const lot = ids.slice(i, i + 25);
      const { data, error } = await supabase.from('seances')
        .update({ statut: 'realisee' })
        .in('id', lot)
        .eq('statut', 'planifiee')
        .select('id');
      if (error) {
        console.error('Erreur confirmation groupée:', error);
        toast.error(messageErreurSeance(error));
        setSeances(prev => prev.map(s => modifiees.includes(s.id) ? { ...s, statut: 'realisee' } : s));
        return { faites, echec: true };
      }
      const ok = ((data ?? []) as { id: string }[]).map(r => r.id);
      modifiees.push(...ok);
      faites += ok.length;
      onAvancement?.(faites);
    }
    setSeances(prev => prev.map(s => modifiees.includes(s.id) ? { ...s, statut: 'realisee' } : s));
    return { faites, echec: false };
  }

  async function supprimerSeance(id: string) {
    const { error } = await supabase.from('seances').delete().eq('id', id);
    if (error) { console.error('Erreur suppression séance:', error); toast.error(messageErreurSeance(error)); return; }
    setSeances(prev => prev.filter(s => s.id !== id));
  }

  // Retire un bilan automatique SEULEMENT s'il l'est encore en base
  // (2026-11-11). La liste en mémoire peut avoir un temps de retard : un bilan
  // tout juste déplacé à la main est déjà « le sien » en base (bilan_auto =
  // false) alors que l'écran le croit encore automatique. Sans ce filtre,
  // désactiver l'option à cet instant le supprimait (vu en e2e, test
  // mobile/35). Renvoie true si la séance a bien été retirée.
  async function supprimerBilanAuto(id: string): Promise<boolean> {
    // contrat_id IS NULL (28/11/2026) : une séance habituelle transformée en bilan porte aussi
    // bilan_auto, mais elle appartient au contrat et ne doit jamais être supprimée (seulement remise en
    // séance, voir majRemettreEnSeance). Seuls les rendez-vous de bilan créés à part le sont.
    const { data, error } = await supabase.from('seances').delete().eq('id', id).eq('bilan_auto', true).is('contrat_id', null).select('id');
    if (error) { console.error('Erreur suppression séance:', error); toast.error(messageErreurSeance(error)); return false; }
    if (!data || data.length === 0) return false;
    setSeances(prev => prev.filter(s => s.id !== id));
    return true;
  }

  function seancesDeSemaine(dateDebut: Date): Seance[] {
    const fin = addDays(dateDebut, 6);
    return seances.filter(s => {
      const d = new Date(s.date);
      return d >= dateDebut && d <= fin;
    });
  }

  function seancesDuJour(date: string): Seance[] {
    return seances
      .filter(s => s.date === date && s.statut !== 'annulee')
      .sort((a, b) => a.heureDebut.localeCompare(b.heureDebut));
  }

  function detecterConflits(
    date: string,
    heureDebut: string,
    heureFin: string,
    excludeId?: string
  ): Seance[] {
    return seances.filter(s =>
      s.id !== excludeId &&
      s.date === date &&
      s.statut !== 'annulee' &&
      heuresChevauchent(heureDebut, heureFin, s.heureDebut, s.heureFin)
    );
  }

  function patientsARelancer(joursMax = 21): typeof participants {
    // Un bénéficiaire archivé n'est plus suivi : il n'a pas à être « relancé ».
    return participants.filter(p => !p.archive).filter(p => {
      const derniereSeance = seances
        .filter(s => s.participantId === p.id && s.statut === 'realisee')
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0];
      if (!derniereSeance) return true;
      return differenceInDays(new Date(), new Date(derniereSeance.date)) > joursMax;
    });
  }

  async function changerStatut(id: string, statut: StatutSeance) {
    await modifierSeance(id, { statut });
  }

  // Retire immédiatement du state local les séances planifiée supprimées côté DB
  // par /api/seances/supprimer-planifiees, pour éviter qu'elles persistent à l'écran
  // jusqu'au prochain rechargement de page.
  function retirerPlanifieesLocales(contratIds: string[], dateMin: string) {
    setSeances(prev => prev.filter(s =>
      !(s.contratId != null && contratIds.includes(s.contratId) && s.statut === 'planifiee' && s.date >= dateMin)
    ));
  }

  return {
    seances,
    seancesChargees,
    creerSeance,
    bulkCreerSeances,
    modifierSeance,
    marquerRealiseesEnGroupe,
    supprimerSeance,
    supprimerBilanAuto,
    retirerPlanifieesLocales,
    seancesDeSemaine,
    seancesDuJour,
    detecterConflits,
    patientsARelancer,
    changerStatut,
    addMinutes,
  };
}
