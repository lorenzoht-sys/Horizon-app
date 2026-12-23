import { useState } from 'react';
import { toast } from 'sonner';
import type { Contrat, Participant, Seance } from '../../types';
import type { SuiviContrat } from '../../lib/suiviContrat';
import { decrireRythme } from '../../lib/rythmeContrat';
import { formatDate } from '../../lib/agendaCommun';
import { jourFerie } from '../../lib/joursFeries';
import AvertissementFeries from '../contrat/AvertissementFeries';
import { creerSeancesDuContrat, type ModeConflits } from '../../lib/creationSeancesContrat';

/** Des séances à créer tombent sur un créneau pris : le praticien choisit (prolongation, séances manquantes). */
export function ChoixConflits({ nb, enCours, onChoisir }: { nb: number; enCours: boolean; onChoisir: (mode: ModeConflits) => void }) {
  return (
    <div className="bg-orange-50 border border-orange-200 rounded-xl px-4 py-3 space-y-2">
      <p className="text-sm text-dark">{nb} séance{nb > 1 ? 's tombent' : ' tombe'} sur un créneau déjà occupé dans votre agenda.</p>
      <div className="flex gap-2">
        <button onClick={() => onChoisir('sans_conflits')} disabled={enCours}
          className="flex-1 py-2 rounded-xl text-xs font-semibold bg-primary text-white hover:bg-dark disabled:opacity-50">
          Sans les dates en conflit
        </button>
        <button onClick={() => onChoisir('ignorer')} disabled={enCours}
          className="flex-1 py-2 rounded-xl text-xs border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-50">
          Créer quand même
        </button>
      </div>
    </div>
  );
}

/** Complète l'agenda jusqu'à la fin du contrat, au rythme pratiqué. Rien n'est créé avant le clic. */
export default function ModalPlacerSeances({ contrat, participant, suivi, creerSeances, onClose }: {
  contrat: Contrat;
  participant: Participant;
  suivi: SuiviContrat;
  creerSeances: (data: Omit<Seance, 'id'>[], options?: { ignorerChevauchements?: boolean }) => Promise<Seance[]>;
  onClose: () => void;
}) {
  const [enCours, setEnCours] = useState(false);
  const [conflits, setConflits] = useState<number | null>(null);
  const [placerFeries, setPlacerFeries] = useState(true);
  const { aPlacer, rythme } = suivi;
  const voulues = placerFeries ? aPlacer : aPlacer.filter(s => !jourFerie(s.date));

  async function placer(mode: ModeConflits) {
    setEnCours(true);
    try {
      const resultat = await creerSeancesDuContrat({ contrat, participant, seances: voulues, mode, creerSeances });
      if ('conflits' in resultat) { setConflits(resultat.conflits); return; }
      toast.success(resultat.creees === 0 ? 'Aucune séance placée : tous les créneaux sont pris.' : `${resultat.creees} séance${resultat.creees > 1 ? 's' : ''} placée${resultat.creees > 1 ? 's' : ''} dans l’agenda`);
      onClose();
    } catch (err) {
      // bulkCreerSeances a déjà affiché l'erreur ; la fenêtre reste ouverte pour réessayer.
      console.error('[ModalPlacerSeances]', err);
    } finally {
      setEnCours(false);
    }
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4" style={{ zIndex: 1010 }}>
      <div role="dialog" aria-modal="true" aria-labelledby="titre-placer" className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 space-y-4 max-h-[90vh] overflow-y-auto">
        <h3 id="titre-placer" className="font-semibold text-dark">Placer les séances manquantes</h3>
        <div className="bg-gray-50 border border-gray-100 rounded-xl px-4 py-3 space-y-1.5">
          <p className="text-sm text-dark"><span className="font-semibold">{voulues.length} séance{voulues.length > 1 ? 's' : ''}</span> du {formatDate(aPlacer[0].date)} au {formatDate(aPlacer[aPlacer.length - 1].date)}.</p>
          <p className="text-xs text-gray-600">Rythme {rythme.source === 'agenda' ? 'de votre agenda' : 'du contrat'} : {decrireRythme(rythme)}.</p>
        </div>
        <AvertissementFeries dates={aPlacer.map(s => s.date)} placer={placerFeries} onPlacer={v => { setPlacerFeries(v); setConflits(null); }} />
        {conflits !== null && <ChoixConflits nb={conflits} enCours={enCours} onChoisir={mode => void placer(mode)} />}
        <div className="flex gap-3">
          <button onClick={onClose} disabled={enCours} className="flex-1 py-2 border border-gray-200 rounded-xl text-sm text-gray-600 hover:bg-gray-50 disabled:opacity-50">Annuler</button>
          {conflits === null && (
            <button onClick={() => void placer('normal')} disabled={enCours || voulues.length === 0} className="flex-1 py-2 rounded-xl text-sm font-semibold bg-primary text-white hover:bg-dark disabled:opacity-50">
              {enCours ? 'Création…' : 'Placer dans l’agenda'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
