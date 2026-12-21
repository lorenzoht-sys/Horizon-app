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
//   - le bilan initial est comparé sur les dimensions COMMUNES aux deux bilans (relecture du
//     21/12/2026 : un premier jet « tout ou rien » faisait disparaître toute comparaison dès qu'un
//     test avait été ajouté après le bilan initial) ; les dimensions propres au bilan affiché sont
//     données à part, avec leur score, au lieu d'être forcées dans un polygone faux ;
//   - un TM6 mesuré en pas ou en tours n'est pas une distance : jamais comparé à des mètres, et la
//     note dit « mesuré en pas » au lieu de prétendre qu'il manque ;
//   - à moins de 3 dimensions, un radar n'a pas de sens (un trait ou un point) : barres à la place.

import type { Bilan, TestKey } from '../types';
import { ALL_TESTS, TEST_RADAR_LABELS } from '../data/profiles';
import { computeBergScore } from '../data/berg';
import { distanceTm6, tm6NonComparableADistance } from './tm6';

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
      /** Axes dessinés : les dimensions communes s'il y a une comparaison, sinon celles du bilan affiché. */
      axes: TestKey[];
      /** Le bilan initial est dessiné sur `axes`. */
      superposerInitial: boolean;
      /** Dimensions du bilan affiché absentes du bilan initial : données à part, avec leur score. */
      horsComparaison: TestKey[];
      /** TM6 évalué au bilan initial, mais en pas ou en tours : non comparable aux mètres. */
      tm6EnPasInitial: boolean;
    };

/**
 * Ce que le radar doit montrer pour `current`, comparé à `initial` s'il y en a un : comparaison sur
 * les dimensions communes dès qu'il y en a une ; sinon le bilan affiché seul.
 */
export function planRadar(current: Bilan, initial: Bilan | null): PlanRadar {
  const evalues = ALL_TESTS.filter(k => TEST_RADAR_LABELS[k] && axeEvalue(k, current));
  if (evalues.length === 0) return { mode: 'vide' };
  const communs = initial ? evalues.filter(k => axeEvalue(k, initial)) : [];
  const comparer = initial != null && communs.length > 0;
  const axes = comparer ? communs : evalues;
  return {
    mode: axes.length >= 3 ? 'radar' : 'barres',
    axes,
    superposerInitial: comparer,
    horsComparaison: comparer ? evalues.filter(k => !communs.includes(k)) : [],
    tm6EnPasInitial: initial != null && evalues.includes('tm6') && !communs.includes('tm6') && tm6NonComparableADistance(initial.tm6),
  };
}
