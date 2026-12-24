// Copies de données de santé que d'anciennes versions laissaient dans le navigateur, sans jamais les effacer : les
// comptes rendus de séance et les réponses de l'entretien initial. Plus rien ne les lit (24/12/2026) ; elles
// restaient sur l'ordinateur du cabinet, lisibles par quiconque l'ouvre. À retirer une fois tous les postes passés.
const PREFIXES = ['comptes_rendus_', 'bilan_en_cours_'];

export function effacerAnciennesCopies(): void {
  try {
    const cles = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
    for (const cle of cles) if (cle && PREFIXES.some(p => cle.startsWith(p))) localStorage.removeItem(cle);
  } catch { /* stockage désactivé : rien à effacer */ }
}
