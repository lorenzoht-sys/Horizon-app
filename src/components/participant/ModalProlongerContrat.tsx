// « Prolonger » remplace « Renouveler » (21/12/2026, retour de Pierre du 20/12) : même contrat,
// nouvelle date de fin, séances créées au rythme réel de l'agenda, tarif éventuellement changé à
// partir du premier jour de la prolongation. Un seul contrat, donc une seule facture par mois.
// Rien n'est écrit avant le clic sur « Prolonger » ; le récapitulatif dit exactement ce qui sera créé.
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import type { Contrat, Seance, Participant } from '../../types';
import { useTarifsContrat } from '../../hooks/useTarifsContrat';
import { ChevauchementError } from '../../utils/horaires';
import { aujourdhui } from '../../lib/dates';
import { choixDeProlongation, planProlongation } from '../../lib/prolongationContrat';
import { decrireRythme, type Rythme } from '../../lib/rythmeContrat';

function formatDateCourt(date: string): string {
  return new Date(date + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function ModalProlongerContrat({ contrat, participant, seancesDuContrat, creerSeances, prolonger, onClose }: {
  contrat: Contrat;
  participant: Participant | undefined;
  seancesDuContrat: Seance[];
  creerSeances: (data: Omit<Seance, 'id'>[], options?: { ignorerChevauchements?: boolean }) => Promise<Seance[]>;
  prolonger: (id: string, dateFin: string, rythme?: Rythme) => Promise<boolean>;
  onClose: () => void;
}) {
  const today = aujourdhui();
  const choix = useMemo(() => choixDeProlongation(contrat, today), [contrat, today]);
  const [dateFin, setDateFin] = useState(choix[2].dateFin);
  const [changerTarif, setChangerTarif] = useState(false);
  const [tarif, setTarif] = useState('');
  const [frais, setFrais] = useState('');
  const [conflits, setConflits] = useState<number | null>(null);
  const [enCours, setEnCours] = useState(false);
  const { versionActuelle, modifierTarif } = useTarifsContrat(contrat.id);

  const plan = useMemo(
    () => planProlongation({ contrat, seancesDuContrat, nouvelleFin: dateFin, aujourdhuiStr: today }),
    [contrat, seancesDuContrat, dateFin, today],
  );

  const adresse = participant
    ? [participant.adresseRue, participant.adresseCodePostal, participant.adresseVille].filter(Boolean).join(', ')
    : '';
  const coordonnees = participant?.coordonnees ? { lat: participant.coordonnees.lat, lng: participant.coordonnees.lng } : undefined;

  async function prolongerMaintenant(mode: 'normal' | 'ignorer' | 'sans_conflits') {
    if ('erreur' in plan) return;
    let t = NaN, f = 0;
    if (changerTarif) {
      t = parseFloat(tarif.replace(',', '.'));
      f = frais.trim() === '' ? 0 : parseFloat(frais.replace(',', '.'));
      if (!Number.isFinite(t) || t < 0 || !Number.isFinite(f) || f < 0) { toast.error('Tarif invalide'); return; }
    }
    setEnCours(true);
    try {
      // Ordre volontaire, comme la reprise : séances d'abord, date de fin ensuite. Si la création
      // échoue, le contrat n'est pas prolongé et un nouvel essai repart proprement.
      let aCreer: Omit<Seance, 'id'>[] = plan.seances.map(s => ({
        participantId: contrat.participantId, contratId: contrat.id, date: s.date,
        heureDebut: s.heureDebut, heureFin: s.heureFin, dureeMinutes: s.dureeMinutes,
        type: 'seance' as const, statut: 'planifiee' as const, adresse, coordonnees,
      }));
      let creees = 0;
      if (aCreer.length > 0) {
        try {
          creees = (await creerSeances(aCreer, { ignorerChevauchements: mode === 'ignorer' })).length;
        } catch (err) {
          if (!(err instanceof ChevauchementError)) throw err;
          if (mode === 'sans_conflits') {
            const enConflit = new Set(err.conflits.map(c => c.creneau.date));
            aCreer = aCreer.filter(s => !enConflit.has(s.date));
            creees = aCreer.length > 0 ? (await creerSeances(aCreer)).length : 0;
          } else {
            setConflits(err.conflits.length);
            return;
          }
        }
      }
      const ok = await prolonger(contrat.id, plan.fin, plan.rythme);
      if (!ok) return;
      if (changerTarif) {
        const okTarif = await modifierTarif(t, f, plan.debut);
        if (!okTarif) toast.error('Contrat prolongé, mais le tarif n\'a pas été changé : corrigez-le dans la section Tarif.');
      }
      toast.success(`Contrat prolongé jusqu'au ${formatDateCourt(plan.fin)} — ${creees} séance${creees > 1 ? 's' : ''} ajoutée${creees > 1 ? 's' : ''}`);
      onClose();
    } catch (err) {
      console.error('[ModalProlongerContrat]', err);
      toast.error(err instanceof Error ? err.message : 'Erreur lors de la prolongation');
    } finally {
      setEnCours(false);
    }
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4" style={{ zIndex: 1010 }}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 space-y-4 max-h-[90vh] overflow-y-auto">
        <div>
          <h3 className="font-semibold text-dark">Prolonger le contrat</h3>
          <p className="text-xs text-gray-500 mt-1">
            Même contrat, même facture mensuelle. Fin actuelle : {formatDateCourt(contrat.dateFin)}.
          </p>
        </div>

        <div>
          <label className="block text-xs text-gray-500 mb-1">Nouvelle date de fin</label>
          <div className="flex gap-2 mb-2">
            {choix.map(c => (
              <button key={c.libelle} type="button" onClick={() => setDateFin(c.dateFin)}
                className={`flex-1 py-1.5 rounded-lg text-xs border transition-colors ${dateFin === c.dateFin ? 'border-primary bg-primary/10 text-primary font-semibold' : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`}>
                {c.libelle}
              </button>
            ))}
          </div>
          <input type="date" value={dateFin} min={contrat.dateFin} onChange={e => { setDateFin(e.target.value); setConflits(null); }}
            className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-primary" />
        </div>

        {'erreur' in plan ? (
          <p className="text-xs text-red">{plan.erreur}</p>
        ) : (
          <div className="bg-gray-50 border border-gray-100 rounded-xl px-4 py-3 space-y-1.5">
            <p className="text-sm text-dark">
              <span className="font-semibold">{plan.seances.length} séance{plan.seances.length > 1 ? 's' : ''}</span> à créer
              du {formatDateCourt(plan.debut)} au {formatDateCourt(plan.fin)}.
            </p>
            {plan.rythme.creneaux.length > 0 ? (
              <p className="text-xs text-gray-600">
                Rythme {plan.rythme.source === 'agenda' ? 'de votre agenda' : 'du contrat'} : {decrireRythme(plan.rythme)}
                {contrat.periodicite === 'deux_semaines' ? ', une semaine sur deux' : contrat.periodicite === 'trois_semaines' ? ', une semaine sur trois' : ''}.
              </p>
            ) : (
              <p className="text-xs text-orange-600">Aucun rythme connu (ni dans l'agenda, ni sur le contrat) : la date de fin sera prolongée sans créer de séance.</p>
            )}
          </div>
        )}

        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm text-dark">
            <input type="checkbox" checked={changerTarif} onChange={e => {
              setChangerTarif(e.target.checked);
              if (e.target.checked && tarif === '') {
                setTarif(versionActuelle ? String(versionActuelle.tarifSeance) : '');
                setFrais(versionActuelle ? String(versionActuelle.fraisDeplacement) : '0');
              }
            }} />
            Nouveau tarif pour la prolongation
          </label>
          {changerTarif && !('erreur' in plan) && (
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
              <p className="col-span-2 text-xs text-gray-500">Appliqué à partir du {formatDateCourt(plan.debut)} ; les séances d'avant gardent l'ancien tarif.</p>
            </div>
          )}
        </div>

        {conflits !== null && (
          <div className="bg-orange-50 border border-orange-200 rounded-xl px-4 py-3 space-y-2">
            <p className="text-sm text-dark">
              {conflits} séance{conflits > 1 ? 's tombent' : ' tombe'} sur un créneau déjà occupé dans votre agenda.
            </p>
            <div className="flex gap-2">
              <button onClick={() => prolongerMaintenant('sans_conflits')} disabled={enCours}
                className="flex-1 py-2 rounded-xl text-xs font-semibold bg-primary text-white hover:bg-dark disabled:opacity-50">
                Sans les dates en conflit
              </button>
              <button onClick={() => prolongerMaintenant('ignorer')} disabled={enCours}
                className="flex-1 py-2 rounded-xl text-xs border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-50">
                Créer quand même
              </button>
            </div>
          </div>
        )}

        <div className="flex gap-3">
          <button onClick={onClose} disabled={enCours} className="flex-1 py-2 border border-gray-200 rounded-xl text-sm text-gray-600 hover:bg-gray-50 transition-colors disabled:opacity-50">
            Annuler
          </button>
          {conflits === null && (
            <button onClick={() => prolongerMaintenant('normal')} disabled={enCours || 'erreur' in plan}
              className="flex-1 py-2 rounded-xl text-sm font-semibold bg-primary text-white hover:bg-dark transition-colors disabled:opacity-50">
              {enCours ? 'Prolongation…' : 'Prolonger'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
