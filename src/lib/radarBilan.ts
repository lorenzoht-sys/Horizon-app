// Radar fonctionnel : seulement les dimensions réellement évaluées (retour de Pierre du 20/12/2026).
//
// Avant : sur la page d'un bilan, le radar affichait toutes les dimensions (autonomie, équilibre,
// force…) et plaçait au centre, à 0, celles qui n'avaient pas été testées : `bilanAxisValue`
// remplaçait un résultat absent par 0 (ou par le pire score, 20 s au TUG). Une capacité non
// évaluée apparaissait comme une capacité nulle. Sur la fiche, les axes suivaient les tests
// « actifs » du bénéficiaire, pas ceux du bilan affiché.
//
// Règles :
//   - un axe n'apparaît que si le bilan affiché a un résultat pour ce test ;
//   - le bilan initial n'est superposé que s'il a un résultat sur TOUS ces axes ; sinon, on le dit
//     au lieu de dessiner un polygone faux ;
//   - à moins de 3 dimensions, un radar n'a pas de sens (un trait ou un point) : barres à la place.

import type { Bilan, TestKey } from '../types';
import { ALL_TESTS, TEST_RADAR_LABELS } from '../data/profiles';
import { computeBergScore } from '../data/berg';
import { distanceTm6 } from './tm6';

function renseigne(v: number | null | undefined): boolean {
  return typeof v === 'number' && Number.isFinite(v);
}

/** Vrai si le bilan a un résultat utilisable pour cet axe du radar. */
export function axeEvalue(key: TestKey, bilan: Bilan): boolean {
  switch (key) {
    case 'equilibre': return renseigne(bilan.equilibre?.droite) || renseigne(bilan.equilibre?.gauche);
    case 'chairStand': return renseigne(bilan.chairStand30);
    case 'handGrip': return renseigne(bilan.handGrip?.droite) || renseigne(bilan.handGrip?.gauche);
    case 'tug': return renseigne(bilan.tug3m);
    case 'souplesse': return renseigne(bilan.souplesse?.valeur);
    // Un TM6 en pas ou en tours n'est pas une distance : il n'a pas de place sur l'axe des mètres.
    case 'tm6': return distanceTm6(bilan.tm6) != null;
    case 'memoire': return renseigne(bilan.memoire?.dubois?.scoreMIS) || renseigne(bilan.memoire?.scoreImmediat) || renseigne(bilan.memoire?.scoreDiffere);
    case 'berg': return computeBergScore(bilan.berg) !== null;
    case 'moca': return renseigne(bilan.mocaScore);
    case 'marche10m': return renseigne(bilan.marche10m?.habituel) && (bilan.marche10m?.habituel ?? 0) > 0;
    case 'adl': return bilan.adl != null || bilan.iadl != null;
    default: return false;
  }
}

type PlanRadar =
  | { mode: 'vide' }
  | {
      mode: 'radar' | 'barres';
      axes: TestKey[];
      /** Superposer le bilan initial : seulement s'il est évalué sur tous les axes. */
      superposerInitial: boolean;
      /** Axes du bilan affiché absents du bilan initial (pour l'expliquer). */
      absentsInitial: TestKey[];
    };

/** Ce que le radar doit montrer pour `current`, comparé à `initial` s'il y en a un. */
export function planRadar(current: Bilan, initial: Bilan | null): PlanRadar {
  const axes = ALL_TESTS.filter(k => TEST_RADAR_LABELS[k] && axeEvalue(k, current));
  if (axes.length === 0) return { mode: 'vide' };
  const absentsInitial = initial ? axes.filter(k => !axeEvalue(k, initial)) : [];
  return {
    mode: axes.length >= 3 ? 'radar' : 'barres',
    axes,
    superposerInitial: initial != null && absentsInitial.length === 0,
    absentsInitial,
  };
}
