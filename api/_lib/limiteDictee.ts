// 60 dictées par heure et par praticien : très au-dessus d'une journée de visites, assez bas pour qu'un compte volé ne
// puisse pas saturer le moteur. Utilise la portée 'assistant' de limites_debit, libre depuis le retrait de l'IA
// (30/12/2026) et déjà prévue par praticien : la renommer demanderait une migration pour rien.
import type { SupabaseClient } from '@supabase/supabase-js';
import { resumeErreur } from './journal.js';

const MAX = 60;
const FENETRE_MINUTES = 60;

/** Compte puis enregistre. Échec ouvert, mais journalisé : une panne du compteur ne prive pas de dictée. */
export async function dicteeAutorisee(supabase: SupabaseClient, praticienId: string): Promise<boolean> {
  const depuis = new Date(Date.now() - FENETRE_MINUTES * 60_000).toISOString();
  const { count, error } = await supabase
    .from('limites_debit')
    .select('id', { count: 'exact', head: true })
    .eq('portee', 'assistant')
    .eq('praticien_id', praticienId)
    .gte('created_at', depuis);
  if (error) console.error(`[limiteDictee] comptage impossible : ${resumeErreur(error)}`);
  if ((count ?? 0) >= MAX) return false;
  const { error: erreurAjout } = await supabase.from('limites_debit').insert({ portee: 'assistant', praticien_id: praticienId });
  if (erreurAjout) console.error(`[limiteDictee] enregistrement impossible : ${resumeErreur(erreurAjout)}`);
  return true;
}
