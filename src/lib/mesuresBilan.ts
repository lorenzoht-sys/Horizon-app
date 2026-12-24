// Toutes les mesures d'un bilan, une par ligne : la SEULE liste lue par « Progrès », la fiche bilan PDF, le rapport
// d'évolution, le profil fonctionnel et la comparaison (24/12/2026, retour de Pierre).
//
// Avant, chaque écran tenait la sienne et chacune oubliait quelque chose : le stepper (compté en pas, jamais converti en
// mètres) manquait dans « Progrès » et dans le rapport d'évolution, le pied gauche et la main gauche n'étaient pas
// montrés, la marche de 10 m, le Berg, le MoCA, l'autonomie et la douleur ne figuraient dans aucun PDF. Un test ajouté ici
// arrive partout ; mesuresBilan.test.ts vérifie qu'aucun test partageable n'est sans mesure.

import type { Bilan } from '../types';
import { computeBergScore, BERG_ITEMS } from '../data/berg';
import { computeTinettiScores } from '../data/tinetti';
import type { ClePartage } from './colonnesPartage';
import { formaterCmApley } from './apley';
import { resultatTm6 } from './tm6';

export interface MesureBilan {
  cle: string;
  /** Test dont dépend la mesure : c'est lui que l'enseignant partage ou non. */
  test: ClePartage;
  /** Nom professionnel court, avec le côté. */
  nom: string;
  /** Ce qui distingue cette mesure des autres du même test, dit au bénéficiaire (« Pied droit »). */
  detail?: string;
  unite: string;
  /** Un résultat plus bas est meilleur (temps, douleur). */
  lower: boolean;
  /** Repère de src/data/norms.ts ; absent : aucune norme commune. */
  norme?: string;
  /** Valeur signée (« +4 cm ») : 0 a un sens, le signe aussi. */
  signe?: boolean;
  valeur: (b: Bilan) => number | null;
}

/** `null` pour une valeur absente ; arrondie au dixième, comme elle est affichée. */
function nombre(v: number | null | undefined): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10) / 10 : null;
}
const compter = (o: object | null | undefined) => (o ? Object.values(o).filter(Boolean).length : null);

type FaconEndurance = 'metres' | 'stepper' | 'surPlace' | 'pas' | 'tours';

/** Chaque résultat d'endurance tombe dans UNE façon de mesurer. Un ancien test en pas sans mode est un stepper (tm6.ts). */
function faconEndurance(b: Bilan): FaconEndurance {
  const { type } = resultatTm6(b.tm6);
  if (type === 'distance') return 'metres';
  if (type === 'tours') return 'tours';
  return b.tm6?.mode === 'marche_sur_place' ? 'surPlace' : b.tm6?.mode === 'standard' ? 'pas' : 'stepper';
}

/** Des pas ne se comparent jamais à des mètres, ni un stepper à une marche : une mesure par façon. */
const endurance = (facon: FaconEndurance) => (b: Bilan) => (faconEndurance(b) === facon ? nombre(resultatTm6(b.tm6).valeur) : null);

/** Total sur 10 : le Dubois, sinon la somme des deux rappels. Un seul rappel ne fait pas un total. */
export function memoireSur10(b: Bilan): number | null {
  const mis = b.memoire?.dubois?.scoreMIS;
  if (mis != null) return nombre(mis);
  const immediat = b.memoire?.scoreImmediat, differe = b.memoire?.scoreDiffere;
  return immediat != null && differe != null ? nombre(immediat + differe) : null;
}

/** Les 14 items du Berg sont notés : un total partiel passerait pour une baisse. */
export const bergComplet = (b: Bilan) =>
  Array.isArray(b.berg?.items) && b.berg.items.length === BERG_ITEMS.length && b.berg.items.every(v => v !== null);

