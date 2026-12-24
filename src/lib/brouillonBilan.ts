// Ce qui mérite d'être gardé comme « bilan commencé », et ce qui n'en est pas un (24/12/2026).
//
// Constaté en relisant l'ensemble : ouvrir « Nouveau bilan » puis fermer l'onglet laissait un bilan commencé vide ;
// ouvrir un ancien bilan en modification laissait sa COPIE comme bilan commencé, et écrasait celui en cours.
import type { Bilan } from '../types';
import { testsRenseignes } from './testsDuBilan';

type DonneesBilan = Partial<Omit<Bilan, 'id'>>;

const TEXTES = ['notesProfessionnelles', 'objectifsSuivants', 'pointsVigilance', 'messageClient', 'interpretationIA'] as const;

/** Une valeur saisie : ni vide, ni un objet ou une liste qui ne contient que du vide. */
function rempli(v: unknown): boolean {
  if (v === null || v === undefined || v === '' || v === false) return false;
  if (Array.isArray(v)) return v.some(rempli);
  if (typeof v === 'object') return Object.values(v).some(rempli);
  return true;
}

/** Vrai dès qu'il y a quelque chose à perdre : un test, une note, une réponse de l'entretien initial. */
export function bilanEntame(d: DonneesBilan): boolean {
  return testsRenseignes(d as Bilan).length > 0
    || TEXTES.some(t => rempli(d[t]))
    || rempli(d.notesBilan)
    || rempli(d.bilanInitialData?.formulaireFlat);
}

/**
 * Ce brouillon est-il un bilan déjà enregistré ? Même date et même numéro : il vient d'une modification, ou il a été
 * terminé sur un autre appareil. Le reprendre créerait un doublon.
 */
export function brouillonDejaEnregistre(d: DonneesBilan, bilans: readonly Pick<Bilan, 'date' | 'trimestre'>[]): boolean {
  return bilans.some(b => b.date.slice(0, 10) === d.date?.slice(0, 10) && b.trimestre === d.trimestre);
}

/** Le plus récent des deux, quand cet appareil et la sauvegarde en ligne en ont chacun un. */
export function plusRecent<T extends { dateDerniereModif: string }>(ici: T | null, enLigne: T | null): T | null {
  if (!ici || !enLigne) return ici ?? enLigne;
  return new Date(enLigne.dateDerniereModif).getTime() > new Date(ici.dateDerniereModif).getTime() ? enLigne : ici;
}
