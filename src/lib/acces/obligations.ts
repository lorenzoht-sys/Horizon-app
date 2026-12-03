// « Mes obligations » et « Mon année » (écran unique « Facturation », 2026-12-03) : fonctions SQL de la
// migration 20261203130000, sous la RLS du praticien connecté.
import { supabase } from '../supabase';

export const lireRecapitulatif = (annee: number) => supabase.rpc('recapitulatif_activite', { p_annee: annee });

export const lirePrevisionMois = (mois: string) => supabase.rpc('prevision_mois', { p_mois: mois });