export const MESURES: readonly MesureBilan[] = [
  { cle: 'equilibreD', test: 'equilibre', nom: 'Équilibre D', detail: 'Pied droit', unite: ' s', lower: false, norme: 'equilibreUnipodal', valeur: b => nombre(b.equilibre?.droite) },
  { cle: 'equilibreG', test: 'equilibre', nom: 'Équilibre G', detail: 'Pied gauche', unite: ' s', lower: false, norme: 'equilibreUnipodal', valeur: b => nombre(b.equilibre?.gauche) },
  { cle: 'chairStand', test: 'force', nom: 'Lever de chaise 30 s', unite: ' rép.', lower: false, norme: 'chairStand30', valeur: b => nombre(b.chairStand30) },
  { cle: 'handGripD', test: 'handGrip', nom: 'HandGrip D', detail: 'Main droite', unite: ' kg', lower: false, norme: 'handGrip', valeur: b => nombre(b.handGrip?.droite) },
  { cle: 'handGripG', test: 'handGrip', nom: 'HandGrip G', detail: 'Main gauche', unite: ' kg', lower: false, norme: 'handGrip', valeur: b => nombre(b.handGrip?.gauche) },
  { cle: 'tug', test: 'mobilite', nom: 'TUG 3 m', unite: ' s', lower: true, norme: 'tug3m', valeur: b => nombre(b.tug3m) },
  { cle: 'tm6', test: 'endurance', nom: 'Marche 6 min', detail: 'Marche', unite: ' m', lower: false, norme: 'tm6Distance', valeur: endurance('metres') },
  { cle: 'tm6Stepper', test: 'endurance', nom: 'Stepper', detail: 'Stepper', unite: ' pas', lower: false, valeur: endurance('stepper') },
  { cle: 'tm6SurPlace', test: 'endurance', nom: 'Marche sur place', detail: 'Marche sur place', unite: ' pas', lower: false, valeur: endurance('surPlace') },
  { cle: 'tm6Pas', test: 'endurance', nom: 'Marche, en pas', detail: 'Marche, en pas', unite: ' pas', lower: false, valeur: endurance('pas') },
  { cle: 'tm6Tours', test: 'endurance', nom: 'Marche, en tours', detail: 'Marche, en tours', unite: ' tours', lower: false, valeur: endurance('tours') },
  { cle: 'souplesse', test: 'souplesse', nom: 'Distance doigts-sol', unite: ' cm', lower: false, norme: 'souplesse', signe: true, valeur: b => nombre(b.souplesse?.valeur) },
  { cle: 'marche10m', test: 'marche10m', nom: 'Marche 10 m', detail: 'Allure habituelle', unite: ' s', lower: true, norme: 'marche10m', valeur: b => nombre(b.marche10m?.habituel) },
  { cle: 'marche10mMax', test: 'marche10m', nom: 'Marche 10 m rapide', detail: 'Allure rapide', unite: ' s', lower: true, valeur: b => nombre(b.marche10m?.max) },
  { cle: 'berg', test: 'berg', nom: 'Berg', unite: '/56', lower: false, norme: 'berg', valeur: b => (bergComplet(b) ? computeBergScore(b.berg) : null) },
  { cle: 'tinetti', test: 'tinetti', nom: 'Tinetti (POMA)', unite: '/28', lower: false, norme: 'tinetti', valeur: b => { const t = computeTinettiScores(b.tinetti); return t?.complet ? t.scoreTotal : null; } },
  { cle: 'apleyCmD', test: 'apley', nom: 'Épaules, main D dessus', detail: 'Main droite au-dessus', unite: ' cm', lower: false, signe: true, valeur: b => nombre(b.apley?.cmDroiteDessus) },
  { cle: 'apleyCmG', test: 'apley', nom: 'Épaules, main G dessus', detail: 'Main gauche au-dessus', unite: ' cm', lower: false, signe: true, valeur: b => nombre(b.apley?.cmGaucheDessus) },
  { cle: 'apley', test: 'apley', nom: 'Épaules (Apley)', detail: 'Score', unite: '/4', lower: false, norme: 'apley', valeur: b => nombre(b.apley?.score) },
  { cle: 'adl', test: 'adl', nom: 'ADL', detail: 'Se laver, s’habiller, manger', unite: '/6', lower: false, valeur: b => compter(b.adl) },
  { cle: 'iadl', test: 'adl', nom: 'IADL', detail: 'Courses, repas, téléphone', unite: '/8', lower: false, valeur: b => compter(b.iadl) },
  { cle: 'memoire', test: 'memoire', nom: 'Mémoire', detail: 'Total', unite: '/10', lower: false, norme: 'memoire', valeur: memoireSur10 },
  { cle: 'memoireImm', test: 'memoire', nom: 'Mémoire, rappel immédiat', detail: 'Tout de suite', unite: '/5', lower: false, valeur: b => nombre(b.memoire?.scoreImmediat ?? b.memoire?.dubois?.scoreImmediat) },
  { cle: 'memoireDif', test: 'memoire', nom: 'Mémoire, rappel différé', detail: 'Un peu plus tard', unite: '/5', lower: false, valeur: b => nombre(b.memoire?.scoreDiffere ?? b.memoire?.dubois?.scoreDiffere) },
  { cle: 'moca', test: 'moca', nom: 'MoCA', unite: '/30', lower: false, norme: 'moca', valeur: b => nombre(b.mocaScore) },
  { cle: 'eva', test: 'eva', nom: 'Douleur (EVA)', unite: '/10', lower: true, valeur: b => nombre(b.douleurEva) },
];

