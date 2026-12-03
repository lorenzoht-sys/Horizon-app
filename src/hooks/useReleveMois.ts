import { useCallback, useEffect, useMemo, useState } from 'react';
import { utilisateurCourant } from '../lib/session';
import { ajouterMois } from '../lib/chiffreAffaires';
import { chargerTarifsContrat } from './useTarifsContrat';
import {
  annulerHorsHorizon, annulerReglementHorsHorizon, enregistrerHorsHorizon, lireBeneficiaires, lireReglageBilans, lireReleve,
  lireSeancesRealisees, modifierHorsHorizon, payerFactureHorizon, reglerHorsHorizon,
} from '../lib/acces/releveMois';
import {
  lireLigneReleve, moyenFactureHorizon, texteFactureExterne,
  type LigneReleve, type MoyenReglement, type SeanceDuMois,
} from '../lib/releveMois';

// Écran « Mon mois » (facturation, lot 3, 2026-12-03) : le relevé du mois (releve_facturation_mois) et les
// gestes groupés. Chaque action ne lève jamais : elle rend { erreur } avec le message de la base, qui refuse
// elle-même une double facturation (triggers du lot 2) ; le relevé est relu après chaque écriture.

type Resultat = { erreur?: string };

export function useReleveMois(mois: string) {
  const [lignes, setLignes] = useState<LigneReleve[]>([]);
  const [noms, setNoms] = useState<Record<string, string>>({});
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let annule = false;
    (async () => {
      setChargement(true);
      const [r, b] = await Promise.all([lireReleve(mois), lireBeneficiaires()]);
      if (annule) return;
      const echec = r.error ?? b.error;
      if (echec) {
        console.error('[useReleveMois] lecture :', echec);
        setErreur(echec.message);
      } else {
        setErreur(null);
        setLignes(((r.data ?? []) as Record<string, unknown>[]).map(lireLigneReleve));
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

  const nomDe = useMemo(() => (id: string) => noms[id] ?? 'Bénéficiaire', [noms]);

  return { lignes, nomDe, chargement, erreur, recharger, marquerFacture, modifier, annulerFacturation, regler, annulerReglement, texteAColler };
}
