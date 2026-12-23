import { useState } from 'react';
import { toast } from 'sonner';
import type { Contrat, Participant, Seance } from '../../types';
import { aujourdhui } from '../../lib/dates';
import { formatDate } from '../../lib/agendaCommun';
import { decrireRythme, type Rythme } from '../../lib/rythmeContrat';
import { calculerSeancesReprise, evaluerReprise, rythmeReelDuContrat } from '../../utils/repriseContrat';
import { usePlacement } from '../../hooks/usePlacement';
import AvertissementsPlacement from '../contrat/AvertissementsPlacement';

/**
 * Reprise d'un contrat en pause, à la date du clic (jamais la reprise prévue, simple pense-bête). Un créneau donné à
 * quelqu'un d'autre pendant la pause se montre ici et se choisit ; la reprise entière était refusée (23/12/2026).
 */
export default function ModalReprendreContrat({ contrat, participant, agenda, creerSeances, reprendre, onChangerFin, onClose }: {
  contrat: Contrat;
  participant: Participant;
  agenda: Seance[];
  creerSeances: (data: Omit<Seance, 'id'>[], options?: { ignorerChevauchements?: boolean }) => Promise<Seance[]>;
  reprendre: (id: string, nouvelleDateFin?: string, rythme?: Rythme) => Promise<boolean>;
  /** Contrat à durée fixe fini pendant la pause : la fin se corrige d'abord. */
  onChangerFin: () => void;
  onClose: () => void;
}) {
  const [enCours, setEnCours] = useState(false);
  const decision = evaluerReprise(contrat, aujourdhui());
  const seancesDuContrat = agenda.filter(s => s.contratId === contrat.id);
  const expire = decision.type === 'bloque';
  const rythme = expire ? null : rythmeReelDuContrat(contrat, seancesDuContrat, decision.debutGeneration);
  const prevues = expire ? [] : calculerSeancesReprise({
    contrat, participant, debutGeneration: decision.debutGeneration, finGeneration: decision.finGeneration,
    // Reflète la contrainte de la base : une séance non annulée par contrat et par jour.
    datesDejaCouvertes: seancesDuContrat.filter(s => s.statut !== 'annulee').map(s => s.date),
    seancesDuContrat,
  });
  const placement = usePlacement(prevues, agenda);
  const nb = placement.retenues.length;

  async function confirmer() {
    if (expire || !rythme) return;
    setEnCours(true);
    try {
      // Les séances d'abord : si leur création échoue, le contrat reste en pause et un nouvel essai repart proprement.
      if (nb > 0) await creerSeances(placement.retenues, { ignorerChevauchements: true });
      if (!(await reprendre(contrat.id, decision.type === 'prolonge' ? decision.nouvelleDateFin : undefined, rythme))) return;
      toast.success(nb > 0 ? `Contrat repris, ${nb} séance${nb > 1 ? 's' : ''} dans l’agenda` : 'Contrat repris');
      onClose();
    } catch (err) {
      // bulkCreerSeances a déjà affiché l'erreur ; la fenêtre reste ouverte pour réessayer.
      console.error('[ModalReprendreContrat]', err);
    } finally {
      setEnCours(false);
    }
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4" style={{ zIndex: 1010 }}>
      <div role="dialog" aria-modal="true" aria-labelledby="titre-reprise" className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 space-y-4 max-h-[90vh] overflow-y-auto overscroll-contain">
        <h3 id="titre-reprise" className="font-semibold text-dark">Reprendre le contrat</h3>
        {expire || !rythme ? (
          <p className="text-sm text-dark">Ce contrat a fini pendant la pause. Changez d’abord sa fin, puis reprenez-le.</p>
        ) : (
          <div className="bg-gray-50 border border-gray-100 rounded-xl px-4 py-3 space-y-1.5">
            <p className="text-sm text-dark">
              {rythme.creneaux.length > 0
                ? <><strong>{nb} séance{nb > 1 ? 's' : ''}</strong> à créer du {formatDate(decision.debutGeneration)} au {formatDate(decision.finGeneration)}.</>
                : 'Jours variables : aucune séance placée, vous les ajoutez dans l’agenda.'}
            </p>
            {rythme.creneaux.length > 0 && <p className="text-xs text-gray-600">Rythme {rythme.source === 'agenda' ? 'd’avant la pause' : 'du contrat'} : {decrireRythme(rythme)}.</p>}
          </div>
        )}
        <AvertissementsPlacement placement={placement} />
        <div className="flex gap-3">
          <button onClick={onClose} disabled={enCours} className="flex-1 py-2 border border-gray-200 rounded-xl text-sm text-gray-600 hover:bg-gray-50 disabled:opacity-50">Annuler</button>
          <button onClick={() => expire ? onChangerFin() : void confirmer()} disabled={enCours} className="flex-1 py-2 rounded-xl text-sm font-semibold bg-primary text-white hover:bg-dark disabled:opacity-50">
            {expire ? 'Changer la fin' : enCours ? 'Reprise…' : 'Reprendre'}
          </button>
        </div>
      </div>
    </div>
  );
}
