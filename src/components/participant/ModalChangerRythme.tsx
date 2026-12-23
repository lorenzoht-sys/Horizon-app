import { useState } from 'react';
import { toast } from 'sonner';
import type { Contrat, Participant, PeriodiciteContrat, Seance } from '../../types';
import { ajouterJoursCalendaires } from '../../utils/horaires';
import { aujourdhui } from '../../lib/dates';
import { formatDate } from '../../lib/agendaCommun';
import { planChangementRythme } from '../../lib/changementRythme';
import type { Rythme } from '../../lib/rythmeContrat';
import { trierJours, versSeancesAgenda, type Horaire, type JourSeance } from '../../lib/seancesNouveauContrat';
import ChoixRythme, { type JoursVariables } from '../contrat/ChoixRythme';
import { joursVariables } from '../../lib/frequenceContrat';
import AvertissementJours from '../contrat/AvertissementJours';
import { useJoursParticuliers } from '../../hooks/useJoursParticuliers';
import AvertissementConflits from '../contrat/AvertissementConflits';

const seances = (n: number, suite: string) => `${n} séance${n > 1 ? 's' : ''} ${suite}${n > 1 ? 's' : ''}`;
const dates = (liste: Seance[]) => liste.slice(0, 5).map(s => formatDate(s.date)).join(', ') + (liste.length > 5 ? '…' : '');

