import { useCallback, useEffect, useState } from 'react';
import { lirePayeurContrat, majPayeurContrat } from '../lib/acces/contrats';
import { erreurEcriture } from '../lib/ecritureCiblee';
import { lirePayeur, payeurVersMiseAJour, type FormulairePayeur } from '../lib/payeurContrat';

/**
 * Qui paie un nouveau contrat (31/12/2026). Avec un contrat précédent, son payeur est repris. Sinon, le bénéficiaire ; mais
 * s'il est rattaché à une structure, `choix` reste null : le praticien doit répondre, rien n'est déduit.
 */
export function usePayeurNouveauContrat({ precedentId, structureDemandee, structureRattachee, pret }: {
  precedentId?: string;
  /** La fiche d'une structure a demandé ce contrat (?structure=). */
  structureDemandee?: string;
  structureRattachee?: string;
  /** Bénéficiaire et contrats lus. */
  pret: boolean;
}) {
  const [saisi, setSaisi] = useState<FormulairePayeur | null>(null);
  const [precedent, setPrecedent] = useState<FormulairePayeur | null>(null);
  const [manque, setManque] = useState(false);

  useEffect(() => {
    if (!precedentId) return;
    let annule = false;
    void lirePayeurContrat(precedentId).then(({ data, error }) => {
      if (annule) return;
      // Illisible : aucun choix prérempli, la question reste posée.
      if (error || !data) { console.error('[usePayeurNouveauContrat] lecture :', error?.message); return; }
      setPrecedent(lirePayeur(data as unknown as Record<string, unknown>));
    });
    return () => { annule = true; };
  }, [precedentId]);

  const parDefaut = !pret ? null
    : structureDemandee ? { ...lirePayeur(null), type: 'structure' as const, structureId: structureDemandee }
    : precedentId ? precedent
    : structureRattachee ? null : lirePayeur(null);
  const choix = saisi ?? parDefaut;

  const choisir = useCallback((p: FormulairePayeur) => { setSaisi(p); setManque(false); }, []);
  const signalerManque = useCallback(() => setManque(true), []);

  /** Écrit le payeur sur le contrat créé ; le bénéficiaire sur facture est déjà la valeur de la base. */
  const enregistrer = useCallback(async (contratId: string): Promise<boolean> => {
    if (!choix || (choix.type === 'beneficiaire' && choix.reglement === 'facture')) return true;
    const e = erreurEcriture(await majPayeurContrat(contratId, payeurVersMiseAJour(choix)));
    if (e) console.error('[usePayeurNouveauContrat] écriture :', e.message);
    return e === null;
  }, [choix]);

  return { choix, precedent, manque, choisir, signalerManque, enregistrer };
}
