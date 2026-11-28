import { useState } from 'react';
import { format } from 'date-fns';
import { toast } from 'sonner';
import type { Participant } from '../../types';
import { useAgenda } from '../../hooks/useAgenda';
import { useBilansAuto } from '../../hooks/useBilansAuto';
import { useCategoriesSeance } from '../../hooks/useCategoriesSeance';
import type { Seance } from '../../types';
import {
  FREQUENCES_BILAN_MOIS, referenceBilan, datesBilansAPrevoir, bilansAutoARetirer,
  estSeanceDeBilan, estSeanceTransformeeEnBilan, choisirSeancesATransformer, seancesHabituellesCandidates,
  majTransformerEnBilan, majRemettreEnSeance,
} from '../../lib/bilansAuto';
import { formatDate } from '../../lib/agendaCommun';

// « Bilans automatiques » sur la fiche du bénéficiaire (chantier 15) : ON/OFF et fréquence. Optionnel,
// désactivé par défaut. Activé, Horizon prévoit un bilan tous les N mois (12 mois à venir).
//
// Depuis le retour de Pierre (28/11/2026), le bilan ne crée plus de rendez-vous : il transforme la
// séance habituelle de la semaine visée (catégorie « Bilan », violet), sans changer sa date, son
// horaire ni sa facturation. Sans séance habituelle cette semaine-là, rien n'est créé : le praticien
// est prévenu et choisit une date. Une séance transformée se remet en séance, ou le bilan passe sur
// une autre séance ; elle n'est jamais supprimée. Les rendez-vous de bilan créés à part avant ce
// changement restent modifiables et supprimables comme avant.

const JOURS_COURTS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
function libelleSeance(s: Seance): string {
  return `${JOURS_COURTS[new Date(`${s.date}T12:00:00Z`).getUTCDay()]} ${formatDate(s.date)} à ${s.heureDebut.slice(0, 5)}`;
}

