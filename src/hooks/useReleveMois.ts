import { useCallback, useEffect, useMemo, useState } from 'react';
import { utilisateurCourant } from '../lib/session';
import { ajouterMois } from '../lib/chiffreAffaires';
import { chargerTarifsContrat } from './useTarifsContrat';
import {
  annulerHorsHorizon, annulerReglementHorsHorizon, chargerReleve, confirmerSeance, enregistrerHorsHorizon, envoyerFactureHorizon, restaurerBrouillon, rattacherSeance, lireSuiviSeances, changerContratDesSeances, lireDestinatairesEmis,
  lireReglageBilans, lireSeancesRealisees, modifierHorsHorizon, payerFactureHorizon, reglerHorsHorizon,
  validerFactureHorizon,
} from '../lib/acces/releveMois';
import { listerStructuresPayeuses } from '../lib/acces/structures';
import { payeursDuMois, type PayeurLigne } from '../lib/payeurDuMois';
import { listerMesContrats, listerMesSeancesAConfirmer, listerNomsDeMesBeneficiaires } from '../lib/acces/mesDonnees';
import { messageValidationLisible, validerEnSerie, type BilanValidation } from '../lib/facturesAValider';
import { messageErreurSeance } from '../utils/horaires';
import { erreurEcriture } from '../lib/ecritureCiblee';
import { dbToContrat } from '../lib/mappers';
import { lireLigneSuivi, seancesHorsFacture, type SeanceHorsFacture } from '../lib/suiviSeances';
import { empreinteFacturation, planRegroupement, type FacturesEnDouble, type PlanRegroupement } from '../lib/facturesEnDouble';
import { dateCivileParis } from '../lib/tarifsContrats';
import {
  moyenFactureHorizon, texteFactureExterne,
  type LigneReleve, type MoyenReglement, type SeanceDuMois,
} from '../lib/releveMois';

// Écran « Mon mois » (facturation, lot 3, 2026-12-03) : le relevé du mois (releve_facturation_mois) et les
// gestes groupés. Chaque action ne lève jamais : elle rend { erreur } avec le message de la base, qui refuse
// elle-même une double facturation (triggers du lot 2) ; le relevé est relu après chaque écriture.

type Resultat = { erreur?: string };

/** Séance passée encore « planifiée », à confirmer sur place (écran unique, 2026-12-03). */
export interface SeanceAConfirmer {
  id: string;
  date: string;
  heure: string | null;
  participantId: string;
  bilan: boolean;
}

