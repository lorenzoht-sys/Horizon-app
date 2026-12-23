import { useState } from 'react';
import { toast } from 'sonner';
import { useReglagesFeries } from '../../hooks/useReglagesFeries';
import { feriesDe, TERRITOIRES, type ReglagesFeries } from '../../lib/joursFeries';
import { enregistrerReglagesFeries } from '../../lib/reglagesFeries';
import { utilisateurCourant } from '../../lib/session';
import { Section, inputClass } from './communs';

/** Jours fériés travaillés ou non (réponse de Pierre, 23/12/2026) : un seul réglage, enregistré à chaque clic. */
export function SectionJoursFeries() {
  const reglages = useReglagesFeries();
  const [enCours, setEnCours] = useState(false);

  async function changer(r: ReglagesFeries) {
    setEnCours(true);
    try {
      const user = await utilisateurCourant();
      if (!user || !(await enregistrerReglagesFeries(r, user.id))) toast.error('Vos jours fériés n’ont pas été enregistrés. Réessayez.');
    } finally { setEnCours(false); }
  }
  const basculer = (id: string, travaille: boolean) =>
    changer({ ...reglages, nonTravailles: travaille ? reglages.nonTravailles.filter(x => x !== id) : [...reglages.nonTravailles, id] });

  return (
    <Section titre="Jours fériés"
      aide="Décochez ceux où vous ne travaillez pas : Horizon n'y placera plus de séance, sauf si vous le demandez. Les séances déjà dans l'agenda ne changent pas.">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4" data-testid="jours-feries">
        {feriesDe(reglages.territoire).map(f => (
          <label key={f.id} className="flex items-center gap-3 min-h-11 cursor-pointer text-sm text-dark">
            <input type="checkbox" disabled={enCours} checked={!reglages.nonTravailles.includes(f.id)} onChange={e => void basculer(f.id, e.target.checked)}
              className="h-5 w-5 flex-shrink-0 rounded accent-[#147A64]" />
            {f.nom}
          </label>
        ))}
      </div>
      <label className="block">
        <span className="block text-sm font-semibold text-dark mb-1.5">Où travaillez-vous ?</span>
        <select disabled={enCours} value={reglages.territoire ?? ''} onChange={e => void changer({ ...reglages, territoire: e.target.value || null })}
          className={inputClass()} data-testid="territoire-feries">
          <option value="">France, sans jour férié local</option>
          {TERRITOIRES.map(t => <option key={t.id} value={t.id}>{t.nom}</option>)}
        </select>
      </label>
    </Section>
  );
}
