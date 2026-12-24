import type { Bilan } from '../types';
import { computeTinettiScores, tinettiRisque } from '../data/tinetti';
import { distanceTm6, resultatTm6 } from './tm6';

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

function tinettiVal(b: Bilan): number | null {
  const s = computeTinettiScores(b.tinetti);
  return s?.complet ? s.scoreTotal : null;
}

function tinettiExtra(b: Bilan): string | null {
  const val = tinettiVal(b);
  return val !== null ? tinettiRisque(val).label : null;
}

export const TESTS_TABLEAU: {
  label: string; normeKey: string; unite: string; lower: boolean;
  getVal: (b: Bilan) => number | null; getExtra?: (b: Bilan) => string | null;
}[] = [
  { label: 'Équilibre D', normeKey: 'equilibreUnipodal', unite: 's',     lower: false, getVal: (b: Bilan) => b.equilibre.droite },
  { label: 'Chair Stand', normeKey: 'chairStand30',      unite: ' rép.', lower: false, getVal: (b: Bilan) => b.chairStand30 },
  { label: 'HandGrip D',  normeKey: 'handGrip',          unite: ' kg',   lower: false, getVal: (b: Bilan) => b.handGrip.droite },
  { label: 'TUG 3m',      normeKey: 'tug3m',             unite: 's',     lower: true,  getVal: (b: Bilan) => b.tug3m },
  { label: 'TM6',         normeKey: 'tm6Distance',        unite: ' m',    lower: false, getVal: (b: Bilan) => distanceTm6(b.tm6), getExtra: tm6Extra },
  // Libellés courts (colonne de 82 px) ; les noms complets sont dans TEST_LABELS (profiles.ts).
  { label: 'Doigts-sol',  normeKey: 'souplesse',          unite: ' cm',   lower: false, getVal: (b: Bilan) => b.souplesse.valeur },
  { label: 'Mémoire',     normeKey: 'memoire',            unite: '/5',    lower: false, getVal: (b: Bilan) => b.memoire.scoreImmediat },
  { label: 'Épaules',     normeKey: 'apley',             unite: '/4',    lower: false, getVal: (b: Bilan) => b.apley?.score ?? null },
  // Scratch Test en cm (23/11/2026) : pas de norme validée, donc pas de point de couleur.
  { label: 'Épaules D dessus', normeKey: 'apleyCm',      unite: ' cm',   lower: false, getVal: (b: Bilan) => b.apley?.cmDroiteDessus ?? null },
  { label: 'Épaules G dessus', normeKey: 'apleyCm',      unite: ' cm',   lower: false, getVal: (b: Bilan) => b.apley?.cmGaucheDessus ?? null },
  { label: 'Tinetti POMA', normeKey: 'tinetti',          unite: '/28',   lower: false, getVal: tinettiVal, getExtra: tinettiExtra },
];
