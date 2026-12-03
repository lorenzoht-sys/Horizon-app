// Page publique /facture/<jeton> : lien personnel envoyé par e-mail à la place du PDF joint (décision du
// 2026-11-18, codée le 2026-12-03). Logique pure : lecture sans confiance de la réponse de l'Edge Function
// facture-lien et textes affichés. L'appel lui-même est dans src/lib/acces/factureLien.ts.

/** Forme d'un jeton (43 caractères base64url) : même règle que facture-lien et facturation-envoi. */
export const FORME_JETON = /^[A-Za-z0-9_-]{43}$/;

export interface FactureDuLien {
  type: 'facture' | 'avoir';
  numero: string;
  periode: string;
  total: number;
  echeance: string | null;
  annulee: boolean;
  emetteur: string;
  expireLe: string;
}

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/** Corps renvoyé par facture-lien, lu sans confiance ; null si la forme ne correspond pas. */
export function lireFactureDuLien(v: unknown): FactureDuLien | null {
  const f = (v as { facture?: Record<string, unknown> } | null)?.facture;
  if (!f || typeof f.numero !== 'string' || typeof f.periode !== 'string' || typeof f.expireLe !== 'string') return null;
  return {
    type: f.type === 'avoir' ? 'avoir' : 'facture',
    numero: f.numero,
    periode: f.periode.slice(0, 10),
    total: Number(f.total) || 0,
    echeance: typeof f.echeance === 'string' ? f.echeance.slice(0, 10) : null,
    annulee: f.annulee === true,
    emetteur: typeof f.emetteur === 'string' && f.emetteur.trim() ? f.emetteur : 'Votre praticien',
    expireLe: f.expireLe,
  };
}

/** « novembre 2026 » depuis AAAA-MM-01. */
export function moisDuLien(periode: string): string {
  const [a, m] = periode.split('-').map(Number);
  return MOIS[m - 1] ? `${MOIS[m - 1]} ${a}` : periode;
}

/** « 1 234,50 € ». */
export function montantDuLien(v: number): string {
  const [entier, dec] = Math.abs(v).toFixed(2).split('.');
  return `${v < 0 ? '-' : ''}${entier.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')},${dec} €`;
}

/** JJ/MM/AAAA, date civile de Paris (l'instant d'expiration est en UTC). */
export function dateDuLien(iso: string): string {
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' }).format(d);
}

/** Message affiché pour un refus (le message de la fonction s'il est lisible, sinon un générique). */
export function messageRefus(statut: number | undefined, erreur: unknown): string {
  if (typeof erreur === 'string' && erreur.trim() && statut !== undefined && statut < 500) return erreur;
  return 'Le document est momentanément indisponible. Réessayez dans quelques minutes.';
}
