import { Link } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { dePrenom } from '../../lib/elision';
import { libelleMois } from '../../lib/chiffreAffaires';
import type { useAvantDeFacturer } from '../../hooks/useAvantDeFacturer';

const LIEN = 'font-semibold underline text-[#1A2332]';

/** Profil incomplet (toute facture serait refusée) et mois restés à valider. Rien à signaler : rien à l'écran. */
export function AvantDeFacturer({ etat, facturable, onMois }: {
  etat: ReturnType<typeof useAvantDeFacturer>;
  /** Des factures Horizon sont à valider ce mois-ci : sinon le profil n'a pas à déranger. */
  facturable: boolean;
  onMois: (mois: string) => void;
}) {
  const profil = facturable ? etat.profilManquant : [];
  if (profil.length === 0 && etat.autresMois.length === 0) return null;
  return (
    <ul data-testid="avant-de-facturer" className="m-0 list-none rounded-[20px] border border-[#F3D9AE] bg-[#FFF8EC] px-4 py-3 flex flex-col gap-2 text-sm text-[#3D4C5A]">
      {profil.length > 0 && (
        <li className="flex gap-2"><AlertTriangle size={16} aria-hidden="true" className="shrink-0 mt-0.5 text-[#8A5300]" />
          <span>Pour valider une facture, il manque dans votre profil : {profil.join(', ')}. <Link to="/settings/facturation" className={LIEN}>Compléter</Link></span>
        </li>
      )}
      {etat.autresMois.map(m => (
        <li key={m.periode} className="flex gap-2"><AlertTriangle size={16} aria-hidden="true" className="shrink-0 mt-0.5 text-[#8A5300]" />
          <span>{m.nb} facture{m.nb > 1 ? 's' : ''} {dePrenom(libelleMois(m.periode))} encore à valider. <button type="button" onClick={() => onMois(m.periode)} className={LIEN}>Voir {libelleMois(m.periode)}</button></span>
        </li>
      ))}
    </ul>
  );
}
