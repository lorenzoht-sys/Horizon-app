/**
 * Une modification qui ne touche AUCUNE ligne n'est pas une réussite (22/12/2026).
 *
 * La base ne renvoie pas d'erreur dans ce cas : fiche, bilan ou séance supprimés sur un autre appareil, session
 * expirée, droits retirés. L'écran annonçait alors « enregistré » alors que rien ne l'était. L'écriture doit
 * donc demander les lignes touchées (`.select('id')`) et passer sa réponse ici.
 *
 * Rend null si l'écriture a eu lieu, sinon l'erreur à présenter.
 */
export interface ErreurEcriture { message: string; code?: string }

export const MESSAGE_LIGNE_INTROUVABLE = 'Rien n’a été enregistré : cet élément n’existe plus ou n’est plus accessible. Rechargez la page.';
export const CODE_LIGNE_INTROUVABLE = 'ligne-introuvable';

export function erreurEcriture({ data, error }: { data: readonly unknown[] | null; error: ErreurEcriture | null }): ErreurEcriture | null {
  if (error) return error;
  return data && data.length > 0 ? null : { message: MESSAGE_LIGNE_INTROUVABLE, code: CODE_LIGNE_INTROUVABLE };
}
