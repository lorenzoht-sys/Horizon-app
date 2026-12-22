// Deux composants qui demandent la même liste au même instant partagent une seule requête.
//
// Ce n'est PAS un cache : dès la réponse arrivée, la lecture est oubliée et la demande suivante
// repart en base. Aucune donnée périmée possible, donc rien à invalider après une écriture.

const enCours = new Map<string, Promise<unknown>>();

export function lecturePartagee<T>(cle: string, lire: () => Promise<T>): Promise<T> {
  const deja = enCours.get(cle) as Promise<T> | undefined;
  if (deja) return deja;
  const lecture = lire().finally(() => { enCours.delete(cle); });
  enCours.set(cle, lecture);
  return lecture;
}
