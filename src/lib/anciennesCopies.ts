// Copies de données de santé que d'anciennes versions laissaient dans le navigateur, sans jamais les effacer : les
// comptes rendus de séance et les réponses de l'entretien initial. Plus rien ne les lit (24/12/2026) ; elles
// restaient sur l'ordinateur du cabinet, lisibles par quiconque l'ouvre. À retirer une fois tous les postes passés.
//
// Saisies de fiche périmées (01/01/2027) : elles n'étaient effacées qu'en rouvrant la MÊME fiche. Une création
// abandonnée restait donc indéfiniment sur l'appareil, nom et antécédents compris.
const PREFIXES = ['comptes_rendus_', 'bilan_en_cours_'];

export const PREFIXE_BROUILLON_FICHE = 'participant_brouillon_';
export const DUREE_BROUILLON_FICHE_MS = 86_400_000;

function fichePerimee(brut: string | null, maintenant: number): boolean {
  try {
    const { timestamp } = JSON.parse(brut ?? 'null') as { timestamp?: unknown };
    return typeof timestamp !== 'number' || maintenant - timestamp > DUREE_BROUILLON_FICHE_MS;
  } catch { return true; } // illisible : personne ne pourra la reprendre
}

export function effacerAnciennesCopies(maintenant = Date.now()): void {
  try {
    const cles = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
    for (const cle of cles) {
      if (!cle) continue;
      const perimee = cle.startsWith(PREFIXE_BROUILLON_FICHE) && fichePerimee(localStorage.getItem(cle), maintenant);
      if (perimee || PREFIXES.some(p => cle.startsWith(p))) localStorage.removeItem(cle);
    }
  } catch { /* stockage désactivé : rien à effacer */ }
}
