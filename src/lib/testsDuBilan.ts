import type { Bilan, TestKey } from '../types';
import type { ClePartage } from './colonnesPartage';
import { testsRealises } from './partageBeneficiaire';
import { ALL_TESTS } from '../data/profiles';

// Le catalogue de partage nomme trois tests autrement que la sélection des tests.
const DEPUIS_PARTAGE: Partial<Record<ClePartage, TestKey>> = { force: 'chairStand', mobilite: 'tug', endurance: 'tm6' };

/** Tests qui ont déjà un résultat dans ce bilan, dans l'ordre du catalogue. */
export function testsRenseignes(bilan: Bilan): TestKey[] {
  const cles = new Set(testsRealises(bilan).map(c => DEPUIS_PARTAGE[c] ?? (c as TestKey)));
  return ALL_TESTS.filter(t => cles.has(t));
}

/**
 * Tests affichés à l'ouverture d'un bilan : la sélection habituelle du bénéficiaire et tout test déjà rempli,
 * pour qu'aucun résultat ne disparaisse. La mémoire s'affichait toujours, même décochée : elle suit désormais
 * la sélection, sauf si le bilan précédent l'a mesurée (le suivi continue tant qu'on ne la retire pas).
 * Une sélection vide veut dire « jamais choisie » : tous les tests, comme avant.
 */
export function testsAuDepart(habituels: TestKey[] | undefined, bilan: Bilan, precedent: Bilan | null): TestKey[] {
  if (!habituels?.length) return ALL_TESTS;
  const voulus = new Set<TestKey>([...habituels, ...testsRenseignes(bilan)]);
  if (precedent && testsRenseignes(precedent).includes('memoire')) voulus.add('memoire');
  return ALL_TESTS.filter(t => voulus.has(t));
}
