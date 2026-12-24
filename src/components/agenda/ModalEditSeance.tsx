import { useState, useMemo } from 'react';
import { X, Loader, Trash2, Undo2, Check, User, ClipboardList } from 'lucide-react';
import type { Seance, StatutSeance, Contrat, RaisonAnnulation, CategorieSeance } from '../../types';
import SelecteurCategorie from './SelecteurCategorie';
import { addMinutes, trouveChevauchement, ajouterJoursCalendaires } from '../../utils/horaires';
import { calculerFutures, type MiseAJourSeance } from '../../lib/planificationManuelle';
import { contratsDuBeneficiaire, contratSuggere, libelleContrat } from '../../lib/contratSeance';
import MentionJour from '../contrat/MentionJour';
import { formatDate, LABEL_STATUT, OPTIONS_RAISON_ANNULATION, LABEL_RAISON_ANNULATION } from '../../lib/agendaCommun';

// ── Édition / suppression d'une séance existante (étape 3) — remplace la
//    popup lecture seule de l'étape 2. Port de ModalEditSeance
//    (PlanningGrilleView.tsx), sans le volet disponibilités/organisation :
//    non demandé ici, périmètre propre à cet écran-là. ──────────────────────

export default function ModalEditSeance({ seance, nomBeneficiaire, seances, contrat, contrats = [], onSave, onDelete, onRestaurer, onReporter, onClose, categories = [], onGererCategories, onOuvrirFiche, onOuvrirBilan }: {
  seance: Seance;
  nomBeneficiaire: string;
  seances: Seance[];
  contrat: Contrat | null;
  // Contrats du praticien : servent à rattacher une séance restée sans contrat (voir plus bas).
  contrats?: Contrat[];
  /** Faux si rien n'a été enregistré : la fenêtre reste ouverte et la saisie n'est pas perdue. */
  onSave: (updates: MiseAJourSeance) => Promise<boolean>;
  onDelete: () => void;
  onRestaurer: () => void;
  // Toujours "cette occurrence seule", jamais de choix série (voir
  // handleReporterSeance côté page principale) — reproduit exactement le
  // comportement de ModalReporter (AgendaPage.tsx), qui n'a jamais eu de
  // notion de série.
  onReporter: (nouvelleDate: string) => Promise<void>;
  onClose: () => void;
  // Facultatifs : sans eux, la modale se comporte comme avant.
  categories?: CategorieSeance[];
  onGererCategories?: () => void;
  // Raccourcis vers la fiche du bénéficiaire et vers le bilan lié (séances de type bilan).
  onOuvrirFiche?: () => void;
  onOuvrirBilan?: () => void;
}) {
  const [date, setDate] = useState(seance.date);
  const [heureDebut, setHeureDebut] = useState(seance.heureDebut);
  const [duree, setDuree] = useState(seance.dureeMinutes);
  const [statut, setStatut] = useState<StatutSeance>(seance.statut);
  const [raisonAnnulation, setRaisonAnnulation] = useState<RaisonAnnulation | ''>(seance.motifAnnulation ?? '');
  const [raisonAnnulationDetail, setRaisonAnnulationDetail] = useState(seance.motifAnnulationDetail ?? '');
  const [categorieId, setCategorieId] = useState(seance.categorieId ?? '');
  const [notes, setNotes] = useState(seance.notes ?? '');
  const [objectif, setObjectif] = useState(seance.objectif ?? '');
  const [confirmSuppr, setConfirmSuppr] = useState(false);
  // Séance sans contrat (créée par « Nouvelle séance » avant le 14/11/2026, voir
  // src/lib/contratSeance.ts) : elle n'entre dans aucune facture et le suivi des séances demande de
  // la rattacher. Le choix n'est proposé QUE dans ce cas : changer le contrat d'une séance déjà
  // rattachée déplacerait son montant d'une facture à l'autre, ce qui n'a jamais été demandé.
  const contratsRattachables = seance.contratId ? [] : contratsDuBeneficiaire(contrats, seance.participantId);
  const [contratRattache, setContratRattache] = useState(() => (
    seance.contratId ? '' : contratSuggere(contrats, seance.participantId, seance.date)?.id ?? ''
  ));
  // "Reportée" ne passe pas par handleEnregistrer (qui ne fait que modifier
  // les champs de LA séance existante) : reporter crée une nouvelle séance à
  // la nouvelle date et marque celle-ci "reportee", sans y toucher sinon —
  // d'où un sous-écran dédié plutôt qu'une simple valeur du sélecteur Statut.
  // Bouton d'accès retiré de la section Statut (demande explicite) : le
  // sous-écran et handleReporterSeance restent en place intacts, seule
  // l'entrée UI est coupée — d'où pas de setter ici, `etapeReport` reste
  // toujours false tant qu'aucun bouton ne le déclenche.
  const [etapeReport] = useState(false);
  const [dateReport, setDateReport] = useState(() => ajouterJoursCalendaires(seance.date, 7));
  const [loadingReport, setLoadingReport] = useState(false);
  const [envoi, setEnvoi] = useState(false);

  const heureFin = addMinutes(heureDebut, duree);

  // Occurrences futures (celle-ci incluse) du même créneau récurrent — le
  // périmètre exact que « cette séance et les suivantes » modifierait.
  const futures = useMemo(() => calculerFutures(seances, seance), [seances, seance]);

  // Une séance habituelle transformée en bilan (catégorie « Bilan », 28/11/2026) s'ouvre aussi comme un
  // bilan : son type reste « seance » pour qu'elle soit facturée comme avant.
  const estUnBilan = seance.type !== 'seance' || categories.some(c => c.estBilan && c.id === seance.categorieId);

  // Un avertissement, pas un blocage (23/12/2026) : deux séances qui se chevauchent déjà ne pouvaient plus être
  // ni validées, ni annulées, ni annotées. Rien à signaler si le créneau ne change pas ou si on annule.
  const creneauChange = date !== seance.date || heureDebut !== seance.heureDebut || duree !== seance.dureeMinutes;
  const conflit = useMemo(
    () => !creneauChange || statut === 'annulee' ? null : trouveChevauchement(seances, { date, heureDebut, heureFin }, seance.id),
    [seances, date, heureDebut, heureFin, seance.id, creneauChange, statut],
  );

  async function handleEnregistrer() {
    // La raison n'a de sens que pour une annulation — jamais transmise pour
    // un autre statut, pour ne pas laisser traîner une ancienne raison si la
    // séance est réannulée plus tard sous un motif différent (ou aucun).
    const motifAnnulation = statut === 'annulee' && raisonAnnulation ? raisonAnnulation : undefined;
    const motifAnnulationDetail = motifAnnulation === 'autre' ? raisonAnnulationDetail.trim() || undefined : undefined;
    setEnvoi(true);
    const ok = await onSave({
      date, heureDebut, heureFin, dureeMinutes: duree, statut, motifAnnulation, motifAnnulationDetail,
      // Si la catégorie a été supprimée entre-temps, on n'écrit pas un identifiant orphelin.
      categorieId: categories.length === 0 ? seance.categorieId : (categories.some(c => c.id === categorieId) ? categorieId : undefined),
      notes: notes.trim() || undefined,
      objectif: objectif.trim() || undefined,
      // Clé présente seulement quand on rattache : absente, le contrat n'est pas touché.
      ...(contratsRattachables.some(c => c.id === contratRattache) ? { contratId: contratRattache } : {}),
    });
    setEnvoi(false);
    if (ok) onClose();
  }

  function handleSupprimer() {
    onDelete();
    onClose();
  }

  async function handleConfirmerReport() {
    setLoadingReport(true);
    try {
      await onReporter(dateReport);
      onClose();
    } finally {
      setLoadingReport(false);
    }
  }

  // Raccourci "↩ Restaurer" — toujours en portée "cette séance uniquement",
  // jamais de choix série : contourne structurellement le bug corrigé dans
  // trouverSerieRecurrente (une référence annulée s'excluait elle-même de sa
  // propre série), et évite au passage de faire deviner à l'utilisateur
  // qu'il doit re-sélectionner "Planifiée" dans le sélecteur de statut.
  function handleRestaurer() {
    onRestaurer();
    onClose();
  }

  // max-h-full + overflow-y-auto : depuis l'ajout de Fiche/Bilan, catégorie,
  // objectif et notes (3605819, 25/10/2026), le contenu dépasse la hauteur
  // de l'écran ; sans ces classes le bas de la modale (Supprimer,
  // Enregistrer) était coupé et inatteignable, sur PC comme sur mobile.
  // overscroll-contain : le défilement ne se propage pas à l'agenda dessous.
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4" style={{ zIndex: 1010 }}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md max-h-full overflow-y-auto overscroll-contain">
        <div className="flex items-center justify-between px-6 pt-5 pb-4 border-b border-gray-100">
          <h3 className="text-base font-bold text-dark">{etapeReport ? 'Reporter la séance' : 'Modifier la séance'}</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 p-1"><X size={16} /></button>
        </div>

        {etapeReport ? (
          <div className="px-6 py-4 space-y-4">
            <div className="bg-gray-50 rounded-xl px-4 py-3">
              <p className="text-xs text-gray-500 mb-0.5">Bénéficiaire</p>
              <p className="text-sm font-semibold text-dark">{nomBeneficiaire}</p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">Nouvelle date</label>
              <input type="date" value={dateReport} onChange={e => setDateReport(e.target.value)}
                className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-primary" />
              <p className="text-xs text-gray-400 mt-1">Suggestion : semaine suivante au même créneau ({seance.heureDebut})</p>
            </div>
            <p className="text-xs text-blue-700 bg-blue-50 rounded-xl px-4 py-3">
              {formatDate(seance.date)} {seance.heureDebut}–{seance.heureFin} sera marquée « Reportée ». Une nouvelle séance planifiée sera créée le {formatDate(dateReport)} au même horaire, avec une note indiquant l'origine du report.
            </p>
          </div>
        ) : (
        <div className="px-6 py-4 space-y-4">
          <div className="bg-gray-50 rounded-xl px-4 py-3">
            <p className="text-xs text-gray-500 mb-0.5">Bénéficiaire</p>
            <p className="text-sm font-semibold text-dark">{nomBeneficiaire}</p>
          </div>

          {(onOuvrirFiche || (onOuvrirBilan && estUnBilan)) && (
            <div className="flex gap-2">
              {onOuvrirFiche && (
                <button onClick={onOuvrirFiche}
                  className="flex-1 flex items-center justify-center gap-1.5 border border-gray-200 rounded-xl py-2 text-xs font-semibold text-dark hover:bg-gray-50">
                  <User size={13} /> Ouvrir la fiche
                </button>
              )}
              {onOuvrirBilan && estUnBilan && (
                <button onClick={onOuvrirBilan}
                  className="flex-1 flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold text-white bg-primary hover:bg-dark">
                  <ClipboardList size={13} /> Ouvrir le bilan
                </button>
              )}
            </div>
          )}

          {seance.statut === 'annulee' && (
            <div className="flex items-center justify-between gap-3 bg-amber-light border border-amber/20 rounded-xl px-4 py-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-amber">
                  Séance annulée{seance.motifAnnulation ? ` — ${LABEL_RAISON_ANNULATION[seance.motifAnnulation]}` : ''}
                </p>
                {seance.motifAnnulationDetail && (
                  <p className="text-xs text-amber mt-0.5 truncate">{seance.motifAnnulationDetail}</p>
                )}
              </div>
              <button onClick={handleRestaurer}
                className="flex-shrink-0 flex items-center gap-1.5 text-xs font-semibold text-white bg-amber hover:opacity-90 rounded-lg px-3 py-2 transition-colors">
                <Undo2 size={13} />
                Restaurer
              </button>
            </div>
          )}

          {futures.length > 1 && (
            <p className="text-xs text-blue-700 bg-blue-50 rounded-xl px-4 py-3">
              Ce créneau se répète encore {futures.length} fois (jusqu'au {formatDate(futures[futures.length - 1].date)}). La portée (cette séance seule ou toute la série) sera demandée à l'enregistrement.
            </p>
          )}

          {contratsRattachables.length > 0 && (
            <div className="bg-amber-light border border-amber/20 rounded-xl px-4 py-3" data-testid="rattacher-contrat-seance">
              <label className="block text-xs font-semibold text-amber mb-1.5">
                Séance sans contrat : elle n'est pas facturée tant qu'elle n'est pas rattachée
              </label>
              <select value={contratRattache} onChange={e => setContratRattache(e.target.value)}
                className="w-full border border-gray-200 bg-white rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-primary">
                {contratsRattachables.map(c => <option key={c.id} value={c.id}>{libelleContrat(c)}</option>)}
                <option value="">Laisser sans contrat</option>
              </select>
            </div>
          )}

          {(categories.length > 0 || onGererCategories) && (
            <SelecteurCategorie categories={categories} valeur={categories.some(c => c.id === categorieId) ? categorieId : ''}
              onChange={setCategorieId} onGerer={onGererCategories} />
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="bg-gray-50 rounded-xl px-4 py-3">
              <label className="block text-xs text-gray-500 mb-0.5">Date</label>
              <input type="date" value={date} onChange={e => setDate(e.target.value)}
                className="w-full bg-transparent text-sm font-semibold text-dark focus:outline-none" />
            </div>
            <div className="bg-gray-50 rounded-xl px-4 py-3">
              <label className="block text-xs text-gray-500 mb-0.5">Heure de début</label>
              <input type="time" step={60} value={heureDebut} onChange={e => setHeureDebut(e.target.value)}
                className="w-full bg-transparent text-sm font-semibold text-dark focus:outline-none" />
              <p className="text-xs text-gray-400 mt-0.5">→ fin {heureFin}</p>
            </div>
          </div>

          <MentionJour date={date} />

          <div>
            <label className="block text-xs text-gray-500 mb-1">Durée de la séance</label>
            {contrat && contrat.dureesSeances.length > 1 ? (
              <select value={duree} onChange={e => setDuree(Number(e.target.value))}
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-primary">
                {contrat.dureesSeances.map(d => <option key={d} value={d}>{d} min</option>)}
              </select>
            ) : (
              <input type="number" min={5} step={5} value={duree} onChange={e => setDuree(Number(e.target.value))}
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-primary" />
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Statut</label>
            <div className="grid grid-cols-3 gap-2">
              {(['planifiee', 'realisee', 'annulee'] as StatutSeance[]).map(s => (
                <button key={s} onClick={() => setStatut(s)}
                  className={`py-1.5 px-3 rounded-lg text-xs font-medium border transition-colors text-left ${
                    statut === s ? 'bg-primary text-white border-primary' : 'bg-white text-gray-600 border-gray-200 hover:border-primary/40'
                  }`}>
                  {LABEL_STATUT[s]}
                </button>
              ))}
            </div>
          </div>

          {statut === 'annulee' && (
            <div>
              <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">
                Raison de l'annulation <span className="normal-case font-normal text-gray-400">(facultatif, usage interne)</span>
              </label>
              <select value={raisonAnnulation} onChange={e => setRaisonAnnulation(e.target.value as RaisonAnnulation | '')}
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-primary">
                <option value="">— Non précisée —</option>
                {OPTIONS_RAISON_ANNULATION.map(r => <option key={r} value={r}>{LABEL_RAISON_ANNULATION[r]}</option>)}
              </select>
              {raisonAnnulation === 'autre' && (
                <input type="text" value={raisonAnnulationDetail} onChange={e => setRaisonAnnulationDetail(e.target.value)}
                  placeholder="Précisez la raison…" maxLength={200}
                  className="w-full mt-2 border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-primary" />
              )}
              {futures.length > 1 && (
                <p className="text-[11px] text-gray-400 mt-1.5">
                  Si vous sélectionnez plusieurs séances à l'enregistrement, cette même raison s'appliquera à toutes celles cochées.
                </p>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs text-gray-500 mb-1">Objectif de la séance</label>
            <input type="text" value={objectif} onChange={e => setObjectif(e.target.value)} maxLength={200}
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-primary" />
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1">Notes (visibles de vous seul)</label>
            <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={3}
              placeholder="Observations, paramètres à relever, à prévoir pour le prochain bilan…"
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-primary resize-none" />
          </div>

          {conflit && (
            <div className="bg-amber-light border border-amber/20 rounded-xl px-4 py-3">
              <p className="text-xs font-semibold text-amber">
                Ce créneau chevauche une autre séance ({conflit.heureDebut}–{conflit.heureFin}) le {formatDate(conflit.date)}.
              </p>
            </div>
          )}
        </div>
        )}

        {etapeReport ? (
          // Bloc actuellement inatteignable (etapeReport est figé à false,
          // voir plus haut) — laissé en place avec le reste du sous-écran de
          // report, pour ne pas supprimer handleReporterSeance en profondeur.
          <div className="flex gap-3 px-6 py-4 border-t border-gray-100">
            <button onClick={onClose} disabled={loadingReport}
              className="flex-1 py-2 border border-gray-200 rounded-xl text-sm text-gray-600 hover:bg-gray-50 transition-colors disabled:opacity-50">
              Retour
            </button>
            <button onClick={handleConfirmerReport} disabled={loadingReport}
              className="flex-1 py-2 rounded-xl text-sm font-semibold bg-primary text-white hover:bg-dark transition-colors disabled:opacity-50 flex items-center justify-center gap-2">
              {loadingReport
                ? <><Loader size={14} className="animate-spin" />En cours…</>
                : <><Check size={14} />Confirmer le report</>}
            </button>
          </div>
        ) : (
          <div className="flex gap-3 px-6 py-4 border-t border-gray-100 flex-wrap">
            <button onClick={() => setConfirmSuppr(true)}
              className="flex items-center justify-center border border-red/20 text-red rounded-xl px-3 hover:bg-red-light transition-colors">
              <Trash2 size={15} />
            </button>
            <button onClick={onClose}
              className="flex-1 py-2 border border-gray-200 rounded-xl text-sm text-gray-600 hover:bg-gray-50 transition-colors">
              Annuler
            </button>
            <button onClick={handleEnregistrer} disabled={envoi}
              className="flex-1 py-2 rounded-xl text-sm font-semibold transition-colors bg-primary text-white hover:bg-dark disabled:opacity-60">
              {envoi ? 'Enregistrement…' : conflit ? 'Enregistrer quand même' : 'Enregistrer'}
            </button>
          </div>
        )}
      </div>

      {confirmSuppr && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4" style={{ zIndex: 1020 }}>
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6">
            <p className="text-sm text-dark font-medium mb-1">Supprimer cette séance ?</p>
            <p className="text-xs text-gray-500 mb-4">
              {nomBeneficiaire} — {formatDate(seance.date)} {seance.heureDebut}–{seance.heureFin}. Action irréversible.
            </p>
            <div className="flex gap-3">
              <button onClick={() => setConfirmSuppr(false)} className="flex-1 py-2 border border-gray-200 rounded-xl text-sm text-gray-600 hover:bg-gray-50">
                Annuler
              </button>
              <button onClick={handleSupprimer}
                className="flex-1 py-2 rounded-xl text-sm font-semibold bg-red text-white hover:opacity-90">
                Supprimer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
