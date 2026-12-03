import { useEffect, useState } from 'react';
import { lireRecapitulatif } from '../lib/acces/obligations';
import { lireMoisActivite, type MoisActivite } from '../lib/obligations';

// Récapitulatif d'une année et de la précédente (le plafond de 30 % hors SAP se calcule sur l'année
// précédente). Ne lève jamais : erreur lisible dans `erreur`.
export function useRecapitulatif(annee: number) {
  const [mois, setMois] = useState<MoisActivite[]>([]);
  const [precedente, setPrecedente] = useState<MoisActivite[]>([]);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    let annule = false;
    (async () => {
      setChargement(true);
      const [r, p] = await Promise.all([lireRecapitulatif(annee), lireRecapitulatif(annee - 1)]);
      if (annule) return;
      const echec = r.error ?? p.error;
      if (echec) {
        console.error('[useRecapitulatif] lecture :', echec);
        setErreur(echec.message);
      } else {
        setErreur(null);
        setMois(((r.data ?? []) as Record<string, unknown>[]).map(lireMoisActivite));
        setPrecedente(((p.data ?? []) as Record<string, unknown>[]).map(lireMoisActivite));
      }
      setChargement(false);
    })();
    return () => { annule = true; };
  }, [annee]);

  return { mois, precedente, chargement, erreur };
}
