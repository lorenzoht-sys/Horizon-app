// Douleur écrite par le bénéficiaire dans son espace, après une séance ou sur un exercice.
//
// Deux défauts trouvés le 23/12/2026 : ce qu'il écrivait sur un exercice (« Douleur ? Difficulté ? » lui
// demande pourtant l'écran) n'était affiché nulle part au praticien ; et la recherche du mot « mal » dans le
// commentaire de séance prenait « normal » ou « pas mal » pour une douleur.

import type { RaisonExercice, RaisonSeance } from './raisonsPatient';

/** Remarque laissée sur un exercice d'une séance, ou raison de l'avoir passé. */
export interface RemarqueExercice {
  exercice: string;
  realise: boolean;
  raison: RaisonExercice | null;
  /** Vide si seule la raison est donnée. */
  texte: string;
}

export interface DouleurSignalee {
  date: string;
  /** Les mots du bénéficiaire, précédés de l'exercice concerné. */
  texte: string;
}

// Seules les tournures sans ambiguïté sont écartées : en cas de doute, on montre. Une alerte de trop se lit en deux
// secondes, une douleur tue ne se rattrape pas. « Plus de douleur » n'y est donc pas (moins, ou davantage ?).
const SANS_DOULEUR = /\b(?:pas|aucune?s?|sans|jamais|ni)\s+(?:eu\s+)?(?:de\s+|d\s+|la\s+|une\s+)?(?:douleurs?|douloureu(?:x|ses?))\b|\bpas\s+(?:eu\s+|fait\s+|du\s+tout\s+|trop\s+)?mal\b/g;
const DOULEUR = /\bdouleurs?\b|\bdouloureu(?:x|ses?)\b|\bmal\s+(?:au|aux|a|dans|partout)\b|\b(?:ai|eu|fait|fais|faisait|avais|font)\s+(?:un peu\s+|tres\s+|encore\s+|vraiment\s+|toujours\s+)?mal\b(?!\s+(?:dormi|compris|fait|place|positionne|mange))/;

/** Vrai si le texte parle d'une douleur ressentie. */
export function parleDeDouleur(texte: string | null | undefined): boolean {
  if (!texte) return false;
  const simple = texte.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['’]/g, ' ');
  return DOULEUR.test(simple.replace(SANS_DOULEUR, ' '));
}

/** Ce que la séance dit d'une douleur, ou null. L'exercice d'abord : c'est lui qu'il faudra adapter. */
export function douleurDeLaSeance(s: {
  dateSeance: string; raison: RaisonSeance | null; commentairePatient: string | null; remarques: readonly RemarqueExercice[];
}): DouleurSignalee | null {
  const morceaux = [
    ...s.remarques.filter(r => r.raison === 'douleur' || parleDeDouleur(r.texte))
      .map(r => `${r.exercice} : ${r.texte ? `«\u00a0${r.texte}\u00a0»` : 'passé à cause d’une douleur'}`),
    ...(s.raison === 'douleur' ? ['séance pas faite à cause d’une douleur'] : []),
    ...(parleDeDouleur(s.commentairePatient) ? [`«\u00a0${s.commentairePatient}\u00a0»`] : []),
  ];
  return morceaux.length > 0 ? { date: s.dateSeance.slice(0, 10), texte: morceaux.join(' · ') } : null;
}

/** Au-delà, l'alerte quitte l'accueil ; elle reste sur la fiche, onglet Assiduité. */
export const JOURS_DOULEUR = 30;

/**
 * Douleur encore à voir avec la personne : signalée depuis sa dernière séance réalisée avec le praticien. Une fois la
 * séance suivante faite, ils en ont parlé : l'alerte s'efface seule, sans rien à cocher.
 */
export function douleurAVoir(
  douleurs: readonly DouleurSignalee[],
  seancesDuBeneficiaire: readonly { date: string; statut: string }[],
): DouleurSignalee | null {
  const derniere = seancesDuBeneficiaire.filter(s => s.statut === 'realisee').map(s => s.date).sort().at(-1) ?? '';
  // Le même jour, on ne sait pas laquelle est venue d'abord : on montre.
  return [...douleurs].filter(d => d.date >= derniere).sort((a, b) => b.date.localeCompare(a.date))[0] ?? null;
}
