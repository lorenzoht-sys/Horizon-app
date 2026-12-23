import { useState } from 'react';
import ModalChoixSerie from '../../components/agenda/ModalChoixSerie';
import type { useActionsSeances } from './useActionsSeances';

type Actions = Pick<ReturnType<typeof useActionsSeances>,
  'choixSerie' | 'setChoixSerie' | 'choixSerieLoading' | 'setChoixSerieLoading' | 'conflitAConfirmer' | 'setConflitAConfirmer'>;

/** Questions posées par useActionsSeances (portée, créneau déjà pris), communes à l'ordinateur et au téléphone. */
export default function FenetresActions({ actions }: { actions: Actions }) {
  const { choixSerie, setChoixSerie, choixSerieLoading, setChoixSerieLoading, conflitAConfirmer, setConflitAConfirmer } = actions;
  const [enCours, setEnCours] = useState(false);

  async function choisir(action: () => void | Promise<void>) {
    setChoixSerieLoading(true);
    try { await action(); } finally { setChoixSerieLoading(false); setChoixSerie(null); }
  }

  if (choixSerie) {
    return (
      <ModalChoixSerie
        titre={choixSerie.titre}
        futures={choixSerie.futures}
        seanceRefId={choixSerie.seanceRefId}
        optionsDisponibles={choixSerie.optionsDisponibles}
        avertissementSerie={choixSerie.avertissementSerie}
        loading={choixSerieLoading}
        onUnique={() => choisir(choixSerie.onUnique)}
        onSerie={() => choisir(choixSerie.onSerie)}
        onSelection={ids => choisir(() => choixSerie.onSelection(ids))}
        onCancel={() => setChoixSerie(null)}
      />
    );
  }

  if (!conflitAConfirmer) return null;
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4" style={{ zIndex: 1030 }}>
      <div role="dialog" aria-modal="true" aria-labelledby="titre-conflit" className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6">
        <h3 id="titre-conflit" className="text-base font-bold text-dark mb-1">Créneau déjà pris</h3>
        <p className="text-sm text-gray-600 mb-4">{conflitAConfirmer.message} Rien n’a été modifié pour l’instant.</p>
        <div className="flex gap-3">
          <button onClick={() => setConflitAConfirmer(null)} disabled={enCours}
            className="flex-1 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50">
            Annuler
          </button>
          <button disabled={enCours}
            onClick={async () => {
              setEnCours(true);
              try { await conflitAConfirmer.confirmer(); } finally { setEnCours(false); setConflitAConfirmer(null); }
            }}
            className="flex-1 py-2.5 rounded-xl text-sm font-semibold bg-primary-dark text-white hover:bg-dark disabled:opacity-50">
            Continuer quand même
          </button>
        </div>
      </div>
    </div>
  );
}