/** Mesures qui ont une valeur dans au moins un de ces bilans, dans l'ordre du catalogue. */
export function mesuresPresentes(bilans: readonly Bilan[]): MesureBilan[] {
  return MESURES.filter(m => bilans.some(b => m.valeur(b) !== null));
}

/** « 21 s », « +4 cm », « 40/56 » : virgule décimale et signe, prêts à afficher. */
export function texteMesure(m: Pick<MesureBilan, 'unite' | 'signe'>, v: number): string {
  if (m.signe && m.unite === ' cm') return formaterCmApley(v);
  return `${String(v).replace('.', ',')}${m.unite}`;
}

/** Écart brut entre deux relevés, toujours signé : « +9 s », « −1,6 s ». */
export function texteEcart(m: Pick<MesureBilan, 'unite'>, ecart: number): string {
  const abs = String(Math.abs(Math.round(ecart * 10) / 10)).replace('.', ',');
  // « /10 » se lit mal derrière un écart : « 2 points ».
  const unite = m.unite.startsWith('/') ? (Math.abs(ecart) >= 2 ? ' points' : ' point') : m.unite;
  return `${ecart > 0 ? '+' : ecart < 0 ? '−' : ''}${abs}${unite}`;
}

export type SensEvolution = 'mieux' | 'stable' | 'moins';

export function sensEvolution(m: Pick<MesureBilan, 'lower'>, avant: number, apres: number): SensEvolution {
  const gain = m.lower ? avant - apres : apres - avant;
  return Math.abs(gain) < 0.1 ? 'stable' : gain > 0 ? 'mieux' : 'moins';
}

const SECONDES_STANDARD = 360;
/** Un arrêt à 5 min 50 reste un test de 6 minutes ; au-delà, plus de pas ne veut plus dire mieux. */
const TOLERANCE_DUREE = 15;
const dureeEndurance = (b: Bilan) => b.tm6?.dureeReelleSecondes ?? SECONDES_STANDARD;

/** Faux quand les deux tests d'endurance n'ont pas duré le même temps : les chiffres se montrent, l'écart non. */
export function memesConditions(m: Pick<MesureBilan, 'test'>, a: Bilan, b: Bilan): boolean {
  return m.test !== 'endurance' || Math.abs(dureeEndurance(a) - dureeEndurance(b)) <= TOLERANCE_DUREE;
}

/** Durée d'un test d'endurance hors du protocole de 6 minutes : « en 2 min ». */
export function precisionMesure(m: Pick<MesureBilan, 'test'>, b: Bilan): string | null {
  if (m.test !== 'endurance' || Math.abs(dureeEndurance(b) - SECONDES_STANDARD) <= TOLERANCE_DUREE) return null;
  return `en ${String(Math.round(dureeEndurance(b) / 6) / 10).replace('.', ',')} min`;
}
