import { useState } from 'react';
import { toast } from 'sonner';
import type { CoursCollectif, EvenementAgenda, Participant, RaisonAnnulation, Seance } from '../../types';
import { evenementsAbsence, JOURS_ABSENCE_MAX, joursEntre, seancesPendant } from '../../lib/absences';
import { formatDate } from '../../lib/agendaCommun';
import { aujourdhui } from '../../lib/dates';

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`;

/** « Je suis absent du… au… » : bloque les jours et propose d'annuler en une fois les séances concernées. */
export default function ModalAbsence({ dateInitiale, seances, coursCollectifs, evenements, participantMap, creerEvenements, annulerEnGroupe, onClose }: {
  dateInitiale?: string;
  seances: Seance[];
  coursCollectifs: CoursCollectif[];
  evenements: EvenementAgenda[];
  participantMap: Map<string, Pick<Participant, 'prenom' | 'nom'>>;
  creerEvenements: (data: Omit<EvenementAgenda, 'id'>[]) => Promise<boolean>;
  annulerEnGroupe: (ids: readonly string[], motif: RaisonAnnulation) => Promise<{ faites: number; echec: boolean }>;
  onClose: () => void;
}) {
  const [du, setDu] = useState(dateInitiale ?? aujourdhui());
  const [au, setAu] = useState(dateInitiale ?? aujourdhui());
  const [motif, setMotif] = useState('Congés');
  // Séances que le praticien assure quand même.
  const [gardees, setGardees] = useState<ReadonlySet<string>>(new Set());
  const [enCours, setEnCours] = useState(false);

  const jours = joursEntre(du, au);
  const concernees = seancesPendant(jours, seances);
  const aAnnuler = concernees.filter(s => !gardees.has(s.id));
  const nbCours = coursCollectifs.filter(c => c.statut === 'planifie' && jours.includes(c.date)).length;

  async function enregistrer() {
    setEnCours(true);
    try {
      // L'absence d'abord : si l'annulation échoue, un nouvel essai ne double pas les jours et reprend les séances restantes.
      if (!(await creerEvenements(evenementsAbsence(jours, motif.trim(), evenements)))) return;
      const { faites, echec } = await annulerEnGroupe(aAnnuler.map(s => s.id), 'indisponibilite_personnelle');
      if (echec) return;
      toast.success(faites > 0 ? `Absence enregistrée, ${pluriel(faites, 'séance')} annulée${faites > 1 ? 's' : ''}` : 'Absence enregistrée');
      onClose();
    } finally {
      setEnCours(false);
    }
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4" style={{ zIndex: 1010 }}>
      <div role="dialog" aria-modal="true" aria-labelledby="titre-absence" className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 space-y-4 max-h-[90vh] overflow-y-auto overscroll-contain">
        <h3 id="titre-absence" className="font-semibold text-dark">Je suis absent</h3>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs text-gray-500 min-w-0">Du
            <input type="date" value={du} onChange={e => { setDu(e.target.value); if (e.target.value > au) setAu(e.target.value); }}
              className="mt-1 w-full min-w-0 border border-gray-200 rounded-xl px-3 py-2 text-sm text-dark focus:outline-none focus:border-primary" />
          </label>
          <label className="block text-xs text-gray-500 min-w-0">Au (inclus)
            <input type="date" value={au} min={du} onChange={e => setAu(e.target.value)}
              className="mt-1 w-full min-w-0 border border-gray-200 rounded-xl px-3 py-2 text-sm text-dark focus:outline-none focus:border-primary" />
          </label>
        </div>
        {jours.length === 0 && <p className="text-xs text-red">Choisissez une fin après le début, dans la limite de {JOURS_ABSENCE_MAX} jours.</p>}
        <label className="block text-xs text-gray-500">Motif (pour vous)
          <input type="text" value={motif} maxLength={60} onChange={e => setMotif(e.target.value)}
            className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2 text-sm text-dark focus:outline-none focus:border-primary" />
        </label>

        {concernees.length > 0 && (
          <div className="border border-gray-200 rounded-xl px-4 py-3 space-y-2">
            <p className="text-sm text-dark"><strong>{pluriel(concernees.length, 'séance')}</strong> pendant cette absence. Décochez celles que vous assurez quand même.</p>
            <ul className="max-h-44 overflow-y-auto space-y-1.5">
              {concernees.map(s => {
                const p = participantMap.get(s.participantId);
                return (
                  <li key={s.id}>
                    <label className="flex items-center gap-2 text-sm text-dark">
                      <input type="checkbox" checked={!gardees.has(s.id)} onChange={() => setGardees(prev => {
                        const suite = new Set(prev);
                        if (!suite.delete(s.id)) suite.add(s.id);
                        return suite;
                      })} />
                      <span>{formatDate(s.date)}, {s.heureDebut.slice(0, 5)} : {p ? `${p.prenom} ${p.nom}` : 'Bénéficiaire'}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
            <p className="text-xs text-gray-600">Une séance annulée peut être restaurée. Horizon n’envoie aucun message : pensez à prévenir vos bénéficiaires.</p>
          </div>
        )}
        {nbCours > 0 && <p className="text-xs text-dark bg-orange-50 border border-orange-200 rounded-xl px-4 py-3">{`${nbCours} cours`} collectif{nbCours > 1 ? 's' : ''} pendant cette absence : à annuler depuis l’agenda, en ouvrant le cours.</p>}

        <div className="flex gap-3">
          <button onClick={onClose} disabled={enCours} className="flex-1 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-600 hover:bg-gray-50 disabled:opacity-50">Fermer</button>
          <button onClick={() => void enregistrer()} disabled={enCours || jours.length === 0 || !motif.trim()}
            className="flex-1 py-2.5 rounded-xl text-sm font-semibold bg-primary text-white hover:bg-dark disabled:opacity-50">
            {enCours ? 'Enregistrement…' : aAnnuler.length > 0 ? `Enregistrer et annuler ${pluriel(aAnnuler.length, 'séance')}` : 'Enregistrer'}
          </button>
        </div>
      </div>
    </div>
  );
}
