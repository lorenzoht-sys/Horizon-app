import { useState } from 'react';
import { toast } from 'sonner';
import type { CoursCollectif, EvenementAgenda, Participant, RaisonAnnulation, Seance } from '../../types';
import { dateDeReport, dejaPrise, evenementsAbsence, joursAbsence, JOURS_ABSENCE_MAX, joursEntre, seancesPendant } from '../../lib/absences';
import { formatDate } from '../../lib/agendaCommun';
import { aujourdhui } from '../../lib/dates';

/** Réponse de Pierre (23/12/2026) : maintenir, annuler sans facturer, reporter, ou tout annuler d'un coup. */
type Choix = { action: 'annuler' | 'maintenir' | 'reporter'; date?: string };

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`;

/** « Je suis absent du… au… » : bloque les jours et propose d'annuler en une fois les séances concernées. */
export default function ModalAbsence({ dateInitiale, seances, coursCollectifs, evenements, participantMap, creerEvenements, annulerEnGroupe, reporterSeance, onClose }: {
  dateInitiale?: string;
  seances: Seance[];
  coursCollectifs: CoursCollectif[];
  evenements: EvenementAgenda[];
  participantMap: Map<string, Pick<Participant, 'prenom' | 'nom'>>;
  creerEvenements: (data: Omit<EvenementAgenda, 'id'>[]) => Promise<boolean>;
  annulerEnGroupe: (ids: readonly string[], motif: RaisonAnnulation) => Promise<{ faites: number; echec: boolean }>;
  reporterSeance: (seance: Seance, date: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const [du, setDu] = useState(dateInitiale ?? aujourdhui());
  const [au, setAu] = useState(dateInitiale ?? aujourdhui());
  const [motif, setMotif] = useState('Congés');
  const [choix, setChoix] = useState<Record<string, Choix>>({});
  const [enCours, setEnCours] = useState(false);

  const jours = joursEntre(du, au);
  const concernees = seancesPendant(jours, seances);
  const absents = new Set([...jours, ...joursAbsence(evenements).keys()]);
  const choixDe = (s: Seance): Choix => choix[s.id] ?? { action: 'annuler' };
  const choisir = (s: Seance, c: Choix) => setChoix(prev => ({ ...prev, [s.id]: c }));
  const aAnnuler = concernees.filter(s => choixDe(s).action === 'annuler');
  const aReporter = concernees.filter(s => choixDe(s).action === 'reporter');
  const erreurReport = (s: Seance): string | null => {
    const date = choixDe(s).date;
    if (!date) return 'Choisissez une date.';
    if (absents.has(date)) return 'Vous êtes absent ce jour-là.';
    return dejaPrise(s, date, seances) ? 'Cette personne a déjà une séance ce jour-là.' : null;
  };
  const nbCours = coursCollectifs.filter(c => c.statut === 'planifie' && jours.includes(c.date)).length;

  async function enregistrer() {
    setEnCours(true);
    try {
      // L'absence d'abord : si l'annulation échoue, un nouvel essai ne double pas les jours et reprend les séances restantes.
      if (!(await creerEvenements(evenementsAbsence(jours, motif.trim(), evenements)))) return;
      for (const s of aReporter) if (!(await reporterSeance(s, choixDe(s).date!))) return;
      const { faites, echec } = await annulerEnGroupe(aAnnuler.map(s => s.id), 'indisponibilite_personnelle');
      if (echec) return;
      toast.success(['Absence enregistrée',
        faites > 0 && `${pluriel(faites, 'séance')} annulée${faites > 1 ? 's' : ''}`,
        aReporter.length > 0 && `${pluriel(aReporter.length, 'séance')} reportée${aReporter.length > 1 ? 's' : ''}`,
      ].filter(Boolean).join(', '));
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
            <p className="text-sm text-dark"><strong>{pluriel(concernees.length, 'séance')}</strong> pendant cette absence.</p>
            {concernees.length > 1 && (
              <div className="flex gap-4 text-xs font-semibold text-primary">
                <button type="button" className="underline" onClick={() => setChoix({})}>Tout annuler</button>
                <button type="button" className="underline" onClick={() => setChoix(Object.fromEntries(concernees.map(s => [s.id, { action: 'maintenir' }])))}>Tout maintenir</button>
              </div>
            )}
            <ul className="max-h-60 overflow-y-auto space-y-3">
              {concernees.map(s => {
                const p = participantMap.get(s.participantId);
                const nom = p ? `${p.prenom} ${p.nom}` : 'Bénéficiaire';
                return (
                  <li key={s.id}>
                    <div className="flex items-center justify-between gap-2 text-sm text-dark">
                      <span className="min-w-0">{formatDate(s.date)}, {s.heureDebut.slice(0, 5)}<br />{nom}</span>
                      <select aria-label={`${nom}, ${formatDate(s.date)}`} value={choixDe(s).action}
                        onChange={e => {
                          const action = e.target.value as Choix['action'];
                          choisir(s, action === 'reporter' ? { action, date: dateDeReport(s, au, seances, absents) } : { action });
                        }}
                        className="flex-shrink-0 border border-gray-200 rounded-lg px-2 py-1.5 text-sm bg-white focus:outline-none focus:border-primary">
                        <option value="annuler">Annuler</option>
                        <option value="maintenir">Maintenir</option>
                        <option value="reporter">Reporter</option>
                      </select>
                    </div>
                    {choixDe(s).action === 'reporter' && (
                      <div className="mt-1.5">
                        <input type="date" aria-label={`Reporter ${nom} au`} value={choixDe(s).date ?? ''} onChange={e => choisir(s, { action: 'reporter', date: e.target.value })}
                          className="w-full min-w-0 border border-gray-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:border-primary" />
                        <p className={`text-xs mt-1 ${erreurReport(s) ? 'text-red' : 'text-gray-600'}`}>{erreurReport(s) ?? `Même heure, ${s.heureDebut.slice(0, 5)}. Modifiable ensuite dans l’agenda.`}</p>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            <p className="text-xs text-gray-600">Une séance annulée n’est pas facturée, reste dans l’historique et peut être restaurée. Les séances suivantes ne changent pas. Horizon n’envoie aucun message : pensez à prévenir vos bénéficiaires.</p>
          </div>
        )}
        {nbCours > 0 && <p className="text-xs text-dark bg-orange-50 border border-orange-200 rounded-xl px-4 py-3">{`${nbCours} cours`} collectif{nbCours > 1 ? 's' : ''} pendant cette absence : à annuler depuis l’agenda, en ouvrant le cours.</p>}

        <div className="flex gap-3">
          <button onClick={onClose} disabled={enCours} className="flex-1 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-600 hover:bg-gray-50 disabled:opacity-50">Fermer</button>
          <button onClick={() => void enregistrer()} disabled={enCours || jours.length === 0 || !motif.trim() || aReporter.some(erreurReport)}
            className="flex-1 py-2.5 rounded-xl text-sm font-semibold bg-primary text-white hover:bg-dark disabled:opacity-50">
            {enCours ? 'Enregistrement…' : aAnnuler.length > 0 ? `Enregistrer, annuler ${pluriel(aAnnuler.length, 'séance')}` : 'Enregistrer'}
          </button>
        </div>
      </div>
    </div>
  );
}
