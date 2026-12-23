import { useState, useEffect } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { toast } from 'sonner';
import type { Contrat, StatutContrat, PeriodiciteContrat, JourSemaine } from '../types';
import { supabase } from '../lib/supabase';
import { utilisateurCourant } from '../lib/session';
import { dbToContrat, contratToDb } from '../lib/mappers';
import { listerMesContrats } from '../lib/acces/mesDonnees';
import { contratsARenouveler as calculerContratsARenouveler } from '../lib/contratsARenouveler';
import { dateCivileParis } from '../lib/tarifsContrats';
import { colonnesDuRythme, type Rythme } from '../lib/rythmeContrat';
import { erreurEcriture } from '../lib/ecritureCiblee';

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
}

export function useContrats() {
  const [contrats, setContrats] = useState<Contrat[]>([]);
  // Vrai une fois la lecture faite : « aucun contrat » ne s'annonce pas sur une liste encore vide.
  const [contratsCharges, setContratsCharges] = useState(false);

  useEffect(() => {
    let cancelled = false;
    listerMesContrats()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) { console.error('Erreur chargement contrats:', error); return; }
        setContrats((data ?? []).map(dbToContrat));
        setContratsCharges(true);
      });
    return () => { cancelled = true; };
  }, []);

  async function creerContrat(data: CreerContratData): Promise<Contrat> {
    const periodicite = data.periodicite ?? 'semaine';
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
      seancesRealiseesHistorique: 0,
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

  /** Colonnes du rythme à écrire : seulement s'il vient de l'agenda (sinon le contrat le dit déjà). */
  function colonnesRythmeAgenda(rythme?: Rythme): Record<string, unknown> {
    return rythme?.source === 'agenda' ? (colonnesDuRythme(rythme) ?? {}) : {};
  }
  function patchRythme(rythme?: Rythme): Partial<Contrat> {
    return rythme?.source === 'agenda' ? champsDuRythme(rythme) : {};
  }
  function champsDuRythme(rythme: Rythme): Partial<Contrat> {
    const cols = colonnesDuRythme(rythme);
    return cols === null ? {} : {
      joursFixe: cols.jours_fixe, dureesSeances: cols.durees_seances, nbSeancesSemaine: cols.nb_seances_semaine,
      heureDebut: cols.heure_debut, dureeMinutes: cols.duree_minutes,
    };
  }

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
  //
  // `rythme` : le rythme réellement pratiqué, lu dans l'agenda à la reprise
  // (src/lib/rythmeContrat.ts) ; ses jours, durées et heure sont écrits sur le
  // contrat dans la même écriture, pour que le contrat dise ce que fait l'agenda.
  async function reprendreContrat(id: string, nouvelleDateFin?: string, rythme?: Rythme): Promise<boolean> {
    const patch: Record<string, unknown> = { statut: 'actif', date_reprise_prevue: null, ...colonnesRythmeAgenda(rythme) };
    if (nouvelleDateFin) patch.date_fin = nouvelleDateFin;
    const { data, error } = await supabase.from('contrats').update(patch).eq('id', id).select(COLONNES_LUES).single();
    if (error) { console.error('Erreur reprise contrat:', error); toast.error('Erreur : ' + error.message); return false; }
    appliquerLu(id, data, { dateReprisePrevue: undefined, ...patchRythme(rythme) });
    return true;
  }

  /**
   * Prolonger un contrat (21/12/2026) : nouvelle date de fin sur le MÊME contrat, au lieu de
   * « Renouveler », qui créait un second contrat sans terminer le premier. Deux contrats le même
   * mois donnaient deux factures (une facture = un contrat et un mois) : retour de Pierre du
   * 20/12. Le rythme lu dans l'agenda est écrit sur le contrat dans la même écriture.
   */
  async function prolongerContrat(id: string, dateFin: string, rythme?: Rythme): Promise<boolean> {
    // Un contrat terminé repasse « actif » par la base elle-même (contrats_statut_dates, 20261201120000).
    const patch: Record<string, unknown> = { date_fin: dateFin, ...colonnesRythmeAgenda(rythme) };
    const { data, error } = await supabase.from('contrats').update(patch).eq('id', id).select(COLONNES_LUES).single();
    if (error) { console.error('Erreur prolongation contrat:', error); toast.error('Erreur : ' + error.message); return false; }
    appliquerLu(id, data, patchRythme(rythme));
    return true;
  }

  async function modifierDateFin(id: string, dateFin: string): Promise<boolean> {
    const { data, error } = await supabase.from('contrats').update({ date_fin: dateFin }).eq('id', id).select(COLONNES_LUES).single();
    if (error) { console.error('Erreur modification date de fin contrat:', error); toast.error('Erreur : ' + error.message); return false; }
    appliquerLu(id, data);
    return true;
  }

  /** Nouveaux jours, heures ou fréquence, choisis par le praticien (voir lib/changementRythme.ts pour les séances). */
  async function changerRythme(id: string, rythme: Rythme, periodicite: PeriodiciteContrat): Promise<boolean> {
    const { data, error } = await supabase.from('contrats').update({ ...colonnesDuRythme(rythme), periodicite }).eq('id', id).select(COLONNES_LUES).single();
    if (error) { console.error('Erreur changement de rythme:', error); toast.error('Erreur : ' + error.message); return false; }
    appliquerLu(id, data, { ...champsDuRythme(rythme), periodicite });
    return true;
  }

  /** Passe le contrat en jours variables : la fréquence seule ; les séances déjà placées ne bougent pas. */
  async function passerEnJoursVariables(id: string, nb: number, duree: number, periodicite: PeriodiciteContrat): Promise<boolean> {
    const durees = Array<number>(nb).fill(duree);
    const { data, error } = await supabase.from('contrats')
      .update({ jours_fixe: null, heure_debut: null, nb_seances_semaine: nb, durees_seances: durees, duree_minutes: duree, periodicite })
      .eq('id', id).select(COLONNES_LUES).single();
    if (error) { console.error('Erreur jours variables:', error); toast.error('Erreur : ' + error.message); return false; }
    appliquerLu(id, data, { joursFixe: [], heureDebut: '', nbSeancesSemaine: nb, dureesSeances: durees, dureeMinutes: duree, periodicite });
    return true;
  }

  /** null = revenir au choix du profil de facturation. Mise à jour ciblée, hors contratToDb. */
  async function modifierPresentationFacture(id: string, presentationFacture: 'detaillee' | 'globale' | null): Promise<boolean> {
    const { error } = await supabase.from('contrats').update({ presentation_facture: presentationFacture }).eq('id', id);
    if (error) { console.error('Erreur modification presentation_facture:', error); toast.error('Erreur : ' + error.message); return false; }
    setContrats(prev => prev.map(c => c.id === id ? { ...c, presentationFacture } : c));
    return true;
  }

  /** Vrai si le contrat a bien été supprimé ; sinon la raison a été affichée. */
  async function supprimerContrat(id: string): Promise<boolean> {
    const error = erreurEcriture(await supabase.from('contrats').delete().eq('id', id).select('id'));
    if (error) {
      console.error('Erreur suppression contrat:', error);
      // 23503 : une facture, même en brouillon, tient au contrat (factures_contrat_id_fkey).
      toast.error(error.code === '23503' ? 'Ce contrat a des factures ou des brouillons : il ne peut pas être supprimé. Utilisez « Terminer ».' : 'Erreur : ' + error.message);
      return false;
    }
    setContrats(prev => prev.filter(c => c.id !== id));
    return true;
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

  return {
    contrats,
    contratsCharges,
    creerContrat,
    terminerContrat,
    mettreEnPause,
    reprendreContrat,
    prolongerContrat,
    modifierDateFin,
    modifierPresentationFacture,
    changerRythme,
    passerEnJoursVariables,
    supprimerContrat,
    contratsDeParticipant,
    contratActifDeParticipant,
    contratsARenouveler,
  };
}
