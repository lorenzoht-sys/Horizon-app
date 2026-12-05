// « Appliquer une remise » sur un brouillon de facture (proposition de Pierre du 2026-12-05, premier temps
// retenu par Lorenzo : SANS migration). La base refuse toute ligne négative (lignes_facture_prix_positif,
// 20261006100100) : une remise ne peut donc pas être une ligne à part. Elle est portée par les lignes
// elles-mêmes : le prix baisse, et le libellé dit la remise et son montant, imprimés tels quels sur le PDF
// en présentation détaillée. Exemple : « Séance du 03/11/2026 à 10:00 (1 h) — remise 10 % (fidélité) : −4,50 € ».
//
// Ce format est lu en retour (remisesDeLignes) pour afficher « Avant remise / Remise / Net à payer » : il ne
// doit pas changer sans adapter la lecture. Logique pure, testée (remiseFacture.test.ts). La version complète
// (vraie ligne « Remise », encadré sur le PDF) demandera une migration : prévue après la bascule HDS.

import { lireNombre, type LigneEdition } from './brouillonModifiable';

export type TypeRemise = 'pourcentage' | 'montant' | 'offertes' | 'prestation';

export const MOTIFS_REMISE = ['Geste commercial', 'Fidélité', 'Offre exceptionnelle', 'Dédommagement'] as const;

interface DemandeRemise {
  type: TypeRemise;
  /** Pourcentage (« 10 ») ou montant en euros (« 20 »), saisis à la française. Sans objet pour « offertes ». */
  valeur: string;
  /** « prestation » : la remise porte sur un montant (true) ou un pourcentage (false). */
  enMontant?: boolean;
  /** Lignes visées (« offertes » : une ou plusieurs ; « prestation » : une seule). */
  cles?: string[];
  motif: string;
}

interface ResultatRemise {
  lignes: LigneEdition[];
  /** Remise réellement appliquée, en euros (les arrondis au centime peuvent l'écarter d'un ou deux centimes). */
  remise: number;
}

const centimes = (n: number) => Math.round(n * 100);
const enEuros = (c: number) => (c / 100).toFixed(2).replace('.', ',');
/** « 45 » ou « 22,5 » : la forme saisie dans les champs de la fenêtre. */
const enChamp = (c: number) => String(c / 100).replace('.', ',');

function montantLigne(l: LigneEdition): number | null {
  const q = lireNombre(l.quantite, false);
  const p = lireNombre(l.prixUnitaire, true);
  return q === null || p === null ? null : centimes(q * p);
}

function suffixe(quoi: string, motif: string, reductionCentimes: number): string {
  const m = motif.trim();
  return ` — ${quoi}${m ? ` (${m})` : ''} : −${enEuros(reductionCentimes)} €`;
}

/**
 * Baisse le prix unitaire d'une ligne pour retirer au plus `reduction` centimes de son montant, au centime près
 * sur le prix. Rend la ligne modifiée et la réduction réelle (0 si la ligne est déjà à 0).
 */
function baisser(l: LigneEdition, reduction: number, quoi: string, motif: string): { ligne: LigneEdition; reduction: number } {
  const q = lireNombre(l.quantite, false) as number;
  const p = centimes(lireNombre(l.prixUnitaire, true) as number);
  const avant = Math.round(q * p);
  const prix = Math.max(0, Math.round(p - reduction / q));
  const reelle = avant - Math.round(q * prix);
  if (reelle <= 0) return { ligne: l, reduction: 0 };
  return { ligne: { ...l, prixUnitaire: enChamp(prix), libelle: `${l.libelle.trim()}${suffixe(quoi, motif, reelle)}` }, reduction: reelle };
}

