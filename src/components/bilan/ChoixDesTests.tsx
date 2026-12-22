import { useState } from 'react';
import { ListChecks } from 'lucide-react';
import type { Participant, TestKey } from '../../types';
import { TEST_LABELS } from '../../data/profiles';
import ModalSelectionTests from './ModalSelectionTests';

// Sélection des tests d'un bilan, au-dessus des tests (22/12/2026, demande de Pierre : « en une seule
// étape »). Elle était coupée en deux, « Ajouter un test » en bas des tests physiques, puis un second en
// bas de l'endurance et de la mémoire.
export default function ChoixDesTests({ participant, selection, remplis, onChoisir }: {
  participant: Participant;
  selection: TestKey[];
  remplis: TestKey[];
  onChoisir: (tests: TestKey[], garder: boolean) => void;
}) {
  const [ouvert, setOuvert] = useState(false);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[color:var(--trait)] bg-[#F7FAFB] px-4 py-3">
      <div className="min-w-0 flex-1 basis-60">
        <p className="m-0 text-sm font-semibold text-dark">{selection.length} test{selection.length > 1 ? 's' : ''} dans ce bilan</p>
        <p className="m-0 mt-0.5 text-xs text-gray-600">{selection.map(t => TEST_LABELS[t]).join(' · ')}</p>
      </div>
      <button type="button" onClick={() => setOuvert(true)}
        className="inline-flex items-center gap-1.5 h-11 px-4 rounded-xl border border-primary/40 bg-white text-sm font-semibold text-primary-dark hover:bg-primary/5">
        <ListChecks size={16} aria-hidden="true" /> Modifier la sélection
      </button>
      {ouvert && (
        <ModalSelectionTests participant={participant} enCours={{ selection, remplis }}
          onValider={(tests, garder) => { onChoisir(tests, garder); setOuvert(false); }}
          onCancel={() => setOuvert(false)} />
      )}
    </div>
  );
}
