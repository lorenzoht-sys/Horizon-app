import { getAuthHeader } from '../supabase';

/**
 * Retire les séances planifiées d'un contrat à partir de `dateMin` (fin avancée, pause, fin du contrat). Passe par le
 * serveur, qui vérifie l'accès au dossier et garde une trace. Rend le nombre de séances retirées, lève une erreur sinon.
 */
export async function supprimerSeancesPlanifiees(p: {
  contratId: string; dateMin: string; raison: 'fin_de_contrat' | 'pause'; participantId: string;
}): Promise<number> {
  const r = await fetch('/api/seances/supprimer-planifiees', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(await getAuthHeader()) },
    body: JSON.stringify({ contratIds: [p.contratId], dateMin: p.dateMin, raison: p.raison, participantId: p.participantId }),
  });
  const body = await r.json().catch(() => ({})) as { error?: string; supprimees?: number };
  if (!r.ok) throw new Error(body.error ?? 'Erreur suppression séances');
  return body.supprimees ?? 0;
}
