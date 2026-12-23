import { useState, useEffect } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { toast } from 'sonner';
import type { RaisonAnnulation, Seance, StatutSeance } from '../types';
import { supabase } from '../lib/supabase';
import { dbToSeance, seanceToDb } from '../lib/mappers';
import { champsModifies } from '../lib/champsModifies';
import { erreurEcriture } from '../lib/ecritureCiblee';
import { listerMesSeances } from '../lib/acces/mesDonnees';
import { heuresChevauchent, trouveChevauchements, ChevauchementError, messageErreurSeance } from '../utils/horaires';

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

  useEffect(() => {
    let cancelled = false;
    listerMesSeances()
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
    const modifies = champsModifies(seanceToDb(current), seanceToDb(merged));
    if (Object.keys(modifies).length === 0) return true;
    const error = erreurEcriture(await supabase.from('seances').update(modifies).eq('id', id).select('id'));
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
  const marquerRealiseesEnGroupe = (ids: readonly string[], onAvancement?: (faites: number) => void) =>
    changerPlanifieesEnGroupe(ids, { statut: 'realisee' }, onAvancement);

  /** Absence du praticien (23/12/2026) : les séances choisies passent en « annulée », motif interne compris. */
  const annulerEnGroupe = (ids: readonly string[], motifAnnulation: RaisonAnnulation) =>
    changerPlanifieesEnGroupe(ids, { statut: 'annulee', motifAnnulation });

  async function changerPlanifieesEnGroupe(
    ids: readonly string[], changement: { statut: StatutSeance; motifAnnulation?: RaisonAnnulation }, onAvancement?: (faites: number) => void,
  ): Promise<{ faites: number; echec: boolean }> {
    const modifiees = new Set<string>();
    let echec = false;
    for (let i = 0; i < ids.length && !echec; i += 25) {
      const { data, error } = await supabase.from('seances')
        .update({ statut: changement.statut, ...(changement.motifAnnulation ? { motif_annulation: changement.motifAnnulation } : {}) })
        .in('id', ids.slice(i, i + 25))
        .eq('statut', 'planifiee')
        .select('id');
      if (error) { console.error('Erreur changement groupé de séances:', error); toast.error(messageErreurSeance(error)); echec = true; }
      for (const r of (data ?? []) as { id: string }[]) modifiees.add(r.id);
      if (!echec) onAvancement?.(modifiees.size);
    }
    setSeances(prev => prev.map(s => modifiees.has(s.id) ? { ...s, ...changement } : s));
    return { faites: modifiees.size, echec };
  }

  /** Vrai si la séance a bien été supprimée ; sinon l'erreur a été affichée. */
  async function supprimerSeance(id: string): Promise<boolean> {
    const { error } = await supabase.from('seances').delete().eq('id', id);
    if (error) { console.error('Erreur suppression séance:', error); toast.error(messageErreurSeance(error)); return false; }
    setSeances(prev => prev.filter(s => s.id !== id));
    return true;
  }

  /**
   * Retire des séances précises (changement de jours, suppression d'un contrat). Filtre explicite à chaque lot :
   * ces identifiants ET statut = 'planifiee' (réalisée ou annulée entre-temps, une séance n'est pas touchée).
   */
  async function retirerPlanifiees(ids: readonly string[]): Promise<boolean> {
    const retirees = new Set<string>();
    let echec = false;
    for (let i = 0; i < ids.length && !echec; i += 50) {
      const { data, error } = await supabase.from('seances').delete().in('id', ids.slice(i, i + 50)).eq('statut', 'planifiee').select('id');
      if (error) { console.error('Erreur retrait de séances:', error); toast.error(messageErreurSeance(error)); echec = true; }
      for (const r of (data ?? []) as { id: string }[]) retirees.add(r.id);
    }
    setSeances(prev => prev.filter(s => !retirees.has(s.id)));
    return !echec;
  }

  /** La base détache les séances d'un contrat supprimé (ON DELETE SET NULL) : l'écran fait de même. */
  function detacherDuContrat(contratId: string) {
    setSeances(prev => prev.map(s => s.contratId === contratId ? { ...s, contratId: undefined } : s));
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
    annulerEnGroupe,
    supprimerSeance,
    supprimerBilanAuto,
    retirerPlanifiees,
    detacherDuContrat,
    retirerPlanifieesLocales,
    seancesDuJour,
    detecterConflits,
  };
}