export function useReleveMois(mois: string) {
  const [lignes, setLignes] = useState<LigneReleve[]>([]);
  const [noms, setNoms] = useState<Record<string, string>>({});
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [aConfirmer, setAConfirmer] = useState<SeanceAConfirmer[]>([]);
  const [horsFacture, setHorsFacture] = useState<SeanceHorsFacture[]>([]);
  const [payeurs, setPayeurs] = useState<ReadonlyMap<string, PayeurLigne>>(new Map());
  const [aDesStructures, setADesStructures] = useState(false);
  const [enCoursIds, setEnCoursIds] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    let annule = false;
    (async () => {
      setChargement(true);
      const avant = [ajouterMois(mois, 1), dateCivileParis()].sort()[0];
      const user = await utilisateurCourant();
      const [r, b, c, s, k, st] = await Promise.all([
        chargerReleve(mois), listerNomsDeMesBeneficiaires(), listerMesSeancesAConfirmer(mois, avant), lireSuiviSeances(mois), listerMesContrats(),
        listerStructuresPayeuses(user?.id ?? ''),
      ]);
      const emises = r.lignes.flatMap(l => (l.facture && l.facture.statut !== 'brouillon' ? [l.facture.id] : []));
      const d = emises.length > 0 ? await lireDestinatairesEmis(emises) : { data: [], error: null };
      if (annule) return;
      // Payeur illisible : mieux vaut une erreur qu'une ligne qui semble payée par le bénéficiaire.
      const echec = r.error ?? b.error ?? c.error ?? s.error ?? k.error ?? st.error ?? d.error;
      if (echec) {
        console.error('[useReleveMois] lecture :', echec);
        setErreur(echec.message);
      } else {
        setErreur(null);
        setLignes(r.lignes);
        const contrats = (k.data ?? []) as Record<string, unknown>[];
        const structures = (st.data ?? []) as unknown as Record<string, unknown>[];
        const figes = (d.data ?? []) as { id: string; snapshot_destinataire: Record<string, unknown> | null }[];
        setPayeurs(payeursDuMois(r.lignes, contrats, structures, new Map(figes.flatMap(f => (f.snapshot_destinataire ? [[f.id, f.snapshot_destinataire] as const] : [])))));
        setADesStructures(structures.length > 0);
        const jour = dateCivileParis();
        setEnCoursIds(new Set(contrats.filter(x => x.statut !== 'termine' && (x.duree_indeterminee === true || String(x.date_fin ?? '') >= jour)).map(x => String(x.id))));
        setHorsFacture(seancesHorsFacture(((s.data ?? []) as Record<string, unknown>[]).map(lireLigneSuivi), (k.data ?? []).map(dbToContrat)));
        setAConfirmer(((c.data ?? []) as { id: string; date: string; heure_debut: string | null; participant_id: string; type: string }[])
          .map(x => ({ id: x.id, date: x.date, heure: x.heure_debut, participantId: x.participant_id, bilan: x.type !== 'seance' })));
        setNoms(Object.fromEntries(((b.data ?? []) as { id: string; nom: string | null; prenom: string | null }[])
          .map(p => [p.id, `${p.prenom ?? ''} ${p.nom ?? ''}`.trim() || 'Bénéficiaire'])));
      }
      setChargement(false);
    })();
    return () => { annule = true; };
  }, [mois, version]);

  const recharger = useCallback(() => setVersion(v => v + 1), []);
  const apres = useCallback((erreurBase: { message: string } | null | undefined): Resultat => {
    recharger();
    return erreurBase ? { erreur: erreurBase.message } : {};
  }, [recharger]);

  /** Enregistre comme facturées hors Horizon, au montant calculé, les lignes données. */
  const marquerFacture = useCallback(async (choix: LigneReleve[], reference: string | null = null): Promise<Resultat> => {
    const user = await utilisateurCourant();
    if (!user) return { erreur: 'Session expirée' };
    const aEnregistrer = choix.filter(l => !l.externe && l.montantCalcule !== null && l.montantCalcule > 0);
    if (aEnregistrer.length === 0) return {};
    const { error } = await enregistrerHorsHorizon(aEnregistrer.map(l => ({
      praticien_id: user.id, participant_id: l.participantId, contrat_id: l.contratId, mois, montant: l.montantCalcule as number,
      reference: aEnregistrer.length === 1 ? reference : null,
    })));
    return apres(error);
  }, [mois, apres]);

  const modifier = useCallback(async (l: LigneReleve, champs: { montant?: number; reference?: string | null }): Promise<Resultat> => {
    if (!l.externe) return {};
    const { error } = await modifierHorsHorizon(l.externe.id, champs);
    return apres(error);
  }, [apres]);

  const annulerFacturation = useCallback(async (l: LigneReleve): Promise<Resultat> => {
    if (!l.externe) return {};
    const { error } = await annulerHorsHorizon(l.externe.id);
    return apres(error);
  }, [apres]);

  /** Règlement reçu le `date` pour les lignes données : facturations hors Horizon et factures Horizon émises. */
  const regler = useCallback(async (choix: LigneReleve[], date: string, moyen: MoyenReglement): Promise<Resultat> => {
    const externes = choix.flatMap(l => (l.externe && !l.externe.regleLe ? [l.externe.id] : []));
    const factures = choix.flatMap(l => (!l.externe && l.facture && l.facture.statut !== 'payee' && l.facture.statut !== 'brouillon' ? [l.facture.id] : []));
    const erreurs: string[] = [];
    if (externes.length) {
      const { error } = await reglerHorsHorizon(externes, date, moyen);
      if (error) erreurs.push(error.message);
    }
    for (const id of factures) {
      const { error } = await payerFactureHorizon(id, date, moyenFactureHorizon(moyen));
      if (error) erreurs.push(error.message);
    }
    recharger();
    return erreurs.length ? { erreur: erreurs.join(' · ') } : {};
  }, [recharger]);

  const annulerReglement = useCallback(async (l: LigneReleve): Promise<Resultat> => {
    if (!l.externe?.regleLe) return {};
    const { error } = await annulerReglementHorsHorizon(l.externe.id);
    return apres(error);
  }, [apres]);

  /** Intitulé et lignes de la facture du mois de ce contrat, à coller dans l'autre logiciel. */
  const texteAColler = useCallback(async (l: LigneReleve): Promise<{ texte: string; total: number; sansTarif: number } | Resultat> => {
    const user = await utilisateurCourant();
    if (!user) return { erreur: 'Session expirée' };
    const [s, reglages, tarifs] = await Promise.all([
      lireSeancesRealisees(l.contratId, mois, ajouterMois(mois, 1)),
      lireReglageBilans(l.contratId, user.id),
      chargerTarifsContrat(l.contratId),
    ]);
    const [contrat, praticien] = reglages;
    const echec = s.error ?? contrat.error ?? praticien.error;
    if (echec) return { erreur: echec.message };
    // Mêmes séances que la facture du mois : les bilans seulement si le contrat ou le profil le demande.
    const bilans = contrat.data?.facturer_bilans === true || praticien.data?.facturer_bilans === true;
    const seances = ((s.data ?? []) as { date: string; duree_minutes: number | null; type: string }[])
      .filter(x => x.type === 'seance' || (bilans && (x.type === 'bilan' || x.type === 'bilan_initial')))
      .map((x): SeanceDuMois => ({ date: x.date, dureeMinutes: x.duree_minutes, type: x.type as SeanceDuMois['type'] }));
    return texteFactureExterne(mois, seances, tarifs);
  }, [mois]);

  const confirmer = useCallback(async (id: string, statut: 'realisee' | 'annulee'): Promise<Resultat> => {
    const { error } = await confirmerSeance(id, statut);
    return apres(error);
  }, [apres]);

  const rattacher = useCallback(async (seanceId: string, contratId: string): Promise<Resultat> => {
    const echec = erreurEcriture(await rattacherSeance(seanceId, contratId));
    return apres(echec && { message: messageErreurSeance(echec) });
  }, [apres]);

  /** Relu au moment du clic : ce qui sera regroupé est ce que la base contient, pas ce que l'écran a affiché. */
  const preparerRegroupement = useCallback(async (d: FacturesEnDouble): Promise<PlanRegroupement> => {
    const [s, k, ...t] = await Promise.all([lireSuiviSeances(mois), listerMesContrats(), ...d.lignes.map(l => chargerTarifsContrat(l.contratId))]);
    const echec = s.error ?? k.error;
    if (echec) return { erreur: echec.message };
    return planRegroupement({
      lignes: d.lignes,
      seances: ((s.data ?? []) as Record<string, unknown>[]).map(lireLigneSuivi),
      contrats: ((k.data ?? []) as Record<string, unknown>[]).map(c => ({ id: String(c.id), dateDebut: String(c.date_debut), empreinte: empreinteFacturation(c) })),
      tarifs: new Map(d.lignes.map((l, i) => [l.contratId, t[i]])),
    });
  }, [mois]);

  const regrouper = useCallback(async (plan: Exclude<PlanRegroupement, { erreur: string }>): Promise<Resultat> => {
    for (const { contratId, seanceIds } of plan.depuis) {
      const echec = erreurEcriture(await changerContratDesSeances(seanceIds, contratId, plan.versContrat));
      if (echec) return apres({ message: messageErreurSeance(echec) });
    }
    return apres(null);
  }, [apres]);

  /** Valide des brouillons Horizon l'un après l'autre (numéros définitifs) ; un refus n'arrête pas les suivants. */
  const validerHorizon = useCallback(async (choix: LigneReleve[]): Promise<BilanValidation> => {
    const ids = choix.flatMap(l => (l.facture?.statut === 'brouillon' ? [l.facture.id] : []));
    const bilan = await validerEnSerie(ids, async id => {
      const { data, error } = await validerFactureHorizon(id);
      return error ? { erreur: messageValidationLisible(error.message) } : { numero: String(data) };
    });
    recharger();
    return bilan;
  }, [recharger]);

  /** Envoie une facture Horizon par lien ; sans adresse e-mail, renvoie vers « Factures validées ». */
  const envoyer = useCallback(async (l: LigneReleve): Promise<Resultat & { destinataire?: string }> => {
    if (!l.facture) return {};
    const { data, error } = await envoyerFactureHorizon(l.facture.id, crypto.randomUUID());
    if (error) {
      const corps = await (error as { context?: Response }).context?.json?.().catch(() => null);
      const manque = corps?.code === 'email_manquant' || corps?.code === 'email_invalide';
      return { erreur: manque ? 'Pas d\'adresse e-mail valide pour ce destinataire : envoyez-la depuis « Factures validées ».' : (corps?.erreur ?? error.message) };
    }
    recharger();
    return { destinataire: String(data?.destinataire ?? '') };
  }, [recharger]);

  /** Rétablit un brouillon supprimé (2026-12-05) : il est recalculé depuis les séances du mois. */
  const restaurer = useCallback(async (l: LigneReleve): Promise<Resultat> => {
    if (!l.facture?.ecartee) return {};
    const { error } = await restaurerBrouillon(l.facture.id);
    return apres(error);
  }, [apres]);

  const nomDe = useMemo(() => (id: string) => noms[id] ?? 'Bénéficiaire', [noms]);

  return {
    lignes, payeurs, aDesStructures, enCoursIds, aConfirmer, horsFacture, rattacher, preparerRegroupement, regrouper, nomDe, chargement, erreur, recharger, marquerFacture, modifier, annulerFacturation, regler, annulerReglement,
    texteAColler, confirmer, validerHorizon, envoyer, restaurer,
  };
}
