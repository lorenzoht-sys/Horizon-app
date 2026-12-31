// Qui paie chaque ligne de « Mon mois » (31/12/2026).
//
// Retour de Pierre : la fiche d'une structure était remplie, mais rien dans Facturation ne disait qu'une facture lui
// était destinée. La ligne portait le nom du bénéficiaire, la confirmation d'envoi aussi. Le bénéficiaire (qui reçoit
// les séances) et le payeur (qui reçoit la facture) se lisent maintenant ensemble, et la liste se filtre par payeur.
// Logique pure, testée (payeurDuMois.test.ts).

import { adresseStructureComplete, destinataireStructure, lireStructurePayeuse } from './facturationStructure';
import { lirePayeur, type TypePayeur } from './payeurContrat';
import { etatLigne, type LigneReleve } from './releveMois';

type Ligne = Record<string, unknown>;

export interface PayeurLigne {
  type: TypePayeur;
  /** Nom du payeur ; vide pour le bénéficiaire lui-même. */
  nom: string;
  structureId: string | null;
  /** Faux si la base refuserait la facture : adresse de facturation de la structure incomplète. */
  adresseComplete: boolean;
}

const BENEFICIAIRE: PayeurLigne = { type: 'beneficiaire', nom: '', structureId: null, adresseComplete: true };

/**
 * Payeur de chaque contrat. Une facture émise garde le destinataire figé à sa validation (`emis`, par identifiant de
 * facture), même si le payeur du contrat a changé depuis.
 */
export function payeursDuMois(lignes: readonly LigneReleve[], contrats: readonly Ligne[], structures: readonly Ligne[], emis: ReadonlyMap<string, Ligne>): Map<string, PayeurLigne> {
  const parContrat = new Map(contrats.map(c => [String(c.id), c]));
  const parStructure = new Map(structures.map(s => [String(s.id), lireStructurePayeuse(s)]));
  return new Map(lignes.map(l => {
    const p = lirePayeur(parContrat.get(l.contratId) ?? null);
    const fige = l.facture && emis.get(l.facture.id);
    if (fige) {
      const type: TypePayeur = fige.role === 'structure' || fige.role === 'proche' ? fige.role : 'beneficiaire';
      if (type === 'beneficiaire') return [l.contratId, BENEFICIAIRE];
      return [l.contratId, { type, nom: String(fige.nom ?? ''), structureId: type === 'structure' && p.type === 'structure' ? p.structureId : null, adresseComplete: true }];
    }
    if (p.type === 'proche') return [l.contratId, { type: 'proche', nom: p.nom, structureId: null, adresseComplete: true }];
    if (p.type !== 'structure') return [l.contratId, BENEFICIAIRE];
    const s = parStructure.get(p.structureId);
    return [l.contratId, { type: 'structure', nom: s ? destinataireStructure(s).nom : 'Une structure', structureId: p.structureId, adresseComplete: !s || adresseStructureComplete(s) }];
  }));
}

export interface FiltrePayeur { cle: string; libelle: string; nb: number }

export const cleStructure = (structureId: string) => `structure:${structureId}`;

/** Un seul groupe par ligne : la structure d'abord (elle paie, SAP ou non), puis le CESU, puis les particuliers. */
function groupe(l: LigneReleve, p: PayeurLigne | undefined): { cle: string; libelle: string; rang: number } {
  if (p?.type === 'structure') return { cle: cleStructure(p.structureId ?? p.nom), libelle: p.nom, rang: 3 };
  if (l.reglement === 'releve_structure') return { cle: 'releve', libelle: 'Structures sur relevé', rang: 4 };
  if (l.reglement === 'cesu_declaratif') return { cle: 'cesu', libelle: 'CESU', rang: 2 };
  return l.sap ? { cle: 'sap', libelle: 'Particuliers SAP', rang: 0 } : { cle: 'hors_sap', libelle: 'Particuliers hors SAP', rang: 1 };
}

/** Filtres utiles ce mois-ci, et seulement eux ; aucun s'il n'y a rien à distinguer. */
export function filtresPayeur(lignes: readonly LigneReleve[], payeurs: ReadonlyMap<string, PayeurLigne>): FiltrePayeur[] {
  const groupes = new Map<string, FiltrePayeur & { rang: number }>();
  for (const l of lignes) {
    const g = groupe(l, payeurs.get(l.contratId));
    groupes.set(g.cle, { ...g, nb: (groupes.get(g.cle)?.nb ?? 0) + 1 });
  }
  if (groupes.size < 2) return [];
  return [...groupes.values()]
    .sort((a, b) => a.rang - b.rang || a.libelle.localeCompare(b.libelle, 'fr'))
    .map(({ cle, libelle, nb }) => ({ cle, libelle, nb }));
}

export const correspondAuFiltre = (l: LigneReleve, payeurs: ReadonlyMap<string, PayeurLigne>, cle: string | null) =>
  cle === null || groupe(l, payeurs.get(l.contratId)).cle === cle;

/** Structures dont une facture du mois serait refusée faute d'adresse : une ligne par structure. */
export function structuresACompleter(lignes: readonly LigneReleve[], payeurs: ReadonlyMap<string, PayeurLigne>): { id: string; nom: string }[] {
  const vues = new Map<string, string>();
  for (const l of lignes) {
    const p = payeurs.get(l.contratId);
    if (p?.type === 'structure' && p.structureId && !p.adresseComplete && etatLigne(l) === 'a_valider') vues.set(p.structureId, p.nom);
  }
  return [...vues].map(([id, nom]) => ({ id, nom }));
}
