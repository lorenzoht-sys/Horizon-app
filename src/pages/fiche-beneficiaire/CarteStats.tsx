import { useNavigate } from 'react-router-dom';
import { differenceInCalendarDays } from 'date-fns';
import { FileText, Calendar, Repeat, CalendarRange, Clock } from 'lucide-react';
import BadgeSeancesRestantes from '../../components/ui/BadgeSeancesRestantes';
import { calculerStatutSeancesSemaine } from '../../utils/horaires';
import type { Participant, Contrat, Seance } from '../../types';
import { SectionLabel } from './communs';
import { progressionContrat } from '../../lib/progressionContrat';
import { suiviContrat } from '../../lib/suiviContrat';
import { decrireRythme } from '../../lib/rythmeContrat';
import { aujourdhui } from '../../lib/dates';

const RAYON = 26;
const TOUR = 2 * Math.PI * RAYON;

function formatDateCourt(date: string): string {
  return new Date(date + 'T12:00').toLocaleDateString('fr-FR', {
    weekday: 'short', day: 'numeric', month: 'short',
  });
}

// ── CarteStats ────────────────────────────────────────────────────────────────

export function CarteStats({ participant, contratActif, dernierContrat, prochaineSeance, seances, onPoursuivre }: {
  participant: Participant;
  contratActif: Contrat | null;
  /** Sans contrat actif : celui à reprendre ou à prolonger, plutôt que d'en créer un autre. */
  dernierContrat?: Contrat;
  prochaineSeance: Seance | null;
  seances: Seance[];
  onPoursuivre: (c: Contrat) => void;
}) {
  const navigate = useNavigate();
  const joursAvantFin = contratActif
    ? differenceInCalendarDays(new Date(contratActif.dateFin + 'T12:00'), new Date(aujourdhui() + 'T12:00')) : null;
  const progression = contratActif && progressionContrat(contratActif, seances);
  const suivi = contratActif && suiviContrat(contratActif, seances, aujourdhui());
  const statutSeances = calculerStatutSeancesSemaine(contratActif, seances);

  return (
    <div className="carte-fiche bg-white rounded-[18px] p-4 sm:p-5 shadow-sm" style={{ border: '1px solid #E2EEEE' }}>
      <SectionLabel>Suivi en cours</SectionLabel>

      {contratActif && progression && suivi ? (
        <>
          <div className="flex items-center gap-4 mb-3">
            {/* L'anneau est le temps écoulé. Il montrait « 100 % » dès que tout ce qui était PLACÉ était fait,
                même neuf mois avant la fin (23/12/2026). Sans date de fin, pas d'anneau. */}
            {!contratActif.dureeIndeterminee && (
              <svg width="64" height="64" viewBox="0 0 64 64" role="img" aria-label={`Contrat écoulé à ${suivi.tempsEcoule} %`}>
                <circle cx="32" cy="32" r={RAYON} fill="none" stroke="#E6EEF0" strokeWidth="7" />
                <circle cx="32" cy="32" r={RAYON} fill="none" stroke="var(--color-teal)" strokeWidth="7"
                  strokeLinecap="round" strokeDasharray={`${(TOUR * suivi.tempsEcoule) / 100} ${TOUR}`} transform="rotate(-90 32 32)" />
                <text x="32" y="36" textAnchor="middle" fontSize="13" fontWeight="800" fill="#1A2332">{suivi.tempsEcoule}%</text>
              </svg>
            )}
            <div>
              <div className="text-[20px] font-extrabold text-gray-900 leading-none">
                {progression.realisees} <span className="text-[13px] font-semibold text-gray-600">{progression.realisees > 1 ? 'séances réalisées' : 'séance réalisée'}</span>
              </div>
              <div className="text-[12px] text-gray-500 mt-1.5">
                {suivi.aVenir} à venir{suivi.aConfirmer > 0 ? ` · ${suivi.aConfirmer} à confirmer` : ''}
                {contratActif.dureeIndeterminee ? ' · sans date de fin' : ` · contrat écoulé à ${suivi.tempsEcoule} %`}
              </div>
            </div>
          </div>
          <div className="space-y-1 text-[13px] text-gray-500">
            <div className="flex items-center gap-1.5 flex-wrap">
              <Repeat size={13} className="text-gray-400" aria-hidden="true" />
              <span>{suivi.rythme.creneaux.length > 0 ? decrireRythme(suivi.rythme) : `${contratActif.nbSeancesSemaine} séance${contratActif.nbSeancesSemaine > 1 ? 's' : ''}/semaine · ${contratActif.dureeMinutes} min`}</span>
              <BadgeSeancesRestantes statut={statutSeances} />
            </div>
            <div className="flex items-center gap-1.5"><CalendarRange size={13} className="text-gray-400" aria-hidden="true" />{new Date(contratActif.dateDebut + 'T12:00').toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit' })} → {new Date(contratActif.dateFin + 'T12:00').toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit' })}</div>
          </div>

          {prochaineSeance && (
            <div className="prochain-rdv-fiche mt-3 inline-flex items-center gap-1.5 text-[12px] font-semibold px-3 py-1.5 rounded-full" style={{ background: '#E6F8F8', color: '#1A9999' }}>
              <Calendar size={11} />
              Prochain RDV : {formatDateCourt(prochaineSeance.date)} · {prochaineSeance.heureDebut}
            </div>
          )}

          {joursAvantFin !== null && !contratActif.dureeIndeterminee && joursAvantFin <= 14 && joursAvantFin >= 0 && (
            <div className="mt-3 rounded-lg px-3 py-2 text-[12px] font-semibold" style={{ background: '#FFF7E6', color: '#B45309' }}>
              <Clock size={12} className="inline -mt-0.5 mr-1" aria-hidden="true" />Contrat se termine dans {joursAvantFin} jour{joursAvantFin > 1 ? 's' : ''}
              {' · '}<button type="button" onClick={() => onPoursuivre(contratActif)} className="font-bold underline">Prolonger</button>
            </div>
          )}
        </>
      ) : (
        <div className="flex flex-col items-center justify-center py-5 text-center">
          <div className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center mb-3">
            <FileText size={18} className="text-gray-400" />
          </div>
          <p className="text-[13px] text-gray-600 font-medium mb-1">{dernierContrat?.statut === 'suspendu' ? 'Contrat en pause' : dernierContrat?.statut === 'a_venir' ? 'Contrat pas encore commencé' : 'Aucun contrat actif'}</p>
          <p className="text-[12px] text-gray-500 mb-3">{!dernierContrat ? 'Créez un contrat pour commencer le suivi'
            : dernierContrat.statut === 'termine' ? `Le dernier s’est terminé le ${formatDateCourt(dernierContrat.dateFin)}`
            : dernierContrat.statut === 'a_venir' ? `Il commence le ${formatDateCourt(dernierContrat.dateDebut)}` : 'Ses séances reviennent dans l’agenda à la reprise'}</p>
          {dernierContrat && dernierContrat.statut !== 'a_venir' && (
            <button type="button" onClick={() => onPoursuivre(dernierContrat)}
              className="inline-flex items-center gap-1.5 text-[13px] font-semibold px-4 py-2 rounded-lg text-white mb-2" style={{ background: '#147A64' }}>
              {dernierContrat.statut === 'suspendu' ? 'Reprendre le contrat' : 'Prolonger ce contrat'}
            </button>
          )}
          {!dernierContrat && (
          <button
            onClick={() => navigate(`/participant/${participant.id}/contrat/nouveau`)}
            className="inline-flex items-center gap-1.5 border text-[13px] font-semibold px-4 py-2 rounded-lg transition-colors hover:bg-teal-50"
            style={{ borderColor: 'var(--color-teal)', color: 'var(--color-teal)' }}
          >
            + Créer un contrat
          </button>
          )}
        </div>
      )}
    </div>
  );
}
