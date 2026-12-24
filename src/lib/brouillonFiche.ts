// Ce qu'on garde d'une fiche bénéficiaire en cours de saisie (24/12/2026).
//
// Le brouillon était la copie ENTIÈRE du formulaire, écrite dès l'ouverture et reprise sans le dire pendant 24 h :
// ouvrir la fiche sans rien changer, corriger le téléphone depuis un autre écran, rouvrir la fiche et enregistrer
// remettait l'ancien numéro. On ne garde donc que les champs CHANGÉS, avec la valeur que la fiche avait alors : si
// elle a changé depuis, c'est la fiche qui fait foi.

type Donnees = Record<string, unknown>;
export interface ContenuBrouillonFiche { data: Donnees; base: Donnees }

const ANAMNESE = 'anamnese.';
const estObjet = (v: unknown): v is Donnees => typeof v === 'object' && v !== null && !Array.isArray(v);
const pareil = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** L'anamnèse tient à elle seule la moitié du formulaire : ses rubriques sont suivies une par une. */
function aplatir(d: Donnees): Donnees {
  const { anamnese, ...reste } = d;
  if (estObjet(anamnese)) for (const [k, v] of Object.entries(anamnese)) reste[ANAMNESE + k] = v;
  return reste;
}

/** Champs de `actuel` différents de `depart` (le formulaire à l'ouverture), plus ceux déjà repris. null : rien à garder. */
export function changementsFiche(depart: Donnees, actuel: Donnees, fiche: Donnees, dejaRepris: readonly string[] = []): ContenuBrouillonFiche | null {
  const [avant, apres, enBase] = [aplatir(depart), aplatir(actuel), aplatir(fiche)];
  const cles = Object.keys(apres).filter(k => dejaRepris.includes(k) || !pareil(avant[k], apres[k]));
  if (cles.length === 0) return null;
  // null et non undefined : JSON efface undefined, et un champ vidé reviendrait à sa valeur d'avant.
  const garder = (source: Donnees) => Object.fromEntries(cles.map(k => [k, source[k] ?? null]));
  return { data: garder(apres), base: garder(enBase) };
}

export interface RepriseFiche {
  /** À poser par-dessus la fiche pour remplir le formulaire. */
  valeurs: Donnees;
  cles: string[];
  /** Champs modifiés ailleurs depuis : la valeur de la fiche est gardée. */
  ecartes: number;
}

export function reprendreFiche(brouillon: ContenuBrouillonFiche, fiche: Donnees): RepriseFiche | null {
  const enBase = aplatir(fiche);
  const toutes = Object.entries(aplatir(brouillon.data));
  const gardees = toutes.filter(([k]) => pareil(enBase[k], brouillon.base[k]));
  if (gardees.length === 0) return null;
  const valeurs: Donnees = {};
  const anamnese: Donnees = {};
  for (const [k, v] of gardees) {
    if (k.startsWith(ANAMNESE)) anamnese[k.slice(ANAMNESE.length)] = v;
    else valeurs[k] = v ?? undefined;
  }
  if (Object.keys(anamnese).length > 0) valeurs.anamnese = { ...(estObjet(fiche.anamnese) ? fiche.anamnese : {}), ...anamnese };
  return { valeurs, cles: gardees.map(([k]) => k), ecartes: toutes.length - gardees.length };
}
