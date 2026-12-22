/**
 * Colonnes à écrire : celles dont la valeur change entre la ligne lue et la ligne voulue.
 *
 * Pourquoi (2026-12-22) : changer un champ réécrivait toute la fiche, le bilan ou la séance avec les valeurs en
 * mémoire. Ce qui avait été modifié entre-temps sur un autre appareil était effacé sans avertissement ; à
 * plusieurs sur un même dossier, ce serait courant. Les deux lignes passent par le même mapper (…ToDb) : une
 * valeur absente à la lecture vaut la même chose des deux côtés et n'est donc jamais écrite.
 *
 * Une colonne JSON (anamnèse, traitements…) se compare et s'écrit d'un bloc.
 */
export function champsModifies(avant: Record<string, unknown>, apres: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(apres).filter(([colonne, valeur]) => !memeValeur(avant[colonne], valeur)));
}

const memeValeur = (a: unknown, b: unknown) => Object.is(a, b) || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
