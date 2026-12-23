// Jours fériés du praticien : la base fait foi, un cache local évite une lecture à chaque écran (23/12/2026).
//
// Même principe que settings_praticien, dans une clé à part : l'écran du profil réécrit son cache en entier et
// remettrait d'anciens jours. Rempli à l'ouverture de session (hydraterSettingsPraticien), effacé à la déconnexion.
import { supabase } from './supabase';
import { erreurEcriture } from './ecritureCiblee';
import { FERIES_PAR_DEFAUT, lireReglagesFeries, type ReglagesFeries } from './joursFeries';

const CLE = 'feries_praticien';
const abonnes = new Set<() => void>();
let brutLu: string | null = null;
let valeur: ReglagesFeries = FERIES_PAR_DEFAUT;

/** Réglage en cours ; la même référence tant que rien ne change (useSyncExternalStore). */
export function reglagesFeries(): ReglagesFeries {
  let brut: string | null = null;
  try { brut = localStorage.getItem(CLE); } catch { /* stockage indisponible : réglage par défaut */ }
  if (brut !== brutLu) {
    brutLu = brut;
    try { valeur = brut ? lireReglagesFeries(JSON.parse(brut)) : FERIES_PAR_DEFAUT; } catch { valeur = FERIES_PAR_DEFAUT; }
  }
  return valeur;
}

export function ecouterReglagesFeries(rappel: () => void): () => void {
  abonnes.add(rappel);
  return () => { abonnes.delete(rappel); };
}

const versColonnes = (r: ReglagesFeries) => ({ feries_territoire: r.territoire, feries_non_travailles: [...r.nonTravailles] });

/** `null` : efface le cache (changement de compte). */
export function ecrireCacheFeries(r: ReglagesFeries | null): void {
  try {
    if (r) localStorage.setItem(CLE, JSON.stringify(versColonnes(r)));
    else localStorage.removeItem(CLE);
  } catch { /* stockage indisponible : la base garde le réglage */ }
  abonnes.forEach(f => f());
}

/** Base d'abord, cache ensuite. Vrai si c'est enregistré. */
export async function enregistrerReglagesFeries(r: ReglagesFeries, praticienId: string): Promise<boolean> {
  const erreur = erreurEcriture(await supabase.from('praticiens').update(versColonnes(r)).eq('id', praticienId).select('id'));
  if (erreur) { console.error('[reglagesFeries]', erreur.message); return false; }
  ecrireCacheFeries(r);
  return true;
}
