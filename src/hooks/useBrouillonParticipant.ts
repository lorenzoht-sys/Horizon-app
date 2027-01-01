// Saisie en cours du formulaire bénéficiaire, gardée sur l'appareil pendant 24 h : rotation du téléphone, page fermée
// par erreur. Ce qui est gardé et ce qui est repris : src/lib/brouillonFiche.ts.
import { changementsFiche, reprendreFiche, type ContenuBrouillonFiche, type RepriseFiche } from '../lib/brouillonFiche';
import { DUREE_BROUILLON_FICHE_MS, PREFIXE_BROUILLON_FICHE } from '../lib/anciennesCopies';
import { utilisateurDesBrouillons } from './useBrouillonBilan';
import type { Participant } from '../types';

// Rangée par praticien (2027-01-01), comme les brouillons de bilan : la clé d'une création valait « nouveau » pour tout
// le monde, et la fiche commencée par l'un s'ouvrait chez le suivant à se connecter sur le même ordinateur.
function cle(draftKey: string): string {
  return `${PREFIXE_BROUILLON_FICHE}${utilisateurDesBrouillons()}_${draftKey}`;
}

/** Saisie à reprendre sur cette fiche ({} pour une création), ou null. */
export function lireRepriseFiche(draftKey: string, fiche: Partial<Participant>): RepriseFiche | null {
  try {
    const brut = localStorage.getItem(cle(draftKey));
    if (!brut) return null;
    const b = JSON.parse(brut) as ContenuBrouillonFiche & { timestamp: number };
    const reprise = Date.now() - b.timestamp > DUREE_BROUILLON_FICHE_MS ? null : reprendreFiche({ data: b.data, base: b.base ?? {} }, { ...fiche });
    // Périmée ou dépassée : des données de santé n'ont rien à faire là.
    if (!reprise) localStorage.removeItem(cle(draftKey));
    return reprise;
  } catch {
    return null;
  }
}

/** Garde les champs changés depuis l'ouverture. Rien de changé : rien n'est gardé. */
export function garderFiche(draftKey: string, depart: Record<string, unknown>, actuel: Record<string, unknown>, fiche: Partial<Participant>, dejaRepris: readonly string[]): void {
  const contenu = changementsFiche(depart, actuel, { ...fiche }, dejaRepris);
  try {
    if (contenu) localStorage.setItem(cle(draftKey), JSON.stringify({ ...contenu, timestamp: Date.now() }));
    else localStorage.removeItem(cle(draftKey));
  } catch {
    // quota dépassé : non bloquant
  }
}

// Horodatage de la dernière suppression, par clé : voir la même mécanique dans
// useBrouillonBilan.ts. Empêche un formulaire qui disparaît de recréer un
// brouillon supprimé volontairement (fiche créée, « Annuler »).
const suppressions = new Map<string, number>();

export function supprimerBrouillonParticipant(draftKey: string): void {
  localStorage.removeItem(cle(draftKey));
  suppressions.set(cle(draftKey), Date.now());
}

export function brouillonParticipantSupprimeDepuis(draftKey: string, depuis: number): boolean {
  // Strictement après : une suppression suivie d'une réouverture dans la même
  // milliseconde ne doit pas empêcher de sauvegarder le formulaire rouvert.
  return (suppressions.get(cle(draftKey)) ?? 0) > depuis;
}
