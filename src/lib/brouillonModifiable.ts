// Aperçu et modification à la main d'un brouillon de facture (demande de Pierre du 2026-12-05 : « tout est
// automatique, mais un peu trop » ; il veut voir chaque facture avant de la valider et pouvoir la corriger,
// par exemple une séance notée 2 h dont 1 h seulement a été faite).
//
// Logique pure, testée (brouillonModifiable.test.ts) : passage des lignes en champs de saisie, lecture des
// nombres saisis à la française, contrôles, totaux. Les règles sont celles de la base
// (modifier_brouillon_facture, migration 20261205100000), qui reste seule juge : montant d'une ligne arrondi
// au centime, TVA du régime du praticien sur le total HT, arrondie une fois.

import type { FactureBrouillon, LigneBrouillon, ProfilFacturation } from './facturesAValider';

export interface LigneEdition {
  /** Clé React stable, y compris pour une ligne ajoutée. */
  cle: string;
  /** Ligne existante (garde sa séance et son tarif en base) ; null pour une ligne ajoutée. */
  id: string | null;
  seanceId: string | null;
  libelle: string;
  quantite: string;
  prixUnitaire: string;
}

/** Ligne envoyée à modifier_brouillon_facture. */
export interface LigneEnvoyee {
  id?: string;
  libelle: string;
  quantite: number;
  prix_unitaire: number;
}

const enTexte = (n: number) => String(n).replace('.', ',');

export function versEdition(lignes: LigneBrouillon[]): LigneEdition[] {
  return lignes.map(l => ({
    cle: l.id,
    id: l.id,
    seanceId: l.seanceId ?? null,
    libelle: l.libelle,
    quantite: enTexte(l.quantite),
    prixUnitaire: enTexte(l.prixUnitaire),
  }));
}

let compteur = 0;
export function ligneLibre(): LigneEdition {
  compteur += 1;
  return { cle: `nouvelle-${compteur}`, id: null, seanceId: null, libelle: '', quantite: '1', prixUnitaire: '' };
}

/**
 * Nombre saisi à la française (« 0,5 », « 45 € », « 1 234,50 ») : au plus deux décimales, sinon null.
 * `zeroAdmis` : un prix peut valoir 0 (geste offert), pas une quantité.
 */
export function lireNombre(saisie: string, zeroAdmis: boolean): number | null {
  const propre = saisie.replace(/[\s  €]/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(propre)) return null;
  const n = Number(propre);
  if (!Number.isFinite(n) || n > 99999) return null;
  if (n === 0 && !zeroAdmis) return null;
  return n;
}

const centimes = (n: number) => Math.round(n * 100);

/** Montant d'une ligne en euros, arrondi au centime comme la base ; null si la saisie est invalide. */
export function montantEdition(l: LigneEdition): number | null {
  const q = lireNombre(l.quantite, false);
  const p = lireNombre(l.prixUnitaire, true);
  if (q === null || p === null) return null;
  return Math.round(q * p * 100) / 100;
}

type ErreursEdition = Record<string, string>;

/** Contrôles de la base, pour prévenir sur place : libellé, quantité, prix ; au moins une ligne. */
export function controlerEdition(lignes: LigneEdition[]): { erreurs: ErreursEdition; global: string | null } {
  const erreurs: ErreursEdition = {};
  for (const l of lignes) {
    if (!l.libelle.trim()) erreurs[l.cle] = 'Libellé obligatoire';
    else if (l.libelle.trim().length > 300) erreurs[l.cle] = 'Libellé trop long (300 caractères au plus)';
    else if (lireNombre(l.quantite, false) === null) erreurs[l.cle] = 'Quantité invalide (ex. 1 ou 0,5)';
    else if (lireNombre(l.prixUnitaire, true) === null) erreurs[l.cle] = 'Prix invalide (ex. 45 ou 22,50)';
  }
  return { erreurs, global: lignes.length === 0 ? 'La facture doit garder au moins une ligne.' : null };
}

/** Taux de TVA appliqué par la base : celui du profil si assujetti, sinon 0. */
function tauxTva(profil: ProfilFacturation | null): number {
  return profil?.regimeTva === 'assujetti' ? Number(profil.tauxTva ?? 0) : 0;
}

/** Totaux tels que la base les calculera (lignes invalides comptées pour 0 : le bouton est alors bloqué). */
export function totauxEdition(lignes: LigneEdition[], profil: ProfilFacturation | null): { ht: number; tva: number; ttc: number } {
  const ht = lignes.reduce((s, l) => s + centimes(montantEdition(l) ?? 0), 0);
  const tva = Math.round(ht * tauxTva(profil) / 100);
  return { ht: ht / 100, tva: tva / 100, ttc: (ht + tva) / 100 };
}

/** Lignes à envoyer, dans l'ordre affiché ; null si une saisie est invalide. */
export function lignesAEnvoyer(lignes: LigneEdition[]): LigneEnvoyee[] | null {
  const { erreurs, global } = controlerEdition(lignes);
  if (global || Object.keys(erreurs).length > 0) return null;
  return lignes.map(l => ({
    ...(l.id ? { id: l.id } : {}),
    libelle: l.libelle.trim(),
    quantite: lireNombre(l.quantite, false) as number,
    prix_unitaire: lireNombre(l.prixUnitaire, true) as number,
  }));
}

/** Vrai si la saisie diffère des lignes d'origine (pour proposer « Enregistrer » à bon escient). */
export function editionModifiee(origine: LigneBrouillon[], lignes: LigneEdition[]): boolean {
  if (origine.length !== lignes.length) return true;
  return lignes.some((l, i) => {
    const o = origine[i];
    return l.id !== o.id || l.libelle.trim() !== o.libelle
      || lireNombre(l.quantite, false) !== o.quantite || lireNombre(l.prixUnitaire, true) !== o.prixUnitaire;
  });
}

/** « le 5 décembre à 14 h 03 » (heure de Paris), pour « Modifiée à la main … ». */
export function quandModifiee(horodatage: string): string {
  const d = new Date(horodatage);
  if (Number.isNaN(d.getTime())) return '';
  const jour = d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'Europe/Paris' });
  const heure = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' }).replace(':', ' h ');
  return `le ${jour} à ${heure}`;
}

/** Destinataire imprimé sur la facture : le proche ou la structure qui paie s'il y en a un, sinon le bénéficiaire. */
export function destinataireApercu(f: Pick<FactureBrouillon, 'beneficiaire' | 'payeur'>): { nom: string; adresse: string[] } {
  if (f.payeur && f.payeur.type !== 'beneficiaire' && f.payeur.nom.trim()) {
    return { nom: f.payeur.nom.trim(), adresse: f.payeur.adresse.split('\n').map(x => x.trim()).filter(Boolean) };
  }
  const b = f.beneficiaire;
  return {
    nom: `${b.prenom} ${b.nom}`.trim() || 'Bénéficiaire',
    adresse: [b.adresseRue, [b.adresseCodePostal, b.adresseVille].filter(Boolean).join(' ')].map(x => (x ?? '').trim()).filter(Boolean),
  };
}
