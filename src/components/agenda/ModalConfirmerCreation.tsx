import { useState, useMemo } from 'react';
import { X, Loader } from 'lucide-react';
import { format } from 'date-fns';
import type { Participant, Seance } from '../../types';
import { datesManquantes, trouveChevauchements, addMinutes } from '../../utils/horaires';
import { formatDate, type DropPendant } from '../../lib/agendaCommun';
import { jourFerie } from '../../lib/joursFeries';
import AvertissementFeries from '../contrat/AvertissementFeries';
import { datesDuDepot } from '../../lib/agendaV2';

// ── Confirmation de création (équivalent de ModalConfirmDrop, non exporté
//    depuis PlanningGrilleView.tsx — nouvelle implémentation, même logique
//    d'appel : genererDatesSeances, datesManquantes, trouveChevauchements) ──

export default function ModalConfirmerCreation({ info, seances, participantMap, onConfirm, onCancel }: {
  info: DropPendant;
  seances: Seance[];
  participantMap: Map<string, Participant>;
  // datesExclues : occurrences en conflit ou fériées que l'enseignant a choisi de ne pas créer.
  onConfirm: (heureDebut: string, duree: number, datesExclues: string[], seulementCeJour: boolean) => Promise<void>;
  onCancel: () => void;
}) {
  const { participant, contrat, date } = info;
  const [heureDebut, setHeureDebut] = useState(format(date, 'HH:mm'));
  const [duree, setDuree] = useState(contrat.dureeMinutes);
  const [placerFeries, setPlacerFeries] = useState(true);
  const [loading, setLoading] = useState(false);
  // Retour de Pierre (21/12/2026) : déposer une personne sur un jour créait toute la série, et il fallait
  // supprimer les autres une à une. La séance du jour visé d'abord ; la série reste à un clic.
  const [seulementCeJour, setSeulementCeJour] = useState(true);

  const heureFin = addMinutes(heureDebut, duree);

  const datesGenerees = useMemo(() => datesDuDepot(info, seulementCeJour), [info, seulementCeJour]);
  const datesPrevues = useMemo(
    () => datesManquantes(seances, participant.id, contrat.id, datesGenerees),
    [seances, participant.id, contrat.id, datesGenerees],
  );
  const dates = useMemo(() => placerFeries ? datesPrevues : datesPrevues.filter(d => !jourFerie(d)), [datesPrevues, placerFeries]);

  const conflits = useMemo(
    () => trouveChevauchements(seances, dates.map(d => ({ date: d, heureDebut, heureFin }))),
    [seances, dates, heureDebut, heureFin],
  );

  // Retour de Pierre (28/11/2026) : un conflit sur une occurrence lointaine
  // bloquait toute la série, alors que le créneau du jour était libre et le
  // bénéficiaire en face de lui. Un conflit est désormais un avertissement :
  // l'enseignant voit les dates touchées et choisit de tout créer ou de
  // laisser de côté ces dates. Aucune séance existante n'est jamais déplacée
  // ni supprimée ici.
  const datesEnConflit = useMemo(() => [...new Set(conflits.map(c => c.creneau.date))], [conflits]);
  const nbSansConflit = dates.length - datesEnConflit.length;

  async function handleConfirmer(exclureConflits: boolean) {
    if (dates.length === 0) return;
    if (exclureConflits && nbSansConflit === 0) return;
    setLoading(true);
    try {
      await onConfirm(heureDebut, duree, [...datesPrevues.filter(d => !dates.includes(d)), ...(exclureConflits ? datesEnConflit : [])], seulementCeJour);
    } catch {
      // Déjà signalé par un toast (message humain, voir messageErreurSeance
      // dans useAgenda) — on absorbe juste l'exception pour ne pas la
      // laisser remonter en rejet non géré ; la modale reste ouverte.
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4" style={{ zIndex: 1010 }}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md max-h-full overflow-y-auto overscroll-contain">
        <div className="flex items-center justify-between px-6 pt-5 pb-4 border-b border-gray-100">
          <h3 className="text-base font-bold text-dark">Planifier la séance</h3>
          <button onClick={onCancel} className="text-gray-400 hover:text-gray-600 p-1"><X size={16} /></button>
        </div>

        <div className="px-6 py-4 space-y-4">
          <div className="bg-gray-50 rounded-xl px-4 py-3">
            <p className="text-xs text-gray-500 mb-0.5">Bénéficiaire</p>
            <p className="text-sm font-semibold text-dark">{participant.prenom} {participant.nom}</p>
          </div>

          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Séances à créer">
            {[{ v: true, l: 'Cette séance seulement' }, { v: false, l: 'Toute la série du contrat' }].map(({ v, l }) => (
              <button key={l} type="button" aria-pressed={seulementCeJour === v} onClick={() => setSeulementCeJour(v)}
                className={`px-3 py-2.5 rounded-xl border-2 text-sm font-semibold transition-colors ${seulementCeJour === v ? 'border-primary bg-primary/5 text-dark' : 'border-gray-200 text-gray-600 hover:border-primary/40'}`}>
                {l}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="bg-gray-50 rounded-xl px-4 py-3">
              <p className="text-xs text-gray-500 mb-0.5">{seulementCeJour ? 'Jour' : 'À partir du'}</p>
              <p className="text-sm font-semibold text-dark">
                {date.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'short' })}
              </p>
            </div>
            <div className="bg-gray-50 rounded-xl px-4 py-3">
              <label className="block text-xs text-gray-500 mb-0.5">Heure de début</label>
              <input type="time" step={60} value={heureDebut} onChange={e => setHeureDebut(e.target.value)}
                className="w-full bg-transparent text-sm font-semibold text-dark focus:outline-none" />
              <p className="text-xs text-gray-400 mt-0.5">→ fin {heureFin}</p>
            </div>
          </div>

          {contrat.dureesSeances.length > 1 ? (
            <div>
              <label className="block text-xs text-gray-500 mb-1">Durée de la séance</label>
              <select value={duree} onChange={e => setDuree(Number(e.target.value))}
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-primary">
                {contrat.dureesSeances.map(d => <option key={d} value={d}>{d} min</option>)}
              </select>
            </div>
          ) : (
            <p className="text-xs text-gray-500">Durée : <span className="font-medium text-dark">{duree} min</span></p>
          )}

          {dates.length > 0 ? (
            <div className="bg-primary/5 border border-primary/20 rounded-xl px-4 py-3">
              <p className="text-xs text-gray-600">
                <span className="font-semibold text-primary">{dates.length} séance{dates.length > 1 ? 's' : ''}</span>
                {seulementCeJour ? ' à créer ce jour-là' : ' à créer sur la durée du contrat'}
              </p>
              <p className="text-xs text-gray-400 mt-0.5">
                {seulementCeJour ? formatDate(dates[0]) : `${formatDate(dates[0])} → ${formatDate(dates[dates.length - 1])}`}
              </p>
              {datesGenerees.length > datesPrevues.length && (
                <p className="text-xs text-gray-400 mt-0.5">
                  ({datesGenerees.length - datesPrevues.length} déjà existante{datesGenerees.length - datesPrevues.length > 1 ? 's' : ''} pour ce contrat, ignorée{datesGenerees.length - datesPrevues.length > 1 ? 's' : ''})
                </p>
              )}
            </div>
          ) : datesPrevues.length === 0 && (
            <p className="text-xs text-orange-700 bg-orange-50 rounded-xl px-4 py-3">
              {datesGenerees.length === 0
                ? seulementCeJour ? 'Ce jour est en dehors des dates du contrat.' : 'Aucune date disponible dans ce contrat.'
                : `${participant.prenom} a déjà une séance ${seulementCeJour ? 'ce jour-là' : 'planifiée à chacune de ces dates'} pour ce contrat.`}
            </p>
          )}

          <AvertissementFeries dates={datesPrevues} placer={placerFeries} onPlacer={setPlacerFeries} />

          {conflits.length > 0 && (
            <div className="bg-amber-light border border-amber/20 rounded-xl px-4 py-3" data-testid="avertissement-conflits-serie">
              <p className="text-xs font-semibold text-ink">
                Attention, {seulementCeJour ? 'ce créneau est déjà pris.' : `${conflits.length > 1 ? `${conflits.length} conflits ont été détectés` : 'un conflit a été détecté'} sur ${conflits.length > 1 ? 'des occurrences' : 'une occurrence'} de cette série. Souhaitez-vous tout de même créer vos séances ?`}
              </p>
              <ul className="mt-2 space-y-1 max-h-32 overflow-y-auto">
                {conflits.map(({ creneau, existante }) => {
                  const nom = participantMap.get(existante.participantId);
                  const nomAffiche = nom ? `${nom.prenom} ${nom.nom[0]}.` : 'un autre rendez-vous';
                  return (
                    <li key={`${creneau.date}-${existante.id}`} className="text-xs text-dark">
                      {formatDate(creneau.date)} : {existante.heureDebut}–{existante.heureFin} avec {nomAffiche}
                    </li>
                  );
                })}
              </ul>
              <p className="text-xs text-gray-500 mt-2">Les rendez-vous existants ne seront ni déplacés ni supprimés.</p>
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-3 px-6 py-4 border-t border-gray-100">
          <button onClick={onCancel}
            className="flex-1 py-2 border border-gray-200 rounded-xl text-sm text-gray-600 hover:bg-gray-50 transition-colors">
            Annuler
          </button>
          {conflits.length > 0 && nbSansConflit > 0 && (
            <button onClick={() => void handleConfirmer(true)} disabled={loading}
              className="flex-1 py-2 border border-primary text-primary rounded-xl text-sm font-semibold hover:bg-primary/5 transition-colors disabled:opacity-50">
              Sans les dates en conflit ({nbSansConflit})
            </button>
          )}
          <button onClick={() => void handleConfirmer(false)} disabled={loading || dates.length === 0}
            className={`flex-1 py-2 rounded-xl text-sm font-semibold transition-colors disabled:opacity-50 flex items-center justify-center gap-2 ${
              dates.length === 0 ? 'bg-gray-200 text-gray-500 cursor-not-allowed' : 'bg-primary text-white hover:bg-dark'
            }`}>
            {loading
              ? <><Loader size={14} className="animate-spin" />En cours…</>
              : dates.length === 0
                ? 'Rien à créer'
                : conflits.length > 0
                  ? `Créer quand même (${dates.length})`
                  : `Confirmer (${dates.length})`}
          </button>
        </div>
      </div>
    </div>
  );
}
