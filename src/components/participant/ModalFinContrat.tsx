// Fin d'un contrat : la seule fenêtre pour la repousser, l'avancer ou la supprimer (23/12/2026). Il y en avait deux, le
// crayon et « Prolonger » : repousser la date par le crayon ne plaçait aucune séance, et un contrat sans date de fin
// raccourci par le crayon était prolongé d'un an par la tâche de nuit suivante.
// Prolonger garde le même contrat, donc une seule facture par mois (retour de Pierre du 20/12/2026).
// Rien n'est écrit avant le clic ; le récapitulatif dit ce qui sera créé ou retiré.
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import type { Contrat, Seance, Participant } from '../../types';
import { useTarifsContrat } from '../../hooks/useTarifsContrat';
import { usePlacement } from '../../hooks/usePlacement';
import AvertissementsPlacement from '../contrat/AvertissementsPlacement';
import { aujourdhui, ajouterAns } from '../../lib/dates';
import { choixDeProlongation, planProlongation } from '../../lib/prolongationContrat';
import { decrireRythme, type Rythme } from '../../lib/rythmeContrat';
import { versSeancesAgenda } from '../../lib/seancesNouveauContrat';
import { ajouterJoursCalendaires } from '../../utils/horaires';

function formatDateCourt(date: string): string {
  return new Date(date + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
}
const seancesTxt = (n: number) => `${n} séance${n > 1 ? 's' : ''}`;

export default function ModalFinContrat({ contrat, participant, agenda, creerSeances, retirerAPartirDe, changerFin, onClose }: {
  contrat: Contrat;
  participant: Participant;
  agenda: Seance[];
  creerSeances: (data: Omit<Seance, 'id'>[], options?: { ignorerChevauchements?: boolean }) => Promise<Seance[]>;
  /** Retire les séances planifiées du contrat à partir de cette date ; lève une erreur en cas d'échec. */
  retirerAPartirDe: (dateMin: string) => Promise<number>;
  changerFin: (id: string, dateFin: string, dureeIndeterminee: boolean, rythme?: Rythme) => Promise<boolean>;
  onClose: () => void;
}) {
  const today = aujourdhui();
  const choix = useMemo(() => choixDeProlongation(contrat, today), [contrat, today]);
  const [sansFin, setSansFin] = useState(contrat.dureeIndeterminee ?? false);
  const [date, setDate] = useState(contrat.dateFin);
  const [changerTarif, setChangerTarif] = useState(false);
  const [tarif, setTarif] = useState('');
  const [frais, setFrais] = useState('');
  const [enCours, setEnCours] = useState(false);
  const { versionActuelle, modifierTarif } = useTarifsContrat(contrat.id);

  // Sans date de fin : un an d'avance dans l'agenda, prolongé ensuite chaque nuit (renouvellementContrats.ts).
  const unAn = ajouterAns(today, 1);
  const fin = sansFin ? (contrat.dateFin > unAn ? contrat.dateFin : unAn) : date;
  const dateInvalide = !fin || fin < contrat.dateDebut;
  const inchange = fin === contrat.dateFin && sansFin === (contrat.dureeIndeterminee ?? false);
  const plan = useMemo(
    () => fin > contrat.dateFin ? planProlongation({ contrat, seancesDuContrat: agenda, nouvelleFin: fin, aujourdhuiStr: today }) : null,
    [contrat, agenda, fin, today],
  );
  const erreur = dateInvalide ? `La fin doit être après le début du contrat (${formatDateCourt(contrat.dateDebut)}).` : plan && 'erreur' in plan ? plan.erreur : null;
  const prolongation = plan && !('erreur' in plan) ? plan : null;
  const aRetirer = dateInvalide || inchange ? [] : agenda.filter(s => s.contratId === contrat.id && s.statut === 'planifiee' && s.date > fin);
  // Un contrat en pause n'a pas de séance : elles reviennent avec « Reprendre ».
  const placement = usePlacement(contrat.statut === 'suspendu' ? [] : prolongation?.seances ?? [], agenda);

  async function enregistrer() {
    let t = NaN, f = 0;
    if (changerTarif && prolongation) {
      t = parseFloat(tarif.replace(',', '.'));
      f = frais.trim() === '' ? 0 : parseFloat(frais.replace(',', '.'));
      if (!Number.isFinite(t) || t < 0 || !Number.isFinite(f) || f < 0) { toast.error('Tarif invalide'); return; }
    }
    setEnCours(true);
    try {
      // Les séances d'abord, la date ensuite : après un échec, la date n'a pas bougé et un nouvel essai repart proprement.
      if (aRetirer.length > 0) await retirerAPartirDe(ajouterJoursCalendaires(fin, 1));
      if (placement.retenues.length > 0) await creerSeances(versSeancesAgenda(placement.retenues, contrat, participant), { ignorerChevauchements: true });
      if (!(await changerFin(contrat.id, fin, sansFin, prolongation?.rythme))) return;
      if (changerTarif && prolongation && !(await modifierTarif(t, f, prolongation.debut))) {
        toast.error('Fin du contrat changée, mais pas le tarif : corrigez-le dans la section Tarif.');
      }
      const detail = placement.retenues.length > 0 ? `, ${seancesTxt(placement.retenues.length)} dans l’agenda` : aRetirer.length > 0 ? `, ${seancesTxt(aRetirer.length)} retirée${aRetirer.length > 1 ? 's' : ''}` : '';
      toast.success(`${sansFin ? 'Contrat sans date de fin' : `Le contrat finit le ${formatDateCourt(fin)}`}${detail}`);
      onClose();
    } catch (err) {
      console.error('[ModalFinContrat]', err);
      toast.error(err instanceof Error ? err.message : 'La fin du contrat n’a pas été changée. Réessayez.');
    } finally {
      setEnCours(false);
    }
  }

  const puce = (actif: boolean) => `py-1.5 rounded-lg text-xs border transition-colors ${actif ? 'border-primary bg-primary/10 text-primary font-semibold' : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`;

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4" style={{ zIndex: 1010 }}>
      <div role="dialog" aria-modal="true" aria-labelledby="titre-fin" className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 space-y-4 max-h-[90vh] overflow-y-auto overscroll-contain">
        <div>
          <h3 id="titre-fin" className="font-semibold text-dark">Fin du contrat</h3>
          <p className="text-xs text-gray-500 mt-1">
            {contrat.dureeIndeterminee ? 'Aujourd’hui sans date de fin.' : `Fin actuelle : ${formatDateCourt(contrat.dateFin)}.`} Le contrat reste le même, avec une seule facture par mois.
          </p>
        </div>

        <div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-2">
            {choix.map(c => (
              <button key={c.libelle} type="button" aria-pressed={!sansFin && date === c.dateFin} onClick={() => { setSansFin(false); setDate(c.dateFin); }}
                className={puce(!sansFin && date === c.dateFin)}>
                + {c.libelle}
              </button>
            ))}
            <button type="button" aria-pressed={sansFin} onClick={() => setSansFin(true)} className={puce(sansFin)}>Sans fin</button>
          </div>
          <input type="date" aria-label="Date de fin du contrat" value={sansFin ? '' : date} min={contrat.dateDebut} onChange={e => { setSansFin(false); setDate(e.target.value); }}
            className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-primary" />
        </div>

        {erreur && <p className="text-xs text-red">{erreur}</p>}
        {!erreur && aRetirer.length > 0 && (
          <p className="bg-orange-50 border border-orange-200 rounded-xl px-4 py-3 text-sm text-dark">
            <strong>{seancesTxt(aRetirer.length)}</strong> après cette date {aRetirer.length > 1 ? 'seront retirées' : 'sera retirée'} de l’agenda, définitivement.
          </p>
        )}
        {!erreur && prolongation && contrat.statut !== 'suspendu' && (
          <div className="bg-gray-50 border border-gray-100 rounded-xl px-4 py-3 space-y-1.5">
            {prolongation.rythme.creneaux.length > 0 ? (
              <>
                <p className="text-sm text-dark"><span className="font-semibold">{seancesTxt(placement.retenues.length)}</span> à créer jusqu’au {formatDateCourt(fin)}.</p>
                <p className="text-xs text-gray-600">Rythme {prolongation.rythme.source === 'agenda' ? 'de votre agenda' : 'du contrat'} : {decrireRythme(prolongation.rythme)}{contrat.periodicite === 'deux_semaines' ? ', une semaine sur deux' : contrat.periodicite === 'trois_semaines' ? ', une semaine sur trois' : ''}.</p>
              </>
            ) : <p className="text-sm text-dark">Jours variables : aucune séance placée, vous les ajoutez dans l’agenda.</p>}
          </div>
        )}
        <AvertissementsPlacement placement={placement} />

        {prolongation && <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm text-dark">
            <input type="checkbox" checked={changerTarif} onChange={e => {
              setChangerTarif(e.target.checked);
              if (e.target.checked && tarif === '') {
                setTarif(versionActuelle ? String(versionActuelle.tarifSeance) : '');
                setFrais(versionActuelle ? String(versionActuelle.fraisDeplacement) : '0');
              }
            }} />
            Nouveau tarif à partir de la prolongation
          </label>
          {changerTarif && (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs text-gray-500 mb-1">Tarif par séance (€)</label>
                <input inputMode="decimal" value={tarif} onChange={e => setTarif(e.target.value)}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-primary" />
              </div>
              <div>
                <label className="block text-xs text-gray-500 mb-1">Frais de déplacement (€)</label>
                <input inputMode="decimal" value={frais} onChange={e => setFrais(e.target.value)}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-primary" />
              </div>
              <p className="col-span-2 text-xs text-gray-500">Appliqué à partir du {formatDateCourt(prolongation.debut)} ; les séances d'avant gardent l'ancien tarif.</p>
            </div>
          )}
        </div>}

        <div className="flex gap-3">
          <button onClick={onClose} disabled={enCours} className="flex-1 py-2 border border-gray-200 rounded-xl text-sm text-gray-600 hover:bg-gray-50 transition-colors disabled:opacity-50">
            Annuler
          </button>
          <button onClick={() => void enregistrer()} disabled={enCours || erreur !== null || inchange}
            className="flex-1 py-2 rounded-xl text-sm font-semibold bg-primary text-white hover:bg-dark transition-colors disabled:opacity-50">
            {enCours ? 'Enregistrement…' : aRetirer.length > 0 ? `Enregistrer et retirer ${seancesTxt(aRetirer.length)}` : 'Enregistrer'}
          </button>
        </div>
      </div>
    </div>
  );
}
