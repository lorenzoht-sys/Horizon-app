// Onglet « Progrès » du bénéficiaire : une carte par test partagé, dès le premier bilan (24/12/2026, retour de Pierre).
//
// Avant, une carte n'existait que pour un test partagé à la fois sur le bilan initial et sur le dernier, avec un seul
// côté : rien pendant trois mois, puis « Équilibre sur un pied : 21 s » sans dire lequel. Chaque côté a maintenant sa
// ligne, et se compare à la première fois où il a été mesuré, pas forcément au bilan initial.
//
// Les valeurs arrivent déjà filtrées par le serveur (api/patient/me.ts) : un test non partagé y vaut null, il ne produit
// donc aucune carte. Rien ici ne décide de ce qui est partagé.
import type { Bilan, NotesBilan } from '../types';
import { CLES_PARTAGE, type ClePartage } from './colonnesPartage';
import { libelleNoteBienveillant } from './formulationBienveillante';
import { MESURES, memesConditions, precisionMesure, sensEvolution, texteEcart, texteMesure, type MesureBilan, type SensEvolution } from './mesuresBilan';
import { notesDuBilan } from './notesBilan';
import { testsRealises } from './partageBeneficiaire';

interface Releve { bilanId: string; date: string; valeur: number; texte: string; precision: string | null }

export interface LigneResultat {
  cle: string;
  /** « Pied droit », « Main gauche » ; null quand le test n'a qu'une mesure. */
  detail: string | null;
  /** Du plus ancien au plus récent, au moins un. */
  releves: Releve[];
  /** Entre le premier et le dernier relevé ; null avec un seul, ou si les conditions du test ont changé. */
  evolution: { sens: SensEvolution; texte: string } | null;
}

export interface CarteResultat {
  test: ClePartage;
  titre: string;
  emoji: string;
  /** Ce que ce test veut dire pour la vie de tous les jours. */
  aQuoiCaSert?: string;
  lignes: LigneResultat[];
  /** Niveau de 1 à 5 au dernier bilan qui a fait ce test, dit avec des mots choisis ; null sans norme. */
  niveau: { note: number; libelle: string } | null;
}

// Pas de texte pour la mémoire : un raccourci y serait vite inquiétant. Textes à relire par Pierre.
const PRESENTATION: Record<ClePartage, { titre: string; emoji: string; aQuoiCaSert?: string; domaine?: keyof NotesBilan }> = {
  equilibre: { titre: 'Équilibre sur un pied', emoji: '🦵', aQuoiCaSert: 'Un bon équilibre aide à éviter les chutes.', domaine: 'equilibre' },
  force: { titre: 'Force pour se lever', emoji: '💪', aQuoiCaSert: 'Des jambes fortes aident à se lever d’une chaise et à monter les escaliers.', domaine: 'force' },
  handGrip: { titre: 'Force des mains', emoji: '✊', aQuoiCaSert: 'Des mains fortes aident à porter, à ouvrir et à se tenir.', domaine: 'handGrip' },
  mobilite: { titre: 'Se lever et marcher', emoji: '🚶', aQuoiCaSert: 'Se lever, marcher et se rasseoir : plus le temps est court, mieux c’est.', domaine: 'mobilite' },
  endurance: { titre: 'Endurance', emoji: '🏃', aQuoiCaSert: 'Plus le chiffre est élevé, plus vous tenez l’effort.', domaine: 'endurance' },
  souplesse: { titre: 'Souplesse (doigts-sol)', emoji: '🤸', aQuoiCaSert: 'Être souple aide à se pencher et à mettre ses chaussures. Plus le chiffre est élevé, plus vous êtes souple.', domaine: 'souplesse' },
  marche10m: { titre: 'Marche sur 10 mètres', emoji: '👟', aQuoiCaSert: 'Plus le temps est court, plus vous marchez facilement.' },
  berg: { titre: 'Équilibre (échelle de Berg)', emoji: '⚖️', aQuoiCaSert: 'Des gestes du quotidien qui font travailler l’équilibre.' },
  tinetti: { titre: 'Équilibre et marche (Tinetti)', emoji: '⚖️', aQuoiCaSert: 'Votre équilibre et votre façon de marcher.' },
  apley: { titre: 'Souplesse des épaules', emoji: '🙆', aQuoiCaSert: 'Des épaules souples aident à s’habiller et à attraper en hauteur. Plus le chiffre est élevé, plus vos épaules sont souples.' },
  adl: { titre: 'Autonomie au quotidien', emoji: '🏠', aQuoiCaSert: 'Ce que vous faites sans aide au quotidien.' },
  memoire: { titre: 'Mémoire', emoji: '🧠' },
  moca: { titre: 'Attention et mémoire (MoCA)', emoji: '🧠' },
  eva: { titre: 'Douleur', emoji: '🌡️', aQuoiCaSert: 'Votre douleur, notée sur 10 : plus la note est basse, mieux c’est.' },
};

