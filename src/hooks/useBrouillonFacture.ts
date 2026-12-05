import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { utilisateurCourant } from '../lib/session';
import {
  SELECT_BROUILLON_EDITION, SELECT_PROFIL, lireBrouillon, lireProfil, messageValidationLisible,
  type FactureBrouillon, type ProfilFacturation,
} from '../lib/facturesAValider';
import type { LigneEnvoyee } from '../lib/brouillonModifiable';

// Fenêtre « Aperçu de la facture » (2026-12-05) : UN brouillon, relu de la base à chaque ouverture et après
// chaque geste. Tout passe sous la RLS du praticien connecté ; les fonctions de la migration 20261205100000
// (modifier_brouillon_facture, retablir_brouillon_automatique) contrôlent elles-mêmes le propriétaire et le
// statut. Chaque action rend { erreur } avec le message de la base, sans lever.

type Resultat = { erreur?: string };

export function useBrouillonFacture(factureId: string) {
  const [facture, setFacture] = useState<FactureBrouillon | null>(null);
  const [statut, setStatut] = useState<string | null>(null);
  const [profil, setProfil] = useState<ProfilFacturation | null>(null);
  const [nomEmetteur, setNomEmetteur] = useState<{ nom: string; prenom: string; siret: string | null } | null>(null);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let annule = false;
    (async () => {
      setChargement(true);
      const user = await utilisateurCourant();
      if (annule) return;
      if (!user) { setErreur('Session expirée'); setChargement(false); return; }
      const [f, p] = await Promise.all([
        supabase.from('factures').select(`${SELECT_BROUILLON_EDITION}, statut`).eq('id', factureId).eq('praticien_id', user.id).maybeSingle(),
        supabase.from('praticiens').select(`${SELECT_PROFIL}, prenom`).eq('id', user.id).maybeSingle(),
      ]);
      if (annule) return;
      if (f.error || p.error) {
        setErreur((f.error ?? p.error)?.message ?? 'Lecture impossible');
      } else if (!f.data) {
        // Brouillon retiré entre-temps (plus aucune séance, règlement changé) ou validé ailleurs.
        setFacture(null);
        setErreur('Cette facture n\'existe plus en brouillon.');
      } else {
        const brut = f.data as unknown as Record<string, unknown>;
        setErreur(null);
        setFacture(lireBrouillon(brut));
        setStatut(String(brut.statut ?? ''));
        const pr = (p.data ?? null) as Record<string, unknown> | null;
        setProfil(lireProfil(pr));
        setNomEmetteur(pr ? { nom: String(pr.nom ?? ''), prenom: String(pr.prenom ?? ''), siret: (pr.siret as string | null) ?? null } : null);
      }
      setChargement(false);
    })();
    return () => { annule = true; };
  }, [factureId, version]);

  const recharger = useCallback(() => setVersion(v => v + 1), []);

  /** Remplace les lignes du brouillon. `totalAttendu` : le total TTC affiché ; la base refuse tout écart. */
  const enregistrer = useCallback(async (lignes: LigneEnvoyee[], totalAttendu: number): Promise<Resultat> => {
    const { error } = await supabase.rpc('modifier_brouillon_facture', {
      p_facture_id: factureId, p_lignes: lignes, p_total_attendu: totalAttendu,
    });
    recharger();
    return error ? { erreur: error.message } : {};
  }, [factureId, recharger]);

  /** Efface la modification à la main : le brouillon est recalculé depuis les séances. */
  const retablir = useCallback(async (): Promise<Resultat & { retire?: boolean }> => {
    const { data, error } = await supabase.rpc('retablir_brouillon_automatique', { p_facture_id: factureId });
    if (error) return { erreur: error.message };
    if (data == null) return { retire: true };
    recharger();
    return {};
  }, [factureId, recharger]);

  /**
   * « Cette séance n'a pas eu lieu » : la séance passe « annulée » dans l'agenda, et le brouillon automatique
   * la retire tout seul (trigger de 20261011100000). Garde : seulement une séance encore « réalisée ».
   */
  const annulerSeance = useCallback(async (seanceId: string): Promise<Resultat> => {
    const { data, error } = await supabase.from('seances').update({ statut: 'annulee' }).eq('id', seanceId).eq('statut', 'realisee').select('id');
    if (error) return { erreur: error.message };
    if (!data?.length) return { erreur: 'Séance introuvable ou déjà modifiée' };
    recharger();
    return {};
  }, [recharger]);

  /** Valide le brouillon (numéro définitif). */
  const valider = useCallback(async (): Promise<Resultat & { numero?: string }> => {
    const { data, error } = await supabase.rpc('valider_facture', { p_facture_id: factureId });
    if (error) return { erreur: messageValidationLisible(error.message) };
    return { numero: String(data) };
  }, [factureId]);

  return { facture, statut, profil, nomEmetteur, chargement, erreur, recharger, enregistrer, retablir, annulerSeance, valider };
}
