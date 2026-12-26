import { useEffect, useRef, useState } from 'react';

/**
 * Réglage enregistré à chaque geste (cases de partage) : l'écran répond tout de suite, les écritures partent l'une après
 * l'autre, et chacune repart de ce qui est affiché.
 *
 * Avant (24/12/2026), la case n'était prise en compte qu'une fois l'enregistrement revenu, et le geste suivant repartait
 * de l'ancienne version : trois tests cochés vite sur une connexion lente, un seul gardé.
 *
 * En cas d'échec, l'écran revient à la dernière version enregistrée.
 */
export function useEcritureSuivie<T>(enregistre: T, ecrire: (v: T) => Promise<void>, surEchec: () => void): [T, (v: T) => void] {
  const [affiche, setAffiche] = useState(enregistre);
  const derniere = useRef(enregistre);
  const enAttente = useRef(0);
  const file = useRef<Promise<void>>(Promise.resolve());
  const version = JSON.stringify(enregistre);

  useEffect(() => {
    derniere.current = JSON.parse(version) as T;
    if (enAttente.current === 0) setAffiche(derniere.current);
  }, [version]);

  function changer(v: T) {
    setAffiche(v);
    enAttente.current++;
    file.current = file.current.then(async () => {
      try {
        await ecrire(v);
        derniere.current = v;
      } catch (err) {
        console.error('[réglage] enregistrement refusé :', err);
        surEchec();
      } finally {
        enAttente.current--;
        if (enAttente.current === 0) setAffiche(derniere.current);
      }
    });
  }
  return [affiche, changer];
}
