// Payeur d'un contrat (point E, étape E1) : le bénéficiaire lui-même, un proche dont les coordonnées
// figurent sur la facture et reçoivent l'e-mail d'envoi, ou une structure (2026-12-23, 20261228100000), dont la
// fiche porte l'adresse et l'e-mail de facturation (src/lib/facturationStructure.ts). Depuis le 2026-12-01 (migration 20261201130000),
// le même formulaire porte le règlement du contrat (facture, relevé d'une structure, CESU déclaratif ;
// src/lib/reglementContrat.ts).
// Logique pure, testée (payeurContrat.test.ts).
//
// Colonnes et contraintes déjà en base (migration 20261006100000) : payeur_type ∈ {beneficiaire, proche, structure} ;
// un proche exige nom, adresse et e-mail ; e-mail au format ^[^@\s]+@[^@\s]+\.[^@\s]+$. Ces contrôles
// évitent un aller-retour ; la base reste seule juge.
//
// Le payeur est FIGÉ dans la facture à sa validation (snapshot_destinataire) : le changer ne modifie ni
// les factures émises ni leur visibilité côté bénéficiaire ; il vaut pour les prochaines validations,
// brouillon du mois compris.

import { lireReglement, sansFacture, type Reglement } from './reglementContrat';

export type TypePayeur = 'beneficiaire' | 'proche' | 'structure';

export const SELECT_PAYEUR = 'payeur_type, payeur_nom, payeur_adresse, payeur_email, payeur_structure_id, reglement';

export interface FormulairePayeur {
  type: TypePayeur;
  nom: string;
  /** Adresse postale complète, sur plusieurs lignes (le PDF garde les retours à la ligne). */
  adresse: string;
  email: string;
  /** Structure payeuse ; '' pour un autre payeur. Un choix, jamais déduit du rattachement du bénéficiaire. */
  structureId: string;
  /** « facture » par défaut ; sans facture, le payeur n'a pas d'objet. */
  reglement: Reglement;
}

/**
 * « Qui paie, et comment ? » en une seule question (31/12/2026). Il y en avait deux, dans le désordre : le règlement, puis
 * « Qui reçoit la facture ? », visible seulement pour l'un des règlements.
 */
export type ModePaiement = TypePayeur | Exclude<Reglement, 'facture'>;

export const MODES_PAIEMENT: readonly { valeur: ModePaiement; titre: string; detail: string }[] = [
  { valeur: 'beneficiaire', titre: 'Le bénéficiaire', detail: 'Une facture par mois, à son nom.' },
  { valeur: 'structure', titre: 'Une structure, sur facture', detail: 'Une facture par mois, adressée à la structure.' },
  { valeur: 'proche', titre: 'Un proche', detail: 'Une facture par mois, adressée à cette personne.' },
  { valeur: 'releve_structure', titre: 'Une structure, sans facture', detail: 'Elle paie d’après son relevé ou son pointage.' },
  { valeur: 'cesu_declaratif', titre: 'Le bénéficiaire, en CESU', detail: 'Il vous déclare comme salarié : pas de facture.' },
  { valeur: 'facture_externe', titre: 'Facturé avec un autre logiciel', detail: 'Par exemple pour l’avance immédiate : pas de facture Horizon.' },
];

export const modePaiement = (f: FormulairePayeur): ModePaiement => (f.reglement === 'facture' ? f.type : f.reglement);

export function avecModePaiement(f: FormulairePayeur, mode: ModePaiement): FormulairePayeur {
  return mode === 'beneficiaire' || mode === 'proche' || mode === 'structure'
    ? { ...f, type: mode, reglement: 'facture' } : { ...f, reglement: mode };
}

export type ErreursPayeur = Partial<Record<'nom' | 'adresse' | 'email' | 'structureId', string>>;

const texte = (v: unknown): string => (typeof v === 'string' ? v : '');

export function lirePayeur(row: Record<string, unknown> | null): FormulairePayeur {
  return {
    type: row?.payeur_type === 'proche' || row?.payeur_type === 'structure' ? row.payeur_type : 'beneficiaire',
    nom: texte(row?.payeur_nom),
    adresse: texte(row?.payeur_adresse),
    email: texte(row?.payeur_email),
    structureId: texte(row?.payeur_structure_id),
    reglement: lireReglement(row?.reglement),
  };
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function validerPayeur(f: FormulairePayeur): ErreursPayeur {
  if (sansFacture(f.reglement)) return {};
  if (f.type === 'structure') return f.structureId ? {} : { structureId: 'Choisissez la structure qui paie' };
  if (f.type !== 'proche') return {};
  const e: ErreursPayeur = {};
  if (!f.nom.trim()) e.nom = 'Nom du proche requis';
  if (!f.adresse.trim()) e.adresse = 'Adresse du proche requise : elle figure sur la facture';
  if (!f.email.trim()) e.email = 'E-mail du proche requis : la facture lui est envoyée';
  else if (!EMAIL.test(f.email.trim())) e.email = 'Adresse e-mail invalide';
  return e;
}

/**
 * Colonnes à écrire, et seulement celles du règlement (jamais via contratToDb, qui réécrit tout le contrat).
 * Revenir au bénéficiaire, ou choisir un règlement sans facture, efface les coordonnées du proche : on ne
 * garde pas de données personnelles inutiles, et l'e-mail d'un ancien payeur ne peut plus servir par erreur.
 */
export function payeurVersMiseAJour(f: FormulairePayeur): Record<string, string | null> {
  const reglement = { reglement: f.reglement };
  const beneficiaire = { payeur_type: 'beneficiaire', payeur_nom: null, payeur_adresse: null, payeur_email: null, payeur_structure_id: null };
  if (f.type === 'structure' && !sansFacture(f.reglement)) return { ...beneficiaire, payeur_type: 'structure', payeur_structure_id: f.structureId, ...reglement };
  if (f.type !== 'proche' || sansFacture(f.reglement)) return { ...beneficiaire, ...reglement };
  const adresse = f.adresse.split(/\r?\n/).map(l => l.trim()).filter(Boolean).join('\n');
  return { payeur_type: 'proche', payeur_nom: f.nom.trim(), payeur_adresse: adresse, payeur_email: f.email.trim(), payeur_structure_id: null, ...reglement };
}

/** Message de la base rendu lisible (noms de contraintes de 20261006100000). */
export function messagePayeurLisible(message: string): string {
  if (/contrats_proche_requiert_coordonnees/.test(message)) return 'Un proche payeur exige un nom, une adresse et un e-mail.';
  if (/contrats_structure_payeuse_coherente|Structure payeuse introuvable/.test(message)) return 'Choisissez une de vos structures comme payeur.';
  if (/contrats_payeur_email_format/.test(message)) return 'Adresse e-mail invalide.';
  if (/contrats_payeur_type_valide/.test(message)) return 'Type de payeur invalide.';
  if (/contrats_reglement_valide/.test(message)) return 'Règlement invalide.';
  return message;
}

/** Résumé d'une ligne pour l'affichage replié. */
export function resumePayeur(f: FormulairePayeur, nomStructure = 'Une structure'): string {
  if (f.type === 'structure') return nomStructure;
  return f.type === 'proche' ? `${f.nom.trim() || 'Proche'} (proche) · ${f.email.trim()}` : 'Le bénéficiaire';
}