/** Nouveaux jours, heures ou fréquence d'un contrat en cours, à partir d'une date. Rien n'est écrit avant le clic. */
export default function ModalChangerRythme({ contrat, participant, rythmeActuel, agenda, changerRythme, passerEnJoursVariables, retirerPlanifiees, creerSeances, onClose }: {
  contrat: Contrat;
  participant: Participant;
  rythmeActuel: Rythme;
  agenda: Seance[];
  changerRythme: (id: string, rythme: Rythme, periodicite: PeriodiciteContrat) => Promise<boolean>;
  passerEnJoursVariables: (id: string, nb: number, duree: number, periodicite: PeriodiciteContrat) => Promise<boolean>;
  retirerPlanifiees: (ids: readonly string[]) => Promise<boolean>;
  creerSeances: (data: Omit<Seance, 'id'>[], options?: { ignorerChevauchements?: boolean }) => Promise<Seance[]>;
  onClose: () => void;
}) {
  const demain = ajouterJoursCalendaires(aujourdhui(), 1);
  const debutMin = contrat.dateDebut > demain ? contrat.dateDebut : demain;
  const [debut, setDebut] = useState(debutMin);
  const [periodicite, setPeriodicite] = useState<PeriodiciteContrat>(contrat.periodicite ?? 'semaine');
  const [jours, setJours] = useState<JourSeance[]>(() => trierJours(rythmeActuel.creneaux.map(c => c.jour)));
  const [horaires, setHoraires] = useState<Partial<Record<JourSeance, Horaire>>>(() =>
    Object.fromEntries(rythmeActuel.creneaux.map(c => [c.jour, { heureDebut: c.heureDebut, dureeMinutes: c.dureeMinutes }])));
  const [variables, setVariables] = useState<JoursVariables>({ actif: joursVariables(contrat), nb: contrat.nbSeancesSemaine, duree: contrat.dureeMinutes });
  const [placerConflits, setPlacerConflits] = useState(false);
  const joursParticuliers = useJoursParticuliers();
  const [enCours, setEnCours] = useState(false);

  // Un jour ajouté reprend l'heure et la durée du premier jour actuel.
  const premier = rythmeActuel.creneaux[0];
  const horaireDe = (jour: JourSeance): Horaire =>
    horaires[jour] ?? { heureDebut: premier?.heureDebut ?? '09:00', dureeMinutes: premier?.dureeMinutes ?? contrat.dureeMinutes };

  const dateValide = debut >= debutMin && debut <= contrat.dateFin;
  const complet = jours.length > 0 && jours.every(j => horaireDe(j).heureDebut !== '');
  const plan = !variables.actif && dateValide && complet ? planChangementRythme({
    contrat, rythmeActuel, seances: agenda, debut, jours, periodicite, horaires: Object.fromEntries(jours.map(j => [j, horaireDe(j)])),
  }) : null;
  const { garde } = joursParticuliers;
  const conflits = plan?.conflits.filter(c => garde(c.creneau.date)) ?? [];
  const enConflit = new Set(conflits.map(c => c.creneau.date));
  const aPlacer = plan?.aCreer.filter(s => garde(s.date) && (placerConflits || !enConflit.has(s.date))) ?? [];
  const rienAChanger = plan !== null && plan.aRetirer.length === 0 && plan.aCreer.length === 0;

  async function enregistrer() {
    if (!plan && !variables.actif) return;
    setEnCours(true);
    try {
      if (!plan) {
        if (!(await passerEnJoursVariables(contrat.id, periodicite === 'semaine' ? variables.nb : 1, variables.duree, periodicite))) return;
        toast.success('Contrat à jours variables');
        onClose();
        return;
      }
      // Contrat, retrait, création : après un échec, le plan se recalcule sur ce qui reste et un nouvel essai termine
      // le travail. Les conflits sont montrés avant le clic, jamais découverts une fois les séances retirées.
      if (!(await changerRythme(contrat.id, plan.rythme, periodicite))) return;
      if (plan.aRetirer.length > 0 && !(await retirerPlanifiees(plan.aRetirer.map(s => s.id)))) return;
      if (aPlacer.length > 0) await creerSeances(versSeancesAgenda(aPlacer, contrat, participant), { ignorerChevauchements: true });
      toast.success('Jours du contrat modifiés');
      onClose();
    } catch (err) {
      // bulkCreerSeances a déjà affiché l'erreur ; la fenêtre reste ouverte pour réessayer.
      console.error('[ModalChangerRythme]', err);
    } finally {
      setEnCours(false);
    }
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4" style={{ zIndex: 1010 }}>
      <div role="dialog" aria-modal="true" aria-labelledby="titre-rythme" className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 space-y-5 max-h-[90vh] overflow-y-auto overscroll-contain">
        <h3 id="titre-rythme" className="font-semibold text-dark">Changer les jours</h3>
        {!variables.actif && <div>
          <label htmlFor="rythme-debut" className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">À partir du *</label>
          <input id="rythme-debut" type="date" value={debut} min={debutMin} max={contrat.dateFin} onChange={e => setDebut(e.target.value)}
            className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-primary" />
          {!dateValide && <p className="text-xs text-red mt-1">Choisissez une date entre le {formatDate(debutMin)} et la fin du contrat, le {formatDate(contrat.dateFin)}.</p>}
        </div>}
        <ChoixRythme periodicite={periodicite} jours={jours} horaireDe={horaireDe} variables={variables} onVariables={setVariables} onPeriodicite={setPeriodicite} onJours={setJours}
          onHoraire={(jour, h) => setHoraires(prev => ({ ...prev, [jour]: { ...horaireDe(jour), ...h } }))} />
        {variables.actif && <p className="bg-gray-50 border border-gray-100 rounded-xl px-4 py-3 text-sm text-dark">Le contrat ne garde que la fréquence. Les séances déjà dans l’agenda ne bougent pas ; les suivantes, vous les placez vous-même.</p>}
        {plan && !rienAChanger && (
          <div className="bg-gray-50 border border-gray-100 rounded-xl px-4 py-3 space-y-1.5 text-sm text-dark">
            {plan.aRetirer.length > 0 && <p>{seances(plan.aRetirer.length, 'retirée')} de l’agenda.</p>}
            {plan.deplacees.length > 0 && (
              <p className="text-xs text-gray-600">
                Y compris {plan.deplacees.length > 1 ? 'celles que vous aviez déplacées' : 'celle que vous aviez déplacée'} à la main : {dates(plan.deplacees)}.
              </p>
            )}
            <p>{seances(aPlacer.length, 'créée')} jusqu’au {formatDate(contrat.dateFin)}.</p>
            {plan.gardees.length > 0 && (
              <p className="text-xs text-gray-600">
                {plan.gardees.length > 1 ? `${plan.gardees.length} séances portant` : '1 séance portant'} une note, un objectif, une catégorie, un bilan ou une absence signalée {plan.gardees.length > 1 ? 'restent' : 'reste'} à {plan.gardees.length > 1 ? 'leur' : 'sa'} place : {dates(plan.gardees)}.
              </p>
            )}
            <p className="text-xs text-gray-600">Les séances passées et le tarif ne changent pas.</p>
          </div>
        )}
        {plan && <AvertissementJours dates={plan.aCreer.map(s => s.date)} jours={joursParticuliers} />}
        {plan && <AvertissementConflits conflits={conflits} placer={placerConflits} onPlacer={setPlacerConflits} />}
        <div className="flex gap-3">
          <button onClick={onClose} disabled={enCours} className="flex-1 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-600 hover:bg-gray-50 disabled:opacity-50">Annuler</button>
          <button onClick={() => void enregistrer()} disabled={enCours || (!variables.actif && (!plan || rienAChanger))}
            className="flex-1 py-2.5 rounded-xl text-sm font-semibold bg-primary text-white hover:bg-dark disabled:opacity-50">
            {enCours ? 'Enregistrement…' : 'Enregistrer'}
          </button>
        </div>
      </div>
    </div>
  );
}
