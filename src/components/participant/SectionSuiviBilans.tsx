import { dePrenom } from '../../lib/elision';
import { useState } from 'react';
import { toast } from 'sonner';
import type { Participant, SuiviBilans } from '../../types';
import { useBilansAuto } from '../../hooks/useBilansAuto';
import { FREQUENCES_BILAN_MOIS } from '../../lib/bilansAuto';
import { dateCivileParis } from '../../lib/tarifsContrats';

// « Suivi des bilans » sur la fiche (30/11/2026, demande de Pierre : « je ne fais pas forcément des
// bilans de suivi à chaque personne »). Trois choix : réguliers (tous les N mois, comportement d'avant),
// ponctuel (une date), aucun pour l'instant. Le rappel de l'accueil suit ce réglage
// (tableauDeBord.ts, echeanceBilan). La pose automatique dans l'agenda reste dans « Bilans
// automatiques », proposée seulement en suivi régulier.

const CHOIX: { valeur: SuiviBilans; titre: string; detail: string }[] = [
  { valeur: 'regulier', titre: 'Bilans réguliers', detail: 'Un rappel à chaque échéance.' },
  { valeur: 'ponctuel', titre: 'Un bilan ponctuel', detail: 'Un seul rappel, à la date choisie.' },
  { valeur: 'aucun', titre: 'Aucun bilan prévu pour l’instant', detail: 'Plus de rappel ; réactivable à tout moment.' },
];

function dansUnMois(): string {
  const [a, m, j] = dateCivileParis().split('-').map(Number);
  const d = new Date(Date.UTC(a, m, Math.min(j, 28)));
  return d.toISOString().slice(0, 10);
}

export default function SectionSuiviBilans({ participant, onChange }: { participant: Participant; onChange: () => void }) {
  const { reglage, charge, enregistrerSuivi } = useBilansAuto(participant.id);
  const [enCours, setEnCours] = useState(false);

  if (!charge || participant.archive) return null;

  const suivi = reglage?.suivi ?? 'regulier';
  const frequence = reglage?.frequenceMois ?? 3;
  const poseActive = reglage?.actif === true;

  async function changer(nouveau: SuiviBilans, frequenceMois: number, datePonctuel?: string) {
    if (nouveau !== 'regulier' && poseActive) {
      toast.info('Coupez d’abord « Bilans automatiques » ci-dessous : ils posent des bilans réguliers dans l’agenda.');
      return;
    }
    setEnCours(true);
    const ok = await enregistrerSuivi(nouveau, frequenceMois, datePonctuel);
    setEnCours(false);
    if (ok) onChange();
  }

  return (
    <div className="carte-fiche bg-white rounded-2xl border border-gray-100 p-4 shadow-sm" data-testid="section-suivi-bilans">
      <p className="titre-fiche text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-400">Suivi des bilans</p>
      <fieldset className="mt-2 space-y-2" disabled={enCours}>
        <legend className="sr-only">Suivi des bilans {dePrenom(participant.prenom)} {participant.nom}</legend>
        {CHOIX.map(c => (
          <label key={c.valeur} className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="radio"
              name={`suivi-bilans-${participant.id}`}
              value={c.valeur}
              checked={suivi === c.valeur}
              onChange={() => void changer(c.valeur, frequence, c.valeur === 'ponctuel' ? reglage?.datePonctuel ?? dansUnMois() : undefined)}
              className="mt-1 w-4 h-4 flex-shrink-0 accent-primary"
            />
            <span className="text-sm">
              <span className="font-semibold" style={{ color: 'var(--color-ink)' }}>{c.titre}</span>
              <span className="block text-xs text-gray-500">{c.detail}</span>
            </span>
          </label>
        ))}
      </fieldset>

      {suivi === 'regulier' && !poseActive && (
        <div className="mt-3 flex items-center gap-2">
          <label htmlFor={`frequence-suivi-${participant.id}`} className="text-xs text-gray-500">Un bilan tous les</label>
          <select id={`frequence-suivi-${participant.id}`} value={frequence} disabled={enCours}
            onChange={e => void changer('regulier', Number(e.target.value))}
            className="border border-gray-200 rounded-lg px-2 py-1 text-sm focus:outline-none focus:border-primary">
            {FREQUENCES_BILAN_MOIS.map(m => <option key={m} value={m}>{m} mois</option>)}
          </select>
        </div>
      )}

      {suivi === 'ponctuel' && (
        <div className="mt-3 flex items-center gap-2">
          <label htmlFor={`date-ponctuel-${participant.id}`} className="text-xs text-gray-500">Bilan prévu vers le</label>
          <input id={`date-ponctuel-${participant.id}`} type="date" value={reglage?.datePonctuel ?? ''} disabled={enCours}
            onChange={e => { if (e.target.value) void changer('ponctuel', frequence, e.target.value); }}
            className="border border-gray-200 rounded-lg px-2 py-1 text-sm focus:outline-none focus:border-primary" />
        </div>
      )}
    </div>
  );
}
