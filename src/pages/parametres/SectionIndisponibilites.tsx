import { useState, useEffect } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { v4 as uuidv4 } from 'uuid';
import type { Indisponibilite, JourSemaine } from '../../types';
import { Link } from 'react-router-dom';
import { BOUTON_SECONDAIRE, Section } from './communs';
import { erreurEcriture } from '../../lib/ecritureCiblee';
import { lireIndisponibilite, listerIndisponibilites, ajouterIndisponibilite, supprimerIndisponibilite } from '../../lib/acces/indisponibilites';

const JOURS_LABELS: Record<JourSemaine | 'dim', string> = {
  lun: 'Lundi', mar: 'Mardi', mer: 'Mercredi', jeu: 'Jeudi',
  ven: 'Vendredi', sam: 'Samedi', dim: 'Dimanche',
};

// ── Section indisponibilités — données Supabase ────────────────────────────────

interface ModalIndispoProps {
  onSave: (item: Indisponibilite) => void;
  onClose: () => void;
}

function ModalAjoutIndispo({ onSave, onClose }: ModalIndispoProps) {
  const [form, setForm] = useState<Omit<Indisponibilite, 'id'>>({
    jour: 'lun', heureDebut: '12:00', heureFin: '14:00',
    recurrente: true, label: '',
  });

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6 space-y-4">
        <h3 className="font-heading font-bold text-dark text-lg">Indisponible chaque semaine</h3>

        <div>
          <label className="block text-xs font-semibold text-gray-600 uppercase tracking-wide mb-1.5">Jour</label>
          <select
            value={form.jour}
            onChange={e => setForm(f => ({ ...f, jour: e.target.value as JourSemaine | 'dim' }))}
            className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-primary"
          >
            {(Object.entries(JOURS_LABELS) as [JourSemaine | 'dim', string][]).map(([val, label]) => (
              <option key={val} value={val}>{label}</option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-gray-600 uppercase tracking-wide mb-1.5">De</label>
            <input type="time" value={form.heureDebut}
              onChange={e => setForm(f => ({ ...f, heureDebut: e.target.value }))}
              className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-primary" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-600 uppercase tracking-wide mb-1.5">À</label>
            <input type="time" value={form.heureFin}
              onChange={e => setForm(f => ({ ...f, heureFin: e.target.value }))}
              className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-primary" />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-gray-600 uppercase tracking-wide mb-1.5">Libellé (optionnel)</label>
          <input value={form.label ?? ''}
            onChange={e => setForm(f => ({ ...f, label: e.target.value }))}
            placeholder="Ex: Déjeuner, Formation..."
            className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-primary" />
        </div>

        <div className="flex gap-3">
          <button
            onClick={() => onSave({ ...form, id: uuidv4() })}
            className="flex-1 bg-primary text-white rounded-xl py-2.5 font-semibold text-sm hover:bg-dark transition-colors"
          >
            Enregistrer
          </button>
          <button onClick={onClose}
            className="px-5 border border-gray-200 rounded-xl text-gray-600 hover:bg-gray-50 transition-colors text-sm">
            Annuler
          </button>
        </div>
      </div>
    </div>
  );
}

const ORDRE = Object.keys(JOURS_LABELS);
const trier = (liste: Indisponibilite[]) =>
  [...liste].sort((a, b) => ORDRE.indexOf(a.jour) - ORDRE.indexOf(b.jour) || a.heureDebut.localeCompare(b.heureDebut));

export function SectionIndisponibilites() {
  const [indispos, setIndispos] = useState<Indisponibilite[] | null>(null);
  const [erreur, setErreur] = useState(false);
  const [showModal, setShowModal] = useState(false);

  useEffect(() => {
    void listerIndisponibilites().then(({ data, error }) => {
      if (error) { console.error('Erreur chargement indispos:', error); setErreur(true); return; }
      setIndispos(trier((data ?? []).map(lireIndisponibilite)));
    });
  }, []);

  async function handleSave(item: Indisponibilite) {
    if (item.heureFin <= item.heureDebut) { toast.error('L’heure de fin doit être après l’heure de début.'); return; }
    const { error } = await ajouterIndisponibilite({
      id: item.id, jour: item.jour, heure_debut: item.heureDebut, heure_fin: item.heureFin, recurrente: true, label: item.label || null,
    });
    if (error) { toast.error('Le créneau n’a pas été enregistré. Réessayez.'); return; }
    setIndispos(prev => trier([...(prev ?? []), item]));
    setShowModal(false);
    toast.success('Créneau ajouté');
  }

  async function handleDelete(id: string) {
    // Le créneau disparaissait de l'écran même quand la base refusait.
    if (erreurEcriture(await supprimerIndisponibilite(id))) { toast.error('Le créneau n’a pas été supprimé. Réessayez.'); return; }
    setIndispos(prev => (prev ?? []).filter(i => i.id !== id));
  }

  return (
    <Section titre="Indisponible chaque semaine"
      aide={<>Pause déjeuner, école, autre travail… Pour des congés ou un jour précis, posez une absence dans l'<Link to="/agenda-v2" className="font-semibold text-[#147A64] underline">agenda</Link>.</>}>
      {erreur ? <p role="alert" className="m-0 text-sm text-red-700">Vos créneaux n’ont pas pu être chargés. Rechargez la page.</p>
        : indispos === null ? <p className="m-0 text-sm text-gray-500">Chargement…</p> : (
        <>
          {indispos.length > 0 && (
            <ul className="m-0 p-0 list-none divide-y divide-gray-100">
              {indispos.map(item => (
                <li key={item.id} className="flex items-center justify-between gap-3 py-1.5">
                  <span className="text-sm">
                    <strong className="text-dark">{JOURS_LABELS[item.jour]}</strong>
                    <span className="text-gray-600"> de {item.heureDebut.slice(0, 5)} à {item.heureFin.slice(0, 5)}{item.label && ` · ${item.label}`}</span>
                  </span>
                  <button type="button" onClick={() => void handleDelete(item.id)} aria-label={`Supprimer : ${JOURS_LABELS[item.jour]} de ${item.heureDebut.slice(0, 5)} à ${item.heureFin.slice(0, 5)}`}
                    className="grid h-11 w-11 flex-shrink-0 place-items-center rounded-lg text-gray-500 hover:bg-red-50 hover:text-red-600">
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button type="button" onClick={() => setShowModal(true)} className={BOUTON_SECONDAIRE}><Plus size={16} aria-hidden="true" />Ajouter un créneau</button>
        </>
      )}
      {showModal && <ModalAjoutIndispo onSave={handleSave} onClose={() => setShowModal(false)} />}
    </Section>
  );
}