export function erreurRemise(lignes: LigneEdition[], d: DemandeRemise): string | null {
  if (lignes.some(l => montantLigne(l) === null)) return 'Corrigez d\'abord les lignes signalées.';
  const total = lignes.reduce((s, l) => s + (montantLigne(l) ?? 0), 0);
  if (total <= 0) return 'La facture est déjà à 0 €.';
  if (d.type === 'offertes') {
    if (!d.cles?.length) return 'Cochez la ou les séances offertes.';
    return null;
  }
  if (d.type === 'prestation' && d.cles?.length !== 1) return 'Choisissez la prestation remisée.';
  const v = lireNombre(d.valeur, false);
  const enMontant = d.type === 'montant' || (d.type === 'prestation' && d.enMontant);
  if (v === null) return enMontant ? 'Indiquez un montant, par exemple 20.' : 'Indiquez un pourcentage, par exemple 10.';
  if (!enMontant && v >= 100) return 'Un pourcentage est inférieur à 100. Pour tout offrir, choisissez « Séances offertes ».';
  const base = d.type === 'prestation' ? (montantLigne(lignes.find(l => l.cle === d.cles?.[0]) as LigneEdition) ?? 0) : total;
  if (enMontant && centimes(v) > base) return `La remise dépasse le montant concerné (${enEuros(base)} €).`;
  return null;
}

/** Applique la remise demandée aux lignes ; null si la demande est invalide (voir erreurRemise). */
export function appliquerRemise(lignes: LigneEdition[], d: DemandeRemise): ResultatRemise | null {
  if (erreurRemise(lignes, d)) return null;
  const v = lireNombre(d.valeur, false) ?? 0;

  if (d.type === 'offertes') {
    // Prix à 0 : la ligne (et donc la séance, toujours réalisée dans l'agenda) reste sur la facture.
    let remise = 0;
    const res = lignes.map(l => {
      if (!d.cles?.includes(l.cle)) return l;
      const r = baisser(l, montantLigne(l) ?? 0, 'offerte', d.motif);
      remise += r.reduction;
      return r.ligne;
    });
    return { lignes: res, remise: remise / 100 };
  }

  if (d.type === 'prestation') {
    const cle = d.cles?.[0];
    let remise = 0;
    const res = lignes.map(l => {
      if (l.cle !== cle) return l;
      const m = montantLigne(l) ?? 0;
      const voulu = d.enMontant ? centimes(v) : Math.round(m * v / 100);
      const r = baisser(l, voulu, d.enMontant ? 'remise' : `remise ${String(v).replace('.', ',')} %`, d.motif);
      remise += r.reduction;
      return r.ligne;
    });
    return { lignes: res, remise: remise / 100 };
  }

  // Remise globale : répartie sur toutes les lignes à proportion de leur montant ; le dernier centime d'écart
  // d'arrondi est repris, si possible, sur une ligne de quantité 1.
  const montants = lignes.map(l => montantLigne(l) ?? 0);
  const total = montants.reduce((s, m) => s + m, 0);
  const voulu = d.type === 'pourcentage' ? Math.round(total * v / 100) : centimes(v);
  const quoi = d.type === 'pourcentage' ? `remise ${String(v).replace('.', ',')} %` : 'remise';
  let remise = 0;
  const res: LigneEdition[] = lignes.map((l, i) => {
    if (montants[i] <= 0) return l;
    const r = baisser(l, Math.round(voulu * montants[i] / total), quoi, d.motif);
    remise += r.reduction;
    return r.ligne;
  });
  const ecart = voulu - remise;
  if (ecart !== 0) {
    const i = res.findIndex((l, j) => montants[j] > 0 && lireNombre(l.quantite, false) === 1);
    if (i >= 0) {
      // On repart de la ligne d'origine pour un seul suffixe, avec la réduction corrigée.
      const origine = lignes[i];
      const dejaRetire = montants[i] - (montantLigne(res[i]) ?? 0);
      const r = baisser(origine, dejaRetire + ecart, quoi, d.motif);
      remise += r.reduction - dejaRetire;
      res[i] = r.ligne;
    }
  }
  return { lignes: res, remise: remise / 100 };
}

const MARQUE = / — (?:offerte|remise)[^:]*: −(\d+(?:,\d{2})?) €/g;

/** Total des remises écrites dans les libellés (format de appliquerRemise), en euros. */
export function remisesDeLignes(lignes: { libelle: string }[]): number {
  let c = 0;
  for (const l of lignes) {
    for (const m of l.libelle.matchAll(MARQUE)) c += centimes(Number(m[1].replace(',', '.')));
  }
  return c / 100;
}
