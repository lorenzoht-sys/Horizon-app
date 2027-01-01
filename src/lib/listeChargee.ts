/**
 * Liste à afficher quand une lecture arrive : ce que la base a rendu, puis ce qui a été créé à l'écran pendant qu'elle
 * voyageait (2027-01-01). Remplacer la liste faisait disparaître la catégorie tout juste créée, sans erreur, jusqu'au
 * rechargement de la page. C'est aussi ce qui faisait échouer e2e/mobile/35 de temps en temps.
 */
export function listeChargee<T extends { id: string }>(lues: T[], aLEcran: T[]): T[] {
  const connues = new Set(lues.map(l => l.id));
  return [...lues, ...aLEcran.filter(l => !connues.has(l.id))];
}
