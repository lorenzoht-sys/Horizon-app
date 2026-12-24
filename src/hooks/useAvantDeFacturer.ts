import { useMemo } from 'react';
import { adresseBeneficiaireExigee, adresseBeneficiaireManquante, estValidable, profilFacturationManquant } from '../lib/facturesAValider';
import { dateCivileParis } from '../lib/tarifsContrats';
import { useFacturesAValider } from './useFacturesAValider';

/** Ce que la base refusera à la validation, dit AVANT le clic, et les brouillons oubliés des autres mois. */
export function useAvantDeFacturer(mois: string) {
  const { brouillons, profil, chargement, rafraichir } = useFacturesAValider();
  return useMemo(() => {
    const aujourdhui = dateCivileParis();
    const validables = brouillons.filter(f => estValidable(f.periode, aujourdhui));
    const autres = new Map<string, number>();
    for (const f of validables) if (f.periode !== mois) autres.set(f.periode, (autres.get(f.periode) ?? 0) + 1);
    return {
      profilManquant: chargement ? [] : profilFacturationManquant(profil),
      sansAdresse: validables.filter(f => f.periode === mois && adresseBeneficiaireExigee(f)).flatMap(f => {
        const manque = adresseBeneficiaireManquante(f.beneficiaire);
        return manque.length > 0 ? [{ id: f.id, participantId: f.participantId, manque }] : [];
      }).filter((a, i, tous) => tous.findIndex(b => b.participantId === a.participantId) === i), // une adresse, une ligne
      autresMois: [...autres].sort(([a], [b]) => b.localeCompare(a)).map(([periode, nb]) => ({ periode, nb })),
      rafraichir,
    };
  }, [brouillons, profil, chargement, mois, rafraichir]);
}
