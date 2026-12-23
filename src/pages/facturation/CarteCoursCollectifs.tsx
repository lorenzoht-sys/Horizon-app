import { Link } from 'react-router-dom';
import { Copy, Users } from 'lucide-react';
import { toast } from 'sonner';
import { useCoursDuMois } from '../../hooks/useCoursDuMois';
import { libelleMois } from '../../lib/chiffreAffaires';
import { resumeCours, texteCours, type PayeurCours } from '../../lib/coursDuMois';
import { CarteSection, Initiales } from './Elements';
import { BOUTON_SECONDAIRE } from './styles';

/** Horizon ne facture pas encore les cours collectifs : il en donne le détail, à reprendre dans l'autre logiciel. */
export function CarteCoursCollectifs({ mois, aujourdhui, nomDe }: { mois: string; aujourdhui: string; nomDe: (participantId: string) => string }) {
  const { payeurs, aConfirmer, erreur } = useCoursDuMois(mois, aujourdhui);
  if (erreur) return <p role="alert" className="m-0 rounded-[20px] bg-[#FEF0EF] p-4 text-sm text-[#B42318]">Les cours collectifs du mois n’ont pas pu être chargés. Rechargez la page.</p>;
  if (payeurs.length === 0 && aConfirmer.length === 0) return null;

  const nom = (p: PayeurCours) => p.structure ?? nomDe(p.participantId ?? '');
  async function copier(p: PayeurCours) {
    try { await navigator.clipboard.writeText(texteCours(p, libelleMois(mois))); } catch { toast.error('Copie refusée par le navigateur'); return; }
    toast.success(`Détail copié pour ${nom(p)}`);
  }

  return (
    <CarteSection id="cours-titre" testid="cours-collectifs-mois" icone={Users} ton="vert" titre="Cours collectifs"
      aide="Ils ne sont pas dans vos factures Horizon. Copiez le détail dans le logiciel qui fait ces factures.">
      {aConfirmer.length > 0 && (
        <p className="m-0 rounded-2xl bg-[#FEF5E7] px-4 py-3 text-sm text-[#5A4A2E]">
          {aConfirmer.length === 1 ? '1 cours passé n’est pas confirmé : il n’est pas compté.' : `${aConfirmer.length} cours passés ne sont pas confirmés : ils ne sont pas comptés.`}{' '}
          <Link to={`/agenda-v2?date=${aConfirmer[0].date}`} className="font-bold text-[#1A2332] underline">Noter les présences</Link>
        </p>
      )}
      {payeurs.length > 0 && (
        <ul className="m-0 p-0 list-none divide-y divide-[#E2EEEE]">
          {payeurs.map(p => (
            <li key={p.cle} className="flex flex-wrap items-center gap-3 py-3 text-sm text-[#1A2332]">
              <Initiales nom={nom(p)} />
              <span className="flex-1 min-w-[160px]">
                <strong>{nom(p)}</strong>
                <span className="block text-[13px] text-[#5A6B7A]">{resumeCours(p)}{p.structure !== null && ' · payé par la structure'}</span>
              </span>
              <button type="button" onClick={() => void copier(p)} aria-label={`Copier le détail pour ${nom(p)}`} className={`${BOUTON_SECONDAIRE} w-full sm:w-auto`}>
                <Copy size={16} aria-hidden="true" />Copier le détail
              </button>
            </li>
          ))}
        </ul>
      )}
    </CarteSection>
  );
}
