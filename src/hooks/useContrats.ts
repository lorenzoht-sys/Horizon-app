import { useState, useEffect } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { toast } from 'sonner';
import type { Contrat, StatutContrat, PeriodiciteContrat, JourSemaine } from '../types';
import { calculerNbSeancesEstime, CYCLE_SEMAINES } from '../utils/horaires';
import { supabase } from '../lib/supabase';
import { utilisateurCourant } from '../lib/session';
import { dbToContrat, contratToDb } from '../lib/mappers';
import { contratsARenouveler as calculerContratsARenouveler } from '../lib/contratsARenouveler';
import { dateCivileParis } from '../lib/tarifsContrats';

interface CreerContratData {
  participantId: string;
  dateDebut: string;
  dateFin: string;
  /** Nombre de séances par occurrence du cycle (1 pour deux_semaines/trois_semaines). */
  nbSeancesSemaine: number;
  /** Défaut 'semaine' si absent. */
  periodicite?: PeriodiciteContrat;
  heureDebut: string;
  /** Durée de chaque séance de la semaine, dans l'ordre chronologique (séance 1, séance 2...). */
  dureesSeances: number[];
  /** Jours de la semaine, obligatoire, même longueur que dureesSeances — voir
   * Contrat.joursFixe (types/index.ts) et ContratNouveauPage.tsx pour la validation. */
  joursFixe: (JourSemaine | 'dim')[];
  statut?: StatutContrat;
  notes?: string;
  dureeIndeterminee?: boolean;
  /** Si true, ce contrat est ignoré par le planificateur de tournée (Mode A et B). */
  exclureTournee?: boolean;
}

