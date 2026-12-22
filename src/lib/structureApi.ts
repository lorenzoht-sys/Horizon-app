// Client fetch pour /api/structure/data (T5 — sécurisation Horizon).
// Remplace l'accès Supabase anonyme par token (createStructurePortailClient) :
// le token est transmis dans l'en-tête "x-structure-token" et validé côté
// serveur (clé service_role, jamais exposée ici).

interface StructureDataResponse {
  structure: { id: string; nom: string; actif: boolean };
  praticien: { prenom: string; nom: string; titre?: string | null; email?: string | null; telephone?: string | null } | null;
  participants: Record<string, unknown>[];
  seances: Record<string, unknown>[];
  documents: Record<string, unknown>[];
  // Ajoutés le 02/12/2026 (cours collectifs et suivi des bilans) : facultatifs, pour qu'un front
  // déployé avant la route continue d'afficher ce qu'il affichait.
  cours?: { id: string; date: string; statut: 'planifie' | 'realise' | 'annule'; heure_debut?: string; duree_minutes?: number; titre?: string | null }[];
  presences?: { cours_id: string; participant_id: string; statut_presence: 'present' | 'absent' | 'excuse' }[];
  suiviBilans?: { participant_id: string; suivi: string | null; frequence_mois: number | null; date_ponctuel: string | null }[];
  bilansPlanifies?: { participant_id: string; date: string }[];
}

export async function fetchStructureData(token: string): Promise<{ ok: true; data: StructureDataResponse } | { ok: false; motif: 'refuse' | 'indisponible' }> {
  try {
    const res = await fetch('/api/structure/data', {
      headers: { 'x-structure-token': token },
    });
    // Seul un refus du lien (401) dit que le lien ne vaut plus rien. Une panne ou une limite passagère ne doit pas
    // l'annoncer : la structure redemanderait un lien qui fonctionne (22/12/2026).
    if (!res.ok) return { ok: false, motif: res.status === 401 ? 'refuse' : 'indisponible' };
    return { ok: true, data: await res.json() };
  } catch {
    return { ok: false, motif: 'indisponible' };
  }
}
