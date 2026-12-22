import { lazy, type ComponentType } from 'react';

// Écrans téléchargés seulement quand on les ouvre.
//
// Après une mise en ligne, un onglet resté ouvert demande des fichiers qui n'existent plus : l'écran
// restait alors blanc. On recharge la page UNE fois pour prendre la nouvelle version. Le garde-fou
// de temps évite une boucle quand la cause est autre (réseau coupé, par exemple) : l'erreur suit
// alors son cours normal.

const CLE = 'horizon_rechargement_ecran';
const DELAI_MS = 60_000;

/** Vrai si aucun rechargement n'a été tenté dans la dernière minute. */
export function rechargementPermis(dernier: string | null, maintenant: number): boolean {
  const t = Number(dernier);
  return !dernier || !Number.isFinite(t) || maintenant - t > DELAI_MS;
}

// `any` imposé par la signature de React.lazy : les props de chaque écran restent vérifiées.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function ecranALaDemande<T extends ComponentType<any>>(charger: () => Promise<{ default: T }>) {
  return lazy(async () => {
    try {
      return await charger();
    } catch (erreur) {
      if (!navigator.onLine || !rechargementPermis(sessionStorage.getItem(CLE), Date.now())) throw erreur;
      sessionStorage.setItem(CLE, String(Date.now()));
      window.location.reload();
      // La page se recharge : on laisse l'indicateur de chargement affiché d'ici là.
      return new Promise<{ default: T }>(() => {});
    }
  });
}