export function useContrats() {
  const [contrats, setContrats] = useState<Contrat[]>([]);

  useEffect(() => {
    let cancelled = false;
    supabase
      .from('contrats')
      .select('*')
      .order('date_creation', { ascending: false })
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) { console.error('Erreur chargement contrats:', error); return; }
        setContrats((data ?? []).map(dbToContrat));
      });
    return () => { cancelled = true; };
  }, []);

  async function creerContrat(data: CreerContratData): Promise<Contrat> {
    const periodicite = data.periodicite ?? 'semaine';
    // calculerNbSeancesEstime attend un taux hebdomadaire : pour un cycle de
    // 2/3 semaines, nbSeancesSemaine (séances par occurrence, toujours 1) est
    // dilué par la taille du cycle (1 séance toutes les 2 semaines = taux 0.5).
    const tauxHebdo = data.nbSeancesSemaine / CYCLE_SEMAINES[periodicite];
    const nbSeances = calculerNbSeancesEstime(data.dateDebut, data.dateFin, tauxHebdo);
    const user = await utilisateurCourant();
    const praticienId = user?.id;

    const contrat: Contrat = {
      id: uuidv4(),
      participantId: data.participantId,
      praticienId,
      dateDebut: data.dateDebut,
      dateFin: data.dateFin,
      joursFixe: data.joursFixe,
      nbSeancesSemaine: data.nbSeancesSemaine,
      periodicite,
      heureDebut: data.heureDebut,
      dureeMinutes: data.dureesSeances[0] ?? 45,
      dureesSeances: data.dureesSeances,
      statut: data.statut ?? 'actif',
      notes: data.notes,
      dureeIndeterminee: data.dureeIndeterminee,
      dateCreation: new Date().toISOString().split('T')[0],
      nombreSeancesTotal: nbSeances,
      nombreSeancesRealisees: 0,
      exclureTournee: data.exclureTournee ?? false,
    };

    // Le statut est recalculé par la base d'après les dates (contrats_statut_dates, 20261201120000) :
    // on garde celui qu'elle a écrit.
    const { data: ecrit, error } = await supabase.from('contrats').insert(contratToDb(contrat)).select('statut').single();
    if (error) {
      console.error('Erreur création contrat:', error);
      throw new Error(error.message);
    }
    const cree: Contrat = { ...contrat, statut: (ecrit?.statut as StatutContrat | undefined) ?? contrat.statut };
    setContrats(prev => [...prev, cree]);
    return cree;
  }

  /** Relit statut et date de fin après une écriture : la base fait suivre le statut aux dates (20261201120000). */
  function appliquerLu(id: string, lu: { statut: StatutContrat; date_fin: string; duree_indeterminee: boolean | null } | null, patch: Partial<Contrat> = {}) {
    setContrats(prev => prev.map(c => c.id === id
      ? { ...c, ...patch, ...(lu ? { statut: lu.statut, dateFin: lu.date_fin, dureeIndeterminee: lu.duree_indeterminee ?? false } : {}) }
      : c));
  }
  const COLONNES_LUES = 'statut, date_fin, duree_indeterminee';

  /**
   * Terminer un contrat, c'est fixer sa fin (audit du 2026-12-01) : la date de fin est ramenée à
   * aujourd'hui si elle était plus tard, la durée devient déterminée (plus de renouvellement automatique),
   * et le statut passe « terminé ». Les dates et le statut disent la même chose.
   */
  async function terminerContrat(id: string): Promise<boolean> {
    const contrat = contrats.find(c => c.id === id);
    if (!contrat) return false;
    const aujourdhui = dateCivileParis();
    const patch: Record<string, unknown> = { statut: 'termine', duree_indeterminee: false };
    if (contrat.dateFin > aujourdhui) patch.date_fin = aujourdhui;
    const { data, error } = await supabase.from('contrats').update(patch).eq('id', id).select(COLONNES_LUES).single();
    if (error) { console.error('Erreur fin de contrat:', error); toast.error('Erreur : ' + error.message); return false; }
    appliquerLu(id, data);
    return true;
  }

  // Mise en pause : statut='suspendu' + date de reprise prévue (nullable —
  // purement indicative, voir Contrat.dateReprisePrevue). Écrite dans le
  // même update que le statut pour ne jamais laisser un état intermédiaire
  // "suspendu sans date de reprise connue" visible ailleurs.
  async function mettreEnPause(id: string, dateReprisePrevue: string | null): Promise<boolean> {
    const { data, error } = await supabase.from('contrats')
      .update({ statut: 'suspendu', date_reprise_prevue: dateReprisePrevue })
      .eq('id', id).select(COLONNES_LUES).single();
    if (error) { console.error('Erreur mise en pause contrat:', error); toast.error('Erreur : ' + error.message); return false; }
    appliquerLu(id, data, { dateReprisePrevue: dateReprisePrevue ?? undefined });
    return true;
  }

  // Reprise d'un contrat en pause : retour en 'actif' et effacement de la
  // date de reprise prévue (elle n'a de sens que pendant la pause).
  // nouvelleDateFin n'est fourni que pour un contrat à durée indéterminée
  // expiré pendant l'arrêt, prolongé d'un an à la reprise (voir
  // evaluerReprise, utils/repriseContrat.ts).
  //
  // Une SEULE écriture pour les trois champs : un contrat ne doit jamais se
  // retrouver 'actif' avec une échéance déjà dépassée, même une fraction de
  // seconde — c'est exactement l'état que le blocage de la reprise existe
  // pour empêcher.
  async function reprendreContrat(id: string, nouvelleDateFin?: string): Promise<boolean> {
    const patch: Record<string, unknown> = { statut: 'actif', date_reprise_prevue: null };
    if (nouvelleDateFin) patch.date_fin = nouvelleDateFin;
    const { data, error } = await supabase.from('contrats').update(patch).eq('id', id).select(COLONNES_LUES).single();
    if (error) { console.error('Erreur reprise contrat:', error); toast.error('Erreur : ' + error.message); return false; }
    appliquerLu(id, data, { dateReprisePrevue: undefined });
    return true;
  }

  async function modifierDateFin(id: string, dateFin: string): Promise<boolean> {
    const { data, error } = await supabase.from('contrats').update({ date_fin: dateFin }).eq('id', id).select(COLONNES_LUES).single();
    if (error) { console.error('Erreur modification date de fin contrat:', error); toast.error('Erreur : ' + error.message); return false; }
    appliquerLu(id, data);
    return true;
  }

  async function toggleExclureTournee(id: string, exclureTournee: boolean) {
    const { error } = await supabase.from('contrats').update({ exclure_tournee: exclureTournee }).eq('id', id);
    if (error) { console.error('Erreur modification exclure_tournee:', error); toast.error('Erreur : ' + error.message); return; }
    setContrats(prev => prev.map(c => c.id === id ? { ...c, exclureTournee } : c));
  }

  /** null = revenir au choix du profil de facturation. Mise à jour ciblée, hors contratToDb. */
  async function modifierPresentationFacture(id: string, presentationFacture: 'detaillee' | 'globale' | null): Promise<boolean> {
    const { error } = await supabase.from('contrats').update({ presentation_facture: presentationFacture }).eq('id', id);
    if (error) { console.error('Erreur modification presentation_facture:', error); toast.error('Erreur : ' + error.message); return false; }
    setContrats(prev => prev.map(c => c.id === id ? { ...c, presentationFacture } : c));
    return true;
  }

  async function supprimerContrat(id: string) {
    const { error } = await supabase.from('contrats').delete().eq('id', id);
    if (error) { console.error('Erreur suppression contrat:', error); toast.error('Erreur : ' + error.message); return; }
    setContrats(prev => prev.filter(c => c.id !== id));
  }

  async function incrementerSeancesRealisees(contratId: string) {
    const contrat = contrats.find(c => c.id === contratId);
    if (!contrat) return;
    const newCount = Math.min(contrat.nombreSeancesRealisees + 1, contrat.nombreSeancesTotal);
    const { error } = await supabase.from('contrats').update({ nombre_seances_realisees: newCount }).eq('id', contratId);
    if (error) { console.error('Erreur incrémentation séances:', error); toast.error('Erreur : ' + error.message); return; }
    setContrats(prev => prev.map(c =>
      c.id === contratId ? { ...c, nombreSeancesRealisees: newCount } : c
    ));
  }

  function contratsDeParticipant(participantId: string): Contrat[] {
    return contrats
      .filter(c => c.participantId === participantId)
      .sort((a, b) => new Date(b.dateCreation).getTime() - new Date(a.dateCreation).getTime());
  }

  function contratActifDeParticipant(participantId: string): Contrat | undefined {
    return contrats.find(c => c.participantId === participantId && c.statut === 'actif');
  }

  // Finissent dans 14 jours ou ont fini depuis 30 jours sans relais (src/lib/contratsARenouveler.ts).
  const contratsARenouveler = calculerContratsARenouveler(contrats, dateCivileParis());

  // Contrats à durée indéterminée actifs sans jours_fixe renseignés : le
  // cron (api/_lib/renouvellementContrats.ts) ne les renouvelle jamais dans
  // cet état (aucune date_fin étendue, aucune séance générée, indéfiniment
  // jusqu'à correction) — même prédicat ici pour signaler l'anomalie dans
  // l'interface (badge sur le contrat, alerte dashboard) plutôt que
  // seulement dans la réponse du cron.
  const contratsSansJours = contrats.filter(c =>
    c.statut === 'actif' && c.dureeIndeterminee && (c.joursFixe?.length ?? 0) === 0
  );

  return {
    contrats,
    creerContrat,
    terminerContrat,
    mettreEnPause,
    reprendreContrat,
    modifierDateFin,
    toggleExclureTournee,
    modifierPresentationFacture,
    supprimerContrat,
    incrementerSeancesRealisees,
    contratsDeParticipant,
    contratActifDeParticipant,
    contratsARenouveler,
    contratsSansJours,
  };
}
