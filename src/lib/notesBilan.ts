import type { Bilan, NotesBilan } from '../types';
import { NORMES_SCORING, calculerNote } from '../data/norms';
import { distanceTm6 } from './tm6';
import { memoireSur10 } from './mesuresBilan';

const moyenne = (...v: (number | null | undefined)[]) => {
  const ok = v.filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
  return ok.length > 0 ? ok.reduce((s, x) => s + x, 0) / ok.length : null;
};

/**
 * Niveau de 1 à 5 par domaine, toujours calculé depuis les résultats du bilan (24/12/2026). Il existait en deux
 * exemplaires (dernière étape du bilan, fiche PDF), et le PDF lisait d'abord celui figé le jour de l'interprétation :
 * corriger un résultat ensuite laissait l'ancien niveau sur la fiche.
 */
export function notesDuBilan(b: Pick<Bilan, 'equilibre' | 'chairStand30' | 'handGrip' | 'tug3m' | 'souplesse' | 'tm6' | 'memoire'>): NotesBilan {
  const valeurs: [keyof NotesBilan, number | null, string][] = [
    ['equilibre', moyenne(b.equilibre?.droite, b.equilibre?.gauche), 'equilibreUnipodal'],
    ['force', moyenne(b.chairStand30), 'chairStand30'],
    ['handGrip', moyenne(b.handGrip?.droite, b.handGrip?.gauche), 'handGrip'],
    ['mobilite', moyenne(b.tug3m), 'tug3m'],
    ['souplesse', moyenne(b.souplesse?.valeur), 'souplesse'],
    ['endurance', distanceTm6(b.tm6), 'tm6Distance'],
    ['memoire', memoireSur10(b as Bilan), 'memoire'],
  ];
  const notes: NotesBilan = {};
  for (const [cle, v, norme] of valeurs) if (v !== null) notes[cle] = calculerNote(v, NORMES_SCORING[norme]);
  return notes;
}
