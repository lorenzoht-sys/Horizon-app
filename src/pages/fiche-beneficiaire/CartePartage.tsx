import { ExternalLink, Eye, EyeOff, SlidersHorizontal } from 'lucide-react';
import type { Participant } from '../../types';
import { vueBeneficiaire } from '../../lib/partageBeneficiaire';
import { SectionLabel } from './communs';

function Ligne({ visible, children }: { visible: boolean; children: string }) {
  const Icone = visible ? Eye : EyeOff;
  return (
    <li className={`flex items-center gap-2 text-[13px] ${visible ? 'text-gray-800' : 'text-gray-500'}`}>
      <Icone size={14} aria-label={visible ? 'Visible' : 'Non partagé'} className="flex-shrink-0" /> {children}
    </li>
  );
}

/** Ce que voit le bénéficiaire, sans ouvrir de menu (24/12/2026, retour de Pierre). */
export function CartePartage({ participant, onGerer, onVoir }: { participant: Participant; onGerer: () => void; onVoir: () => void }) {
  const { resultats, fiches, rapport, rubriques } = vueBeneficiaire(participant);
  const documents = [fiches > 0 && `${fiches} fiche${fiches > 1 ? 's' : ''} bilan`, rapport && 'rapport d’évolution'].filter(Boolean).join(', ');
  const rienDeVisible = resultats.total > 0 && resultats.partages === 0;
  return (
    <section data-testid="carte-partage" aria-label="Espace bénéficiaire" className="carte-fiche bg-white rounded-[18px] p-4 sm:p-5 shadow-sm" style={{ border: '1px solid #E2EEEE' }}>
      <div className="mb-3"><SectionLabel>{`Ce que voit ${participant.prenom}`}</SectionLabel></div>
      <ul className="space-y-1.5">
        {resultats.total > 0 && (
          <Ligne visible={resultats.partages > 0}>
            {rienDeVisible ? `Aucun résultat de bilan (${resultats.total} mesuré${resultats.total > 1 ? 's' : ''})` : `${resultats.partages} résultat${resultats.partages > 1 ? 's' : ''} de bilan sur ${resultats.total}`}
          </Ligne>
        )}
        {resultats.total > 0 && <Ligne visible={documents !== ''}>{documents ? `PDF : ${documents}` : 'Aucune fiche bilan PDF'}</Ligne>}
        {rubriques.map(r => <Ligne key={r.libelle} visible={r.visible}>{r.libelle}</Ligne>)}
      </ul>
      <div className="flex flex-wrap gap-2 mt-3">
        <button type="button" onClick={onGerer} className="min-h-[40px] flex items-center gap-1.5 px-3 rounded-xl text-[13px] font-semibold text-white" style={{ background: 'var(--vert-action)' }}>
          <SlidersHorizontal size={14} aria-hidden="true" /> Gérer le partage
        </button>
        <button type="button" onClick={onVoir} className="min-h-[40px] flex items-center gap-1.5 px-3 rounded-xl text-[13px] font-semibold text-gray-700 border border-gray-200 hover:bg-gray-50">
          <ExternalLink size={14} aria-hidden="true" /> Voir son espace
        </button>
      </div>
    </section>
  );
}
