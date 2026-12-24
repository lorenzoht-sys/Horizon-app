import { useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { toast } from 'sonner';
import type { Bilan, Participant, VisibiliteBeneficiaire } from '../../types';
import { getTestsAutonomie } from '../../lib/anamnese';
import { useEcritureSuivie } from '../../hooks/useEcritureSuivie';
import { dePrenom } from '../../lib/elision';
import { libelleBilan } from '../../lib/libelleBilan';
import { ficheBilanPartagee, rapportPossible, resumePartageBilan, testsRealises, vueBeneficiaire } from '../../lib/partageBeneficiaire';
import { etatFatigue, etatSedentarite } from '../../lib/scoresAutonomie';
import PartageParTest from '../bilan/PartageParTest';

// Tout ce que le bénéficiaire voit, au même endroit (24/12/2026, retour de Pierre). « Résultats des bilans » était
// coché alors qu'aucun test ne l'était : il fallait ouvrir chaque bilan pour comprendre pourquoi « Progrès » restait vide.

const VISIBILITE_DEFAUT: VisibiliteBeneficiaire = {
  bilans: true, rdv: true, programme: true, messagePraticien: true, messagePierre: true, carteSante: true,
};

interface Props {
  participant: Participant;
  onUpdate: (data: Partial<Participant>) => Promise<void>;
  onUpdateBilan: (bilanId: string, data: Partial<Bilan>) => Promise<void>;
}

const signalerEchec = () => toast.error('Le partage n’a pas pu être enregistré. Réessayez.');
const jour = (iso: string) => new Date(`${iso}T12:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });

function Case({ libelle, detail, coche, desactive, onChange }: {
  libelle: string; detail?: ReactNode; coche: boolean; desactive?: boolean; onChange: (v: boolean) => void;
}) {
  return (
    <label className={`flex items-center justify-between gap-3 min-h-[44px] py-1.5 ${desactive ? 'opacity-60' : 'cursor-pointer'}`}>
      <span className="text-sm text-dark">
        {libelle}
        {detail && <span className="block text-xs text-gray-500">{detail}</span>}
      </span>
      <input type="checkbox" checked={coche} disabled={desactive} onChange={e => onChange(e.target.checked)} className="w-5 h-5 flex-shrink-0 accent-secondary" />
    </label>
  );
}

function LigneBilan({ bilan: enregistre, onUpdate }: { bilan: Bilan; onUpdate: (data: Partial<Bilan>) => Promise<void> }) {
  const [ouvert, setOuvert] = useState(false);
  const [visible, partager] = useEcritureSuivie(enregistre.visibleBeneficiaire ?? {}, v => onUpdate({ visibleBeneficiaire: v }), signalerEchec);
  const bilan = { ...enregistre, visibleBeneficiaire: visible };
  const { partages, masques } = resumePartageBilan(bilan);
  const total = partages + masques;
  return (
    <li className="border border-gray-200 rounded-xl">
      <button type="button" onClick={() => setOuvert(o => !o)} aria-expanded={ouvert} disabled={total === 0}
        className="w-full min-h-[48px] flex items-center justify-between gap-2 px-3 py-2 text-left">
        <span className="text-sm text-dark">
          <strong className="font-semibold">{libelleBilan(bilan)}</strong>, {jour(bilan.date)}
          <span className={`block text-xs ${partages === 0 && total > 0 ? 'text-amber-800 font-semibold' : 'text-gray-500'}`}>
            {total === 0 ? 'Aucun test rempli'
              : partages === 0 ? `Rien de partagé (${total} résultat${total > 1 ? 's' : ''})`
              : `${partages} résultat${partages > 1 ? 's' : ''} sur ${total}${ficheBilanPartagee(bilan) ? ', fiche PDF' : ''}`}
          </span>
        </span>
        {total > 0 && <ChevronDown size={18} aria-hidden="true" className={`flex-shrink-0 text-gray-500 ${ouvert ? 'rotate-180' : ''}`} />}
      </button>
      {ouvert && <div className="px-3 pb-3"><PartageParTest bilan={bilan} onChange={partager} /></div>}
    </li>
  );
}

export default function PartageBeneficiaire({ participant, onUpdate, onUpdateBilan }: Props) {
  const [visibilite, ecrireVisibilite] = useEcritureSuivie(
    participant.visibiliteBeneficiaire ?? VISIBILITE_DEFAUT, v => onUpdate({ visibiliteBeneficiaire: v }), signalerEchec);
  const [questionnaires, ecrireQuestionnaires] = useEcritureSuivie(
    { sedentariteVisibleBeneficiaire: participant.anamnese?.sedentariteVisibleBeneficiaire === true, fatigueVisibleBeneficiaire: participant.anamnese?.fatigueVisibleBeneficiaire === true },
    v => onUpdate({ anamnese: { ...participant.anamnese, ...v } }), signalerEchec);
  const [message, setMessage] = useState(participant.messageBeneficiaire ?? '');
  const bilans = [...participant.bilans].sort((a, b) => b.date.localeCompare(a.date));
  const { resultats } = vueBeneficiaire({ ...participant, visibiliteBeneficiaire: visibilite });
  const { sedentarite, fatigue } = getTestsAutonomie(participant, bilans.find(b => b.type === 'initial') ?? null);
  const regler = (change: Partial<VisibiliteBeneficiaire>) => ecrireVisibilite({ ...visibilite, ...change });

  function enregistrerMessage() {
    if (message === (participant.messageBeneficiaire ?? '')) return;
    onUpdate({ messageBeneficiaire: message }).then(() => toast.success('Message enregistré'), signalerEchec);
  }

  return (
    <div data-testid="partage-beneficiaire">
      <p className="text-xs text-gray-500 mb-2">Chaque changement est enregistré et visible tout de suite dans l’espace {dePrenom(participant.prenom)}.</p>

      <Case libelle="Résultats des bilans" coche={visibilite.bilans} onChange={v => regler({ bilans: v })}
        detail={!visibilite.bilans ? 'Aucun bilan visible'
          : resultats.total === 0 ? 'Aucun bilan pour l’instant'
          : resultats.partages === 0 ? <span className="text-amber-800 font-semibold">Aucun résultat visible : choisissez-les ci-dessous</span>
          : `${resultats.partages} résultat${resultats.partages > 1 ? 's' : ''} visible${resultats.partages > 1 ? 's' : ''} sur ${resultats.total}`} />
      {visibilite.bilans && bilans.length > 0 && (
        <>
          <ul className="space-y-2 mb-2">
            {bilans.map(b => (
              <LigneBilan key={b.id} bilan={b} onUpdate={data => onUpdateBilan(b.id, data)} />
            ))}
          </ul>
          {bilans.filter(b => testsRealises(b).length > 0).length >= 2 && (
            <Case libelle="Rapport d’évolution (PDF)" coche={visibilite.rapportEvolution === true && rapportPossible(bilans)} desactive={!rapportPossible(bilans)}
              detail={rapportPossible(bilans) ? 'Dans ses documents, avec les résultats cochés' : 'Partagez des résultats sur au moins deux bilans'}
              onChange={rapportEvolution => regler({ rapportEvolution })} />
          )}
        </>
      )}
      <div className="border-t border-gray-100 mt-1 pt-1">
        {etatSedentarite(sedentarite.reponses).etat !== 'vide' && (
          <Case libelle="Niveau d’activité (questionnaire)" coche={questionnaires.sedentariteVisibleBeneficiaire}
            onChange={v => ecrireQuestionnaires({ ...questionnaires, sedentariteVisibleBeneficiaire: v })} />
        )}
        {etatFatigue(fatigue.reponses).etat !== 'vide' && (
          <Case libelle="Fatigue (questionnaire)" coche={questionnaires.fatigueVisibleBeneficiaire}
            onChange={v => ecrireQuestionnaires({ ...questionnaires, fatigueVisibleBeneficiaire: v })} />
        )}
        <Case libelle="Programme d’exercices" coche={visibilite.programme} onChange={programme => regler({ programme })} />
        <Case libelle="Prochains rendez-vous" coche={visibilite.rdv} onChange={rdv => regler({ rdv })} />
        <Case libelle="Carte de santé (PDF)" coche={visibilite.carteSante} onChange={carteSante => regler({ carteSante })} />
        {/* Les deux clés restent synchronisées tant que la phase 2 n'a pas supprimé l'ancienne : une ligne enregistrée
            sans `messagePierre` serait lue « visible » par tout code encore déployé. */}
        <Case libelle="Message d’accueil" coche={visibilite.messagePraticien} onChange={v => regler({ messagePraticien: v, messagePierre: v })} />
      </div>
      {visibilite.messagePraticien && (
        <textarea
          value={message}
          onChange={e => setMessage(e.target.value)}
          onBlur={enregistrerMessage}
          aria-label={`Message pour ${participant.prenom}`}
          placeholder={`Bravo ${participant.prenom}, continuez comme ça !`}
          rows={3}
          className="w-full px-3 py-2.5 border border-gray-300 rounded-xl text-sm text-dark leading-relaxed"
        />
      )}
    </div>
  );
}
