// Lien personnel d'une facture envoyée (décision du 2026-11-18, codée le 2026-12-03). Logique pure, testée
// à côté (lien.test.ts) : aucune I/O. index.ts lit la base et signe l'URL du PDF.
//
// Le jeton vient de facturation-envoi (envoi.ts : genererJeton, empreinteJeton). Les deux fonctions sont
// déployées séparément : la forme et l'empreinte sont recopiées ici, et lien.test.ts vérifie qu'elles
// restent identiques à celles de l'envoi.

/** Forme d'un jeton (43 caractères base64url, 256 bits). */
export const FORME_JETON = /^[A-Za-z0-9_-]{43}$/;

/** Durée de l'URL signée du PDF, demandée au clic : même règle que l'espace bénéficiaire. */
export const DUREE_URL_PDF_SECONDES = 60;

/** Empreinte SHA-256 (hexadécimal) : seule forme du jeton gardée en base. */
export async function empreinteJeton(jeton: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(jeton)));
  return Array.from(h, o => o.toString(16).padStart(2, '0')).join('');
}

/** Ligne du journal des envois retrouvée par l'empreinte. */
export interface EnvoiLu {
  facture_id: string;
  resultat: string;
  lien_expire_le: string | null;
}

/** Facture lue avec service_role (snapshots figés à la validation). */
export interface FactureLue {
  numero: string | null;
  type: string;
  statut: string;
  periode: string;
  total: number | string;
  echeance: string | null;
  pdf_path: string | null;
  snapshot_emetteur: Record<string, unknown> | null;
}

/** Ce que reçoit la page publique : de quoi reconnaître le document, rien de plus. */
interface FacturePublique {
  type: 'facture' | 'avoir';
  numero: string;
  periode: string;
  total: number;
  echeance: string | null;
  annulee: boolean;
  emetteur: string;
  expireLe: string;
}

type Verdict =
  | { ok: true; facture: FacturePublique; pdfPath: string }
  | { ok: false; statut: 404 | 409 | 410; erreur: string; motif: string };

// Un même message pour un jeton inconnu, un envoi en échec ou une facture redevenue invisible : ne rien
// dire de ce qui existe. Un lien expiré a son message propre (410) : la personne sait quoi demander.
const INTROUVABLE = { ok: false, statut: 404, erreur: 'Ce lien est invalide.', motif: 'introuvable' } as const;

function texte(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

/** Nom de l'émetteur affiché : « Prénom Nom — Nom commercial », ou l'un des deux. */
export function nomEmetteur(e: Record<string, unknown> | null): string {
  const s = e ?? {};
  const personne = [texte(s.prenom), texte(s.nom)].filter(Boolean).join(' ');
  const societe = texte(s.societe);
  return [personne, societe && societe !== personne ? societe : ''].filter(Boolean).join(' — ') || 'Votre praticien';
}

/** Décide si le lien donne accès au PDF, à l'instant `maintenant`. */
export function evaluerLien(envoi: EnvoiLu | null, facture: FactureLue | null, maintenant: Date): Verdict {
  if (!envoi || envoi.resultat !== 'envoye' || !envoi.lien_expire_le) return INTROUVABLE;
  if (new Date(envoi.lien_expire_le).getTime() <= maintenant.getTime()) {
    return { ok: false, statut: 410, erreur: 'Ce lien a expiré. Demandez à votre praticien de vous renvoyer le document.', motif: 'expire' };
  }
  if (!facture || facture.statut === 'brouillon' || !facture.numero) return INTROUVABLE;
  if (!facture.pdf_path) return { ok: false, statut: 409, erreur: 'Le document est en préparation : réessayez dans un instant.', motif: 'pdf_absent' };
  return {
    ok: true,
    pdfPath: facture.pdf_path,
    facture: {
      type: facture.type === 'avoir' ? 'avoir' : 'facture',
      numero: facture.numero,
      periode: String(facture.periode).slice(0, 10),
      total: Number(facture.total) || 0,
      echeance: facture.echeance ? String(facture.echeance).slice(0, 10) : null,
      annulee: facture.statut === 'annulee',
      emetteur: nomEmetteur(facture.snapshot_emetteur),
      expireLe: envoi.lien_expire_le,
    },
  };
}

/** Nom du fichier téléchargé : le numéro, rien de nominatif (même règle que l'espace bénéficiaire). */
export function nomFichier(f: Pick<FacturePublique, 'type' | 'numero'>): string {
  return `${f.type === 'avoir' ? 'Avoir' : 'Facture'}-${f.numero.replace(/[^0-9A-Za-z-]/g, '')}.pdf`;
}