/** Nom de chaque test dans ses mots, pour ses écrans et ses documents. */
export const TITRES_BENEFICIAIRE = Object.fromEntries(CLES_PARTAGE.map(t => [t, PRESENTATION[t].titre])) as Record<ClePartage, string>;

function ligneResultat(m: MesureBilan, bilans: readonly Bilan[], seule: boolean): LigneResultat | null {
  const mesures = bilans.flatMap(b => { const v = m.valeur(b); return v === null ? [] : [{ b, v }]; });
  if (mesures.length === 0) return null;
  const premier = mesures[0], dernier = mesures[mesures.length - 1];
  const comparable = mesures.length > 1 && memesConditions(m, premier.b, dernier.b);
  return {
    cle: m.cle,
    // Le stepper se nomme toujours : « 240 pas » seul ne dit pas de quoi.
    detail: m.detail && (!seule || m.test === 'endurance') ? m.detail : null,
    releves: mesures.map(({ b, v }) => ({ bilanId: b.id, date: b.date, valeur: v, texte: texteMesure(m, v), precision: precisionMesure(m, b) })),
    evolution: comparable ? { sens: sensEvolution(m, premier.v, dernier.v), texte: texteEcart(m, dernier.v - premier.v) } : null,
  };
}

/** Une carte par test qui a un résultat visible dans au moins un bilan, dans l'ordre du catalogue. */
export function resultatsBeneficiaire(bilans: readonly Bilan[]): CarteResultat[] {
  const tries = [...bilans].sort((a, b) => a.date.localeCompare(b.date));
  return CLES_PARTAGE.flatMap((test): CarteResultat[] => {
    const concernes = tries.filter(b => testsRealises(b).includes(test));
    if (concernes.length === 0) return [];
    const { domaine, ...presentation } = PRESENTATION[test];
    const mesures = MESURES.filter(m => m.test === test && concernes.some(b => m.valeur(b) !== null));
    // Le dernier bilan seulement : après un test au stepper, le niveau d'une ancienne marche ne vaut plus.
    const note = domaine ? notesDuBilan(concernes[concernes.length - 1])[domaine] : undefined;
    return [{
      test, ...presentation,
      // Aucune ligne : un Berg ou un Tinetti commencé, pas fini. La carte le dit plutôt que de disparaître.
      lignes: mesures.flatMap(m => ligneResultat(m, concernes, mesures.length === 1) ?? []),
      niveau: domaine && note ? { note, libelle: libelleNoteBienveillant(domaine, note as 1 | 2 | 3 | 4 | 5) } : null,
    }];
  });
}

/** Tests en progrès sur au moins un côté, et en recul sur aucun. */
export function nombreEnProgres(cartes: readonly CarteResultat[]): number {
  return cartes.filter(c => {
    const sens = c.lignes.map(l => l.evolution?.sens);
    return sens.includes('mieux') && !sens.includes('moins');
  }).length;
}
