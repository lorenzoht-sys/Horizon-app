// Ce qui figure sur les factures adressées à une structure (2026-12-23, migration 20261228100000).
//
// Une seule fiche par structure, reprise par tous les contrats qu'elle paie : rien à ressaisir par contrat. Elle
// est figée dans chaque facture à sa validation (snapshot_destinataire). Seule l'adresse est exigée, comme par
// valider_facture ; sans raison sociale ni e-mail propres, la facture prend le nom et l'e-mail de contact.
// Logique pure, testée (facturationStructure.test.ts). La base reste seule juge.

import { normaliserSiret, validerSiret } from './siret';

export const SELECT_FACTURATION_STRUCTURE =
  'id, nom, adresse, contact_email, raison_sociale, siret, facturation_rue, facturation_code_postal, facturation_ville, ' +
  'facturation_email, facturation_delai_jours, facturation_mentions';

export interface FacturationStructure {
  raisonSociale: string;
  siret: string;
  rue: string;
  codePostal: string;
  ville: string;
  email: string;
  /** Jours, en texte pour la saisie ; vide = délai du profil de facturation. */
  delai: string;
  /** Bon de commande, convention, service… imprimé tel quel. */
  mentions: string;
}

export interface StructurePayeuse {
  id: string;
  nom: string;
  contactEmail: string;
  /** Adresse libre de la fiche, pour préremplir (saisieInitiale). */
  adresse: string;
  facturation: FacturationStructure;
}

export type ErreursFacturationStructure = Partial<Record<keyof FacturationStructure, string>>;

const MENTIONS_MAX = 300;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const texte = (v: unknown): string => (typeof v === 'string' ? v : '');

export function lireStructurePayeuse(row: Record<string, unknown>): StructurePayeuse {
  return {
    id: texte(row.id),
    nom: texte(row.nom),
    contactEmail: texte(row.contact_email),
    adresse: texte(row.adresse),
    facturation: {
      raisonSociale: texte(row.raison_sociale),
      siret: texte(row.siret),
      rue: texte(row.facturation_rue),
      codePostal: texte(row.facturation_code_postal),
      ville: texte(row.facturation_ville),
      email: texte(row.facturation_email),
      delai: row.facturation_delai_jours == null ? '' : String(row.facturation_delai_jours),
      mentions: texte(row.facturation_mentions),
    },
  };
}

/** Formulaire à l'ouverture : l'adresse déjà connue (« 3 rue X, 00000 Ville ») est proposée, pas à retaper. */
export function saisieInitiale(s: StructurePayeuse): FacturationStructure {
  const f = s.facturation;
  if (f.rue || f.codePostal || f.ville) return f;
  const m = /^(.*?)[,\s]*\b(\d{5})\s+(.+)$/s.exec(s.adresse.trim());
  return m ? { ...f, rue: m[1].trim(), codePostal: m[2], ville: m[3].trim() } : { ...f, rue: s.adresse.trim() };
}

export function validerFacturationStructure(f: FacturationStructure): ErreursFacturationStructure {
  const e: ErreursFacturationStructure = {};
  if (!f.rue.trim()) e.rue = 'Adresse requise : elle figure sur la facture';
  if (!f.codePostal.trim()) e.codePostal = 'Code postal requis';
  if (!f.ville.trim()) e.ville = 'Ville requise';
  if (f.siret.trim() && !validerSiret(f.siret).valide) e.siret = 'SIRET invalide : vérifiez les 14 chiffres';
  if (f.email.trim() && !EMAIL.test(f.email.trim())) e.email = 'Adresse e-mail invalide';
  const delai = f.delai.trim();
  if (delai && (!/^\d+$/.test(delai) || Number(delai) > 60)) e.delai = 'Nombre de jours, de 0 à 60';
  if (f.mentions.trim().length > MENTIONS_MAX) e.mentions = `${MENTIONS_MAX} caractères au plus`;
  return e;
}

export function facturationStructureVersMiseAJour(f: FacturationStructure) {
  const ouNull = (v: string) => v.trim() || null;
  return {
    raison_sociale: ouNull(f.raisonSociale),
    siret: normaliserSiret(f.siret) || null,
    facturation_rue: ouNull(f.rue),
    facturation_code_postal: ouNull(f.codePostal),
    facturation_ville: ouNull(f.ville),
    facturation_email: ouNull(f.email),
    facturation_delai_jours: f.delai.trim() ? Number(f.delai.trim()) : null,
    facturation_mentions: ouNull(f.mentions),
  };
}

/** Même règle que valider_facture : sans adresse complète, la facture serait refusée. */
export function adresseStructureComplete(s: StructurePayeuse): boolean {
  const f = s.facturation;
  return [f.rue, f.codePostal, f.ville].every(v => v.trim() !== '');
}

/** Destinataire tel qu'il sera imprimé, et l'adresse e-mail qui recevra la facture. */
export function destinataireStructure(s: StructurePayeuse): { nom: string; adresse: string[]; email: string } {
  const f = s.facturation;
  return {
    nom: f.raisonSociale.trim() || s.nom,
    adresse: [f.rue, `${f.codePostal} ${f.ville}`].map(l => l.trim()).filter(Boolean),
    email: f.email.trim() || s.contactEmail,
  };
}
