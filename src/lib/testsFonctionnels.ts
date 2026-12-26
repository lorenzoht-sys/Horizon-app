import type { Bilan } from '../types';
import { computeTinettiScores, tinettiRisque } from '../data/tinetti';
import { MESURES } from './mesuresBilan';
import { resultatTm6 } from './tm6';

// Résultats d'un bilan, test par test. Sorti de CarteProfilFonctionnel.tsx le 24/12/2026 pour servir aussi au
// mémo affiché pendant la création d'un programme (memoProgramme.ts).

function tm6Extra(b: Bilan): string | null {
  const parts: string[] = [];
  const r = resultatTm6(b.tm6);
  if (r.type !== 'distance' && r.valeur != null) parts.push(`${r.modeLabel} : ${r.texte}`);
  if (b.tm6.nbPauses) parts.push(`${b.tm6.nbPauses} pause(s), ${b.tm6.dureePausesSecondes ?? 0}s d'arrêt`);
  const duree = b.tm6.dureeReelleSecondes;
  if (duree != null && duree !== 360) parts.push(`test ${Math.round(duree / 6) / 10} min`);
  return parts.length ? parts.join(' · ') : null;
}

function tinettiExtra(b: Bilan): string | null {
  const s = computeTinettiScores(b.tinetti);
  return s?.complet ? tinettiRisque(s.scoreTotal).label : null;
}

const COMPLEMENTS: Partial<Record<string, (b: Bilan) => string | null>> = { tm6: tm6Extra, tinetti: tinettiExtra };
// Le test d'endurance n'a qu'une tuile : en mètres avec sa norme, sinon « Stepper : 240 pas » par tm6Extra.
const SANS_TUILE = new Set(['tm6Stepper', 'tm6SurPlace', 'tm6Pas', 'tm6Tours']);

/** Toutes les mesures d'un bilan (src/lib/mesuresBilan.ts). Le côté gauche, la marche de 10 m, le Berg, le MoCA,
 *  l'autonomie et la douleur n'y étaient pas avant le 24/12/2026. */
export const TESTS_TABLEAU = MESURES.filter(m => !SANS_TUILE.has(m.cle)).map(m => ({
  label: m.nom, normeKey: m.norme ?? '', unite: m.unite, signe: m.signe, lower: m.lower, getVal: m.valeur,
  getExtra: COMPLEMENTS[m.cle],
}));
