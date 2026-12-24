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
import { computeBergScore, BERG_ITEMS } from '../data/berg';
import { NORMS } from '../data/norms';
import { bergComplet } from './mesuresBilan';
import { distanceTm6, tm6NonComparableADistance } from './tm6';

/** Mots du bénéficiaire ; « Force MI » ou « TUG » ne lui disent rien. */
export const AXES_BENEFICIAIRE: Partial<Record<TestKey, string>> = {
  equilibre: 'Équilibre', chairStand: 'Jambes', handGrip: 'Mains', tug: 'Se lever, marcher', souplesse: 'Souplesse',
  tm6: 'Endurance', memoire: 'Mémoire', berg: 'Équilibre (Berg)', adl: 'Autonomie', marche10m: 'Vitesse', moca: 'Attention',
};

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
    // Un Berg entamé donnerait une capacité trop basse (24/12/2026).
    case 'berg': return bergComplet(bilan);
    case 'moca': return renseigne(bilan.mocaScore);
    case 'marche10m': return renseigne(bilan.marche10m?.habituel) && (bilan.marche10m?.habituel ?? 0) > 0;
    case 'adl': return bilan.adl != null || bilan.iadl != null;
    default: return false;
  }
}

const borner = (v: number) => Math.max(0, Math.min(100, v));
/** 0 à 100 entre les bornes de NORMS ; le TUG y est écrit à l'envers (moins de temps = mieux). */
function echelle(cle: keyof typeof NORMS, v: number): number {
  const { min, max } = NORMS[cle];
  return borner(((v - min) / (max - min)) * 100);
}
/** Moyenne des côtés MESURÉS (21/12/2026) : un seul côté saisi divisait le score par deux. */
function moyenneMesuree(valeurs: (number | null | undefined)[]): number {
  const ok = valeurs.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  return ok.length > 0 ? ok.reduce((a, b) => a + b, 0) / ok.length : 0;
}

/** Position d'un bilan sur un axe, de 0 (centre) à 100. À n'appeler que pour un axe évalué (axeEvalue). */
export function valeurAxe(key: TestKey, bilan: Bilan): number {
  switch (key) {
    case 'equilibre': return Math.round(echelle('equilibre', moyenneMesuree([bilan.equilibre?.droite, bilan.equilibre?.gauche])));
    case 'chairStand': return Math.round(echelle('chairStand30', bilan.chairStand30 ?? 0));
    case 'handGrip': return Math.round(echelle('handGrip', moyenneMesuree([bilan.handGrip?.droite, bilan.handGrip?.gauche])));
    case 'tug': return Math.round(echelle('tug3m', bilan.tug3m ?? NORMS.tug3m.min));
    case 'souplesse': return Math.round(echelle('souplesse', bilan.souplesse?.valeur ?? NORMS.souplesse.min));
    case 'tm6': return Math.round(echelle('tm6', distanceTm6(bilan.tm6) ?? 0));
    case 'memoire': {
      const mis = bilan.memoire?.dubois?.scoreMIS;
      return Math.round(mis != null ? mis * 10 : echelle('memoire', moyenneMesuree([bilan.memoire?.scoreImmediat, bilan.memoire?.scoreDiffere])));
    }
    case 'berg': return Math.round(((computeBergScore(bilan.berg) ?? 0) / (BERG_ITEMS.length * 4)) * 100);
    case 'moca': return Math.round(((bilan.mocaScore ?? 0) / 30) * 100);
    case 'marche10m': {
      const h = bilan.marche10m?.habituel;
      return h && h > 0 ? Math.round(borner(((10 / h) / 2) * 100)) : 0;
    }
    case 'adl': {
      // Sur ce qui a été rempli : 6/6 aux gestes du quotidien seuls donnait 43 sur 100 (24/12/2026).
      const oui = (o: object | null | undefined) => (o ? Object.values(o).filter(Boolean).length : 0);
      const max = (bilan.adl ? 6 : 0) + (bilan.iadl ? 8 : 0);
      return max > 0 ? Math.round(((oui(bilan.adl) + oui(bilan.iadl)) / max) * 100) : 0;
    }
    default: return 0;
  }
}

/** Sommets d'un tracé, du haut dans le sens des aiguilles d'une montre : même dessin à l'écran et dans les PDF. */
export function sommetsRadar(valeurs: readonly number[], centre: number, rayon: number): { x: number; y: number }[] {
  return valeurs.map((v, i) => {
    const angle = (2 * Math.PI * i) / valeurs.length - Math.PI / 2;
    const r = (rayon * borner(v)) / 100;
    return { x: Math.round((centre + r * Math.cos(angle)) * 10) / 10, y: Math.round((centre + r * Math.sin(angle)) * 10) / 10 };
  });
}

type PlanRadar =
  | { mode: 'vide' }
  | {
      /** Radar dès 3 dimensions évaluées dans le bilan affiché ; barres en dessous. */
      mode: 'radar' | 'barres';
      /** Axes dessinés. Radar superposé : les dimensions communes ; sinon toutes celles du bilan affiché. */
      axes: TestKey[];
      /** Radar : le bilan initial est dessiné sur `axes` (au moins 3 dimensions communes). */
      superposerInitial: boolean;
      /** Dimensions évaluées dans les deux bilans (comparées en barres, ou en texte sous un radar non superposé). */
      communs: TestKey[];
      /** Radar superposé : dimensions du bilan affiché absentes du bilan initial, données à part. */
      horsComparaison: TestKey[];
      /** TM6 évalué au bilan initial, mais en pas ou en tours : non comparable aux mètres. */
      tm6EnPasInitial: boolean;
    };

/**
 * Ce que le radar doit montrer pour `current`, comparé à `initial` s'il y en a un.
 *  - 3 dimensions évaluées ou plus : un radar. Superposé au bilan initial sur les dimensions
 *    communes s'il y en a au moins 3 ; sinon le bilan affiché seul, toutes ses dimensions, et les
 *    quelques dimensions communes comparées à part (relecture du 21/12/2026 : un bilan initial
 *    court ne doit pas faire perdre son radar à un bilan complet).
 *  - moins de 3 : des barres, avec la valeur initiale sur les dimensions communes.
 */
export function planRadar(current: Bilan, initial: Bilan | null): PlanRadar {
  const evalues = ALL_TESTS.filter(k => TEST_RADAR_LABELS[k] && axeEvalue(k, current));
  if (evalues.length === 0) return { mode: 'vide' };
  const communs = initial ? evalues.filter(k => axeEvalue(k, initial)) : [];
  const tm6EnPasInitial = initial != null && evalues.includes('tm6') && !communs.includes('tm6') && tm6NonComparableADistance(initial.tm6);
  if (evalues.length < 3) {
    return { mode: 'barres', axes: evalues, superposerInitial: false, communs, horsComparaison: [], tm6EnPasInitial };
  }
  const superposer = communs.length >= 3;
  return {
    mode: 'radar',
    axes: superposer ? communs : evalues,
    superposerInitial: superposer,
    communs,
    horsComparaison: superposer ? evalues.filter(k => !communs.includes(k)) : [],
    tm6EnPasInitial,
  };
}
