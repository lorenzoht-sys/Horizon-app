import { useState } from 'react';
import { toast } from 'sonner';
import type { Contrat, Participant, Seance } from '../../types';
import type { SuiviContrat } from '../../lib/suiviContrat';
import { decrireRythme } from '../../lib/rythmeContrat';
import { formatDate } from '../../lib/agendaCommun';
import { versSeancesAgenda } from '../../lib/seancesNouveauContrat';
import { usePlacement } from '../../hooks/usePlacement';
import AvertissementsPlacement from '../contrat/AvertissementsPlacement';

/** Complète l'agenda jusqu'à la fin du contrat, au rythme pratiqué. Rien n'est créé avant le clic. */
export default function ModalPlacerSeances({ contrat, participant, suivi, agenda, creerSeances, onClose }: {
  contrat: Contrat;
  participant: Participant;
  suivi: SuiviContrat;
  agenda: Seance[];
  creerSeances: (data: Omit<Seance, 'id'>[], options?: { ignorerChevauchements?: boolean }) => Promise<Seance[]>;
  onClose: () => void;
}) {
  const [enCours, setEnCours] = useState(false);
  const { aPlacer, rythme } = suivi;
  const placement = usePlacement(aPlacer, agenda);
  const nb = placement.retenues.length;

  async function placer() {
    setEnCours(true);
    try {
      const creees = (await creerSeances(versSeancesAgenda(placement.retenues, contrat, participant), { ignorerChevauchements: true })).length;
      toast.success(`${creees} séance${creees > 1 ? 's' : ''} placée${creees > 1 ? 's' : ''} dans l’agenda`);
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
          <p className="text-sm text-dark"><span className="font-semibold">{nb} séance{nb > 1 ? 's' : ''}</span> du {formatDate(aPlacer[0].date)} au {formatDate(aPlacer[aPlacer.length - 1].date)}.</p>
          <p className="text-xs text-gray-600">Rythme {rythme.source === 'agenda' ? 'de votre agenda' : 'du contrat'} : {decrireRythme(rythme)}.</p>
        </div>
        <AvertissementsPlacement placement={placement} />
        <div className="flex gap-3">
          <button onClick={onClose} disabled={enCours} className="flex-1 py-2 border border-gray-200 rounded-xl text-sm text-gray-600 hover:bg-gray-50 disabled:opacity-50">Annuler</button>
          <button onClick={() => void placer()} disabled={enCours || nb === 0} className="flex-1 py-2 rounded-xl text-sm font-semibold bg-primary text-white hover:bg-dark disabled:opacity-50">
            {enCours ? 'Création…' : 'Placer dans l’agenda'}
          </button>
        </div>
      </div>
    </div>
  );
}
