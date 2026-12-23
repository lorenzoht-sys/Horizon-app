import { useState } from 'react';
import { X, Loader, MapPin } from 'lucide-react';
import { format } from 'date-fns';
import { toast } from 'sonner';
import type { Participant, Seance, TypeSeance, CategorieSeance, Contrat } from '../../types';
import SelecteurCategorie from './SelecteurCategorie';
import { addMinutes } from '../../utils/horaires';
import { jourFerie } from '../../lib/joursFeries';
import { contratsDuBeneficiaire, contratSuggere, libelleContrat } from '../../lib/contratSeance';

// ── Création manuelle d'une séance (port de ModalCreerSeance, AgendaPage.tsx)
//    — n'importe quel bénéficiaire, avec ou sans contrat actif. Contrairement
//    au glisser-déposer (onDropFromOutside, réservé aux bénéficiaires sous
//    contrat actif pour générer une série récurrente), ce chemin crée une
//    séance ponctuelle unique — c'est le seul moyen de planifier un bilan
//    initial pour un prospect qui n'a pas encore de contrat. ─────────────────
//
//    Contrat (14/11/2026) : jusque-là ce chemin n'écrivait jamais contrat_id,
//    donc une séance ponctuelle d'un bénéficiaire sous contrat n'entrait dans
//    aucune facture (retour de Pierre). Le contrat qui couvre la date est
//    désormais proposé d'office, modifiable, « Aucun contrat » restant possible
//    pour un prospect. Voir src/lib/contratSeance.ts.