export default function SectionBilansAuto({ participant }: { participant: Participant }) {
  const { seances, seancesChargees, supprimerSeance, supprimerBilanAuto, modifierSeance } = useAgenda();
  const { reglage, charge, enregistrer } = useBilansAuto(participant.id);
  const { categories, categorieBilan } = useCategoriesSeance();
  const [enCours, setEnCours] = useState(false);

  const actif = reglage?.actif ?? false;
  const frequence = reglage?.frequenceMois ?? 3;
  const aujourdhui = format(new Date(), 'yyyy-MM-dd');

  const categorieBilanId = categories.find(c => c.estBilan)?.id;
  const bilansPrevus = seances
    .filter(s => s.participantId === participant.id && estSeanceDeBilan(s, categorieBilanId) && s.statut === 'planifiee' && s.date >= aujourdhui)
    .sort((a, b) => a.date.localeCompare(b.date) || a.heureDebut.localeCompare(b.heureDebut));

  // Retire si besoin les bilans auto à venir (par identifiant explicite), puis, si `actif`, pose ceux qui manquent.
  async function appliquer(actifVoulu: boolean, frequenceVoulue: number) {
    setEnCours(true);
    try {
      if (!(await enregistrer(actifVoulu, frequenceVoulue))) return;

      // On ne retire les bilans automatiques à venir que s'il y a une raison : désactivation, ou
      // fréquence changée (les dates ne seraient plus les bonnes). « Mettre à jour le planning » à
      // fréquence inchangée ne fait qu'AJOUTER ce qui manque — sinon l'agenda serait vide le temps de
      // tout recréer, et un échec de la recréation ferait perdre les bilans.
      const frequenceChangee = reglage?.actif === true && reglage.frequenceMois !== frequenceVoulue;
      const aRetirer = !actifVoulu || frequenceChangee ? bilansAutoARetirer(seances, participant.id, aujourdhui) : [];
      // Séance habituelle transformée : remise en séance, jamais supprimée. Rendez-vous de bilan créé
      // à part (avant le 28/11/2026) : retiré seulement s'il est encore automatique EN BASE (voir
      // supprimerBilanAuto) : un bilan déplacé à la main à l'instant reste.
      const retires = new Set<string>();
      const remises = new Map<string, Seance>();
      for (const s of aRetirer) {
        if (estSeanceTransformeeEnBilan(s, categorieBilanId)) {
          const maj = majRemettreEnSeance(s, seances, categorieBilanId);
          if (await modifierSeance(s.id, maj)) remises.set(s.id, { ...s, ...maj });
        } else if (await supprimerBilanAuto(s.id)) retires.add(s.id);
      }

      const nbRetires = retires.size + remises.size;
      if (!actifVoulu) {
        if (nbRetires > 0) toast.success(`${nbRetires} bilan${nbRetires > 1 ? 's' : ''} prévu${nbRetires > 1 ? 's' : ''} retiré${nbRetires > 1 ? 's' : ''} de l’agenda`);
        return;
      }
      const catId = (await categorieBilan())?.id;
      if (!catId) { toast.error('Catégorie « Bilan » introuvable : réessayez.'); return; }

      const restantes = seances.filter(s => !retires.has(s.id)).map(s => remises.get(s.id) ?? s);
      const ref = referenceBilan(restantes, participant.id, participant.bilans.map(b => b.date), catId);
      if (!ref) {
        toast.info('Option activée. Planifiez un premier bilan dans l’agenda : les suivants se placeront automatiquement.');
        return;
      }
      const dates = datesBilansAPrevoir({
        reference: ref.date,
        frequenceMois: frequenceVoulue,
        aujourdhui,
        datesExistantes: restantes
          .filter(s => s.participantId === participant.id && estSeanceDeBilan(s, catId) && s.statut !== 'annulee')
          .map(s => s.date),
      });
      const { aTransformer, sansSeance } = choisirSeancesATransformer({ dates, seances: restantes, participantId: participant.id, aujourdhui, categorieBilanId: catId });
      let nbTransformees = 0;
      for (const { seance } of aTransformer) {
        if (await modifierSeance(seance.id, majTransformerEnBilan(catId))) nbTransformees++;
      }
      if (nbTransformees > 0) {
        toast.success(`${nbTransformees} séance${nbTransformees > 1 ? 's' : ''} habituelle${nbTransformees > 1 ? 's' : ''} transformée${nbTransformees > 1 ? 's' : ''} en bilan`);
      } else if (sansSeance.length === 0) {
        toast.info('Les prochains bilans sont déjà prévus.');
      }
      if (sansSeance.length > 0) {
        toast.warning(`Aucune séance habituelle la semaine du ${sansSeance.map(formatDate).join(', ')} : aucun rendez-vous n’a été créé. Choisissez une date dans l’agenda.`, { duration: 10_000 });
      }
    } catch (e) {
      console.error('Bilans automatiques:', e);
    } finally {
      setEnCours(false);
    }
  }

  if (!charge) return null;

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-4 shadow-sm" data-testid="section-bilans-auto">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-400">Bilans automatiques</p>
          <p className="text-xs text-gray-500 mt-0.5">Le bilan prend la place de la séance habituelle de la semaine prévue.</p>
        </div>
        <button
          role="switch" aria-checked={actif} aria-label="Bilans automatiques" disabled={enCours || !seancesChargees}
          onClick={() => void appliquer(!actif, frequence)}
          className={`relative w-11 h-6 rounded-full transition-colors flex-shrink-0 disabled:opacity-50 ${actif ? 'bg-primary' : 'bg-gray-300'}`}
        >
          <span className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-all ${actif ? 'left-[22px]' : 'left-0.5'}`} />
        </button>
      </div>

      {actif && (
        <div className="mt-3 space-y-3">
          <div className="flex items-center gap-2">
            <label htmlFor="freq-bilan" className="text-xs text-gray-500">Fréquence : tous les</label>
            <select id="freq-bilan" value={frequence} disabled={enCours || !seancesChargees}
              onChange={e => void appliquer(true, Number(e.target.value))}
              className="border border-gray-200 rounded-lg px-2 py-1 text-sm focus:outline-none focus:border-primary">
              {FREQUENCES_BILAN_MOIS.map(m => <option key={m} value={m}>{m} mois</option>)}
            </select>
          </div>
          <p className="text-[11px] text-gray-400">
            Aucun rendez-vous n’est ajouté : la séance habituelle de la semaine devient le bilan (violet), à la même date et à la même heure, facturée comme une séance. Changer la fréquence replace les bilans automatiques à venir ; ceux que vous avez déplacés à la main sont conservés.
          </p>
          <button onClick={() => void appliquer(true, frequence)} disabled={enCours}
            className="text-xs font-semibold text-primary hover:underline disabled:opacity-50">
            Mettre à jour le planning
          </button>
        </div>
      )}

      {bilansPrevus.length > 0 && (
        <div className="mt-3 border-t border-gray-100 pt-3 space-y-2">
          <p className="text-xs font-semibold text-gray-500">Bilans prévus</p>
          {bilansPrevus.map(b => {
            const transformee = estSeanceTransformeeEnBilan(b, categorieBilanId);
            // Autre séance habituelle pour ce bilan : à deux semaines au plus, pour rester sur la bonne période.
            const autres = transformee
              ? seancesHabituellesCandidates(seances, participant.id, aujourdhui, categorieBilanId)
                .filter(s => Math.abs(Date.parse(s.date) - Date.parse(b.date)) <= 14 * 86_400_000)
              : [];
            return (
              <div key={b.id} className="flex flex-wrap items-center gap-2 text-sm" data-testid={transformee ? 'bilan-sur-seance' : 'bilan-a-part'}>
                <span className="w-3 h-3 rounded-full flex-shrink-0" aria-hidden="true"
                  style={{ background: categories.find(c => c.id === b.categorieId)?.couleur ?? '#8B5CF6' }} />
                {transformee ? (
                  <select value={b.id} aria-label={`Séance utilisée pour le bilan du ${formatDate(b.date)}`} disabled={enCours}
                    onChange={async e => {
                      const cible = autres.find(s => s.id === e.target.value);
                      if (!cible || !categorieBilanId) return;
                      // Le bilan passe sur une autre séance : l'ancienne redevient une séance habituelle.
                      if (await modifierSeance(b.id, majRemettreEnSeance(b, seances, categorieBilanId))) {
                        await modifierSeance(cible.id, majTransformerEnBilan(categorieBilanId));
                      }
                    }}
                    className="border border-gray-200 rounded-lg px-2 py-1 text-xs focus:outline-none focus:border-primary">
                    <option value={b.id}>{libelleSeance(b)}</option>
                    {autres.map(s => <option key={s.id} value={s.id}>{libelleSeance(s)}</option>)}
                  </select>
                ) : (
                  <input type="date" value={b.date} aria-label={`Date du bilan du ${formatDate(b.date)}`}
                    onChange={e => { if (e.target.value) void modifierSeance(b.id, { date: e.target.value }); }}
                    className="border border-gray-200 rounded-lg px-2 py-1 text-xs focus:outline-none focus:border-primary" />
                )}
                {transformee && <span className="text-[10px] text-gray-400">séance habituelle</span>}
                {!transformee && categories.length > 0 && (
                  <select value={categories.some(c => c.id === b.categorieId) ? b.categorieId : ''}
                    aria-label="Type de bilan"
                    onChange={e => void modifierSeance(b.id, { categorieId: e.target.value || undefined })}
                    className="border border-gray-200 rounded-lg px-2 py-1 text-xs focus:outline-none focus:border-primary max-w-[9rem]">
                    <option value="">Sans catégorie</option>
                    {categories.map(c => <option key={c.id} value={c.id}>{c.nom}</option>)}
                  </select>
                )}
                {b.bilanAuto && <span className="text-[10px] text-gray-400">🔄 auto</span>}
                {transformee ? (
                  <button onClick={() => void modifierSeance(b.id, majRemettreEnSeance(b, seances, categorieBilanId))}
                    aria-label={`Remettre en séance habituelle le ${formatDate(b.date)}`}
                    className="ml-auto text-xs text-primary hover:underline">Remettre en séance</button>
                ) : (
                  <button onClick={() => void supprimerSeance(b.id)} aria-label={`Supprimer le bilan du ${formatDate(b.date)}`}
                    className="ml-auto text-xs text-red hover:underline">Supprimer</button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