export default function ModalCreerSeanceManuelle({ participants, contrats = [], detecterConflits, onCreer, onClose, initial, categories = [], onGererCategories }: {
  participants: Participant[];
  // Contrats du praticien : sans eux la séance est créée sans contrat (comportement d'avant).
  contrats?: Contrat[];
  detecterConflits: (date: string, heureDebut: string, heureFin: string) => Seance[];
  onCreer: (data: Omit<Seance, 'id'>) => Promise<void>;
  onClose: () => void;
  initial?: { date?: string; heureDebut?: string };
  // Catégories du praticien (couleur de l'agenda) — facultatives : sans elles, comportement inchangé.
  categories?: CategorieSeance[];
  onGererCategories?: () => void;
}) {
  const [form, setForm] = useState({
    participantId: '',
    type: 'seance' as TypeSeance,
    date: initial?.date ?? format(new Date(), 'yyyy-MM-dd'),
    heureDebut: initial?.heureDebut ?? '09:00',
    dureeMinutes: 45,
    notes: '',
    objectif: '',
    categorieId: '',
  });
  // null = suivre la suggestion (elle change avec le bénéficiaire et la date) ; '' = aucun contrat.
  const [contratChoisi, setContratChoisi] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const contratsBeneficiaire = form.participantId ? contratsDuBeneficiaire(contrats, form.participantId) : [];
  const suggestion = form.participantId ? contratSuggere(contrats, form.participantId, form.date) : undefined;
  const contratId = contratChoisi ?? suggestion?.id ?? '';

  const participant = participants.find(p => p.id === form.participantId);
  const heureFin = addMinutes(form.heureDebut, form.dureeMinutes);
  const conflits = detecterConflits(form.date, form.heureDebut, heureFin);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.participantId) { toast.error('Choisissez un bénéficiaire'); return; }
    setLoading(true);
    try {
      await onCreer({
        participantId: form.participantId,
        // Garde : un identifiant resté d'un autre bénéficiaire n'est jamais écrit.
        contratId: contratsBeneficiaire.some(c => c.id === contratId) ? contratId : undefined,
        type: form.type,
        date: form.date,
        heureDebut: form.heureDebut,
        heureFin,
        dureeMinutes: form.dureeMinutes,
        statut: 'planifiee',
        notes: form.notes,
        objectif: form.objectif.trim() || undefined,
        categorieId: form.categorieId || undefined,
        adresse: [participant?.adresseRue, participant?.adresseCodePostal, participant?.adresseVille].filter(Boolean).join(', '),
        coordonnees: participant?.coordonnees ? { lat: participant.coordonnees.lat, lng: participant.coordonnees.lng } : undefined,
      });
      toast.success('Séance créée');
      onClose();
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4" style={{ zIndex: 1010 }}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md max-h-full overflow-y-auto overscroll-contain">
        <div className="flex items-center justify-between px-6 pt-5 pb-4 border-b border-gray-100">
          <h3 className="text-base font-bold text-dark">Nouvelle séance</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 p-1"><X size={16} /></button>
        </div>
        <form onSubmit={handleSubmit} className="px-6 py-4 space-y-4">
          <div>
            <label className="block text-xs text-gray-500 mb-1">Bénéficiaire *</label>
            <select value={form.participantId} onChange={e => { setForm(f => ({ ...f, participantId: e.target.value })); setContratChoisi(null); }}
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-primary">
              <option value="">Choisir un bénéficiaire… (avec ou sans contrat)</option>
              {participants.map(p => <option key={p.id} value={p.id}>{p.prenom} {p.nom}</option>)}
            </select>
          </div>
          {contratsBeneficiaire.length > 0 && (
            <div>
              <label className="block text-xs text-gray-500 mb-1">Contrat</label>
              <select value={contratId} onChange={e => setContratChoisi(e.target.value)} data-testid="select-contrat-seance"
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-primary">
                {contratsBeneficiaire.map(c => <option key={c.id} value={c.id}>{libelleContrat(c)}</option>)}
                <option value="">Aucun contrat (séance non facturée)</option>
              </select>
            </div>
          )}
          <div>
            <label className="block text-xs text-gray-500 mb-1">Type</label>
            <select value={form.type} onChange={e => {
              const type = e.target.value as TypeSeance;
              // Un bilan prend d'office la catégorie « Bilan » du praticien (modifiable ensuite).
              const catBilan = categories.find(c => c.estBilan)?.id ?? '';
              setForm(f => ({ ...f, type, categorieId: type !== 'seance' && !f.categorieId ? catBilan : f.categorieId }));
            }}
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-primary">
              <option value="seance">Séance</option>
              <option value="bilan">Bilan</option>
              <option value="bilan_initial">Bilan initial</option>
            </select>
          </div>
          {(categories.length > 0 || onGererCategories) && (
            <SelecteurCategorie categories={categories} valeur={form.categorieId}
              onChange={categorieId => setForm(f => ({ ...f, categorieId }))} onGerer={onGererCategories} />
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-gray-500 mb-1">Date *</label>
              <input type="date" value={form.date} onChange={e => setForm(f => ({ ...f, date: e.target.value }))}
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-primary" />
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-1">Heure *</label>
              <input type="time" step={60} value={form.heureDebut} onChange={e => setForm(f => ({ ...f, heureDebut: e.target.value }))}
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-primary" />
            </div>
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1">Durée : {form.dureeMinutes} min → fin à {heureFin}</label>
            <input type="number" min={15} max={180} step={5} value={form.dureeMinutes}
              onChange={e => setForm(f => ({ ...f, dureeMinutes: Number(e.target.value) }))}
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-primary" />
          </div>
          {participant && (
            <div className="flex items-center gap-2 text-xs text-gray-500 bg-gray-50 rounded-xl px-3 py-2">
              <MapPin size={12} />
              {[participant.adresseRue, participant.adresseCodePostal, participant.adresseVille].filter(Boolean).join(', ') || 'Adresse non renseignée'}
            </div>
          )}
          <div>
            <label className="block text-xs text-gray-500 mb-1">Objectif de la séance</label>
            <input type="text" value={form.objectif} onChange={e => setForm(f => ({ ...f, objectif: e.target.value }))}
              maxLength={200} placeholder="Ex. travailler l'équilibre unipodal"
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-primary" />
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1">Notes</label>
            <textarea value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
              rows={2} placeholder="Observations rapides…"
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-primary resize-none" />
          </div>
          {jourFerie(form.date) && (
            <p className="text-xs text-dark bg-orange-50 border border-orange-200 rounded-xl px-4 py-3">Jour férié : {jourFerie(form.date)}.</p>
          )}
          {conflits.length > 0 && (
            /* Averti, pas bloqué (23/12/2026) : même règle qu'au déplacement et à la modification d'une séance. */
            <div className="bg-orange-50 border border-orange-200 rounded-xl px-4 py-3">
              <p className="text-xs text-dark"><strong>Créneau déjà pris</strong> par une autre séance ({conflits[0].heureDebut.slice(0, 5)}–{conflits[0].heureFin.slice(0, 5)}). Vous pouvez la créer quand même.</p>
            </div>
          )}
          <div className="flex gap-3 pt-2">
            <button type="button" onClick={onClose} className="px-5 border border-gray-200 rounded-xl text-gray-600 hover:bg-gray-50 transition-colors text-sm">
              Annuler
            </button>
            <button type="submit" disabled={loading}
              className="flex-1 bg-primary text-white rounded-xl py-2.5 font-semibold text-sm hover:bg-dark transition-colors disabled:opacity-50 flex items-center justify-center gap-2">
              {loading ? <><Loader size={14} className="animate-spin" />En cours…</> : 'Créer la séance'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
