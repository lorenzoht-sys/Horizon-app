import { useState, useEffect, lazy, Suspense } from 'react';
import { useParams, useLocation, Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Copy, Mail, RefreshCw, Trash2, FileText } from 'lucide-react';
import { useStructures } from '../hooks/useStructures';
import { useParticipants } from '../hooks/useParticipants';
import { lireStructure } from '../lib/acces/structures';
import { getAppHost } from '../lib/config';
import { dbToStructure } from '../lib/mappers';
import PageWrapper from '../components/layout/PageWrapper';
import ParticipantCard from '../components/participant/ParticipantCard';
import { toast } from 'sonner';
import type { Participant, Structure } from '../types';

// Chargement différé : pdf-lib est lourd, à ne charger
// que si Pierre clique réellement sur "Générer un compte rendu".
const GenererCompteRenduModal = lazy(() => import('../components/structures/GenererCompteRenduModal'));

export default function StructureDetail() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const { structures, mettreAJour, supprimerStructure, regenererToken } = useStructures();
  const { participants } = useParticipants();

  // Structure depuis le hook ou location.state ou fetch direct
  const [structureFetchee, setStructureFetchee] = useState<Structure | null>(null);
  const hookStructure = structures.find(s => s.id === id);
  const locationStructure = location.state?.structure as Structure | undefined;
  const structure: Structure | undefined = hookStructure ?? locationStructure ?? structureFetchee ?? undefined;

  // Fetch direct si pas encore dans le hook (chargement initial ou navigation directe)
  useEffect(() => {
    if (hookStructure || locationStructure || !id) return;
    lireStructure(id).then(({ data }) => {
      if (data) setStructureFetchee(dbToStructure(data));
    });
  }, [id, hookStructure, locationStructure]);

  const [confirmSuppr, setConfirmSuppr] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [editForm, setEditForm] = useState({
    nom: '', contactNom: '', contactEmail: '', contactTelephone: '', adresse: '',
    tarifSeance: 45, frequenceFacturation: 'mensuelle' as Structure['frequenceFacturation'],
  });
  const [crPatient, setCrPatient] = useState<Participant | null>(null);

  const patientsStr = participants.filter(p => p.structureId === id);

  if (!structure) return (
    <PageWrapper>
      <div className="text-center py-20 text-gray-400">
        <div className="text-4xl mb-3">🏢</div>
        Structure introuvable
      </div>
    </PageWrapper>
  );

  const portalUrl = `https://${getAppHost()}/structure/${structure.tokenAcces}`;

  return (
    <PageWrapper>
      <div className="flex items-center gap-3 mb-6">
        <Link to="/" state={{ activeTab: 'structures' }} className="flex items-center gap-1.5 text-gray-400 hover:text-gray-700 text-sm font-medium">
          <ArrowLeft size={16} />
          Structures
        </Link>
        <div>
          <h1 className="font-heading font-bold text-dark text-xl">{structure.nom}</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {patientsStr.length} bénéficiaire{patientsStr.length !== 1 ? 's' : ''} ·
            {structure.contactNom && ` Contact : ${structure.contactNom}`}
          </p>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[2fr_1fr]">
        {/* Colonne gauche */}
        <div className="space-y-5">

          {/* Patients */}
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
            <div className="text-sm font-bold text-gray-800 mb-4">
              👥 Bénéficiaires ({patientsStr.length})
            </div>
            {patientsStr.length === 0 ? (
              <p className="text-sm text-gray-400">Aucun bénéficiaire rattaché à cette structure.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {patientsStr.map(p => (
                  <div key={p.id} className="flex flex-col gap-2">
                    <ParticipantCard participant={p} />
                    <button type="button" onClick={() => setCrPatient(p)}
                      className="flex items-center justify-center gap-1.5 text-xs font-semibold text-primary border border-primary/30 hover:bg-primary/5 rounded-lg py-1.5 transition-colors">
                      <FileText size={12} /> Générer un compte rendu
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Colonne droite */}
        <div className="space-y-5">
          {/* Infos & portail */}
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
            <div className="flex items-center justify-between mb-4">
              <div className="text-sm font-bold text-gray-800">⚙️ Informations</div>
              {!editMode && (
                <button
                  onClick={() => {
                    setEditForm({
                      nom: structure.nom,
                      contactNom: structure.contactNom ?? '',
                      contactEmail: structure.contactEmail,
                      contactTelephone: structure.contactTelephone ?? '',
                      adresse: structure.adresse ?? '',
                      tarifSeance: structure.tarifSeance,
                      frequenceFacturation: structure.frequenceFacturation,
                    });
                    setEditMode(true);
                  }}
                  className="text-xs font-medium text-primary border border-primary/30 hover:bg-primary/5 px-2.5 py-1.5 rounded-lg"
                >
                  ✏️ Modifier
                </button>
              )}
            </div>

            {editMode ? (
              <div className="space-y-3 mb-4">
                {[
                  { label: 'Nom', key: 'nom', placeholder: 'EHPAD Les Rosiers' },
                  { label: 'Contact', key: 'contactNom', placeholder: 'Marie Durand' },
                  { label: 'Email', key: 'contactEmail', placeholder: 'contact@structure.fr' },
                  { label: 'Téléphone', key: 'contactTelephone', placeholder: '02 40 XX XX XX' },
                  { label: 'Adresse', key: 'adresse', placeholder: '12 rue des Acacias' },
                ].map(({ label, key, placeholder }) => (
                  <div key={key}>
                    <label className="block text-xs font-medium text-gray-500 mb-1">{label}</label>
                    <input
                      className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-primary"
                      value={editForm[key as keyof typeof editForm] as string}
                      onChange={e => setEditForm(f => ({ ...f, [key]: e.target.value }))}
                      placeholder={placeholder}
                    />
                  </div>
                ))}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-gray-500 mb-1">Tarif (€)</label>
                    <input type="number" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-primary"
                      value={editForm.tarifSeance} onChange={e => setEditForm(f => ({ ...f, tarifSeance: Number(e.target.value) }))} min={0} />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-500 mb-1">Fréquence</label>
                    <select className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-primary"
                      value={editForm.frequenceFacturation} onChange={e => setEditForm(f => ({ ...f, frequenceFacturation: e.target.value as Structure['frequenceFacturation'] }))}>
                      <option value="mensuelle">Mensuelle</option>
                      <option value="bimensuelle">Bimensuelle</option>
                      <option value="a_la_seance">À la séance</option>
                    </select>
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={async () => {
                      const ok = await mettreAJour(structure.id, {
                        nom: editForm.nom,
                        contactNom: editForm.contactNom || undefined,
                        contactEmail: editForm.contactEmail,
                        contactTelephone: editForm.contactTelephone || undefined,
                        adresse: editForm.adresse || undefined,
                        tarifSeance: editForm.tarifSeance,
                        frequenceFacturation: editForm.frequenceFacturation,
                      });
                      if (!ok) return;
                      toast.success('Structure mise à jour');
                      setEditMode(false);
                    }}
                    className="flex-1 bg-primary text-white rounded-xl py-2 text-sm font-semibold hover:bg-dark"
                  >
                    Enregistrer
                  </button>
                  <button onClick={() => setEditMode(false)} className="px-4 border border-gray-200 rounded-xl text-gray-600 text-sm">Annuler</button>
                </div>
              </div>
            ) : (
              <div className="space-y-2 text-sm mb-4">
                {structure.contactEmail && <div><span className="text-gray-400">Email : </span><span>{structure.contactEmail}</span></div>}
                {structure.contactTelephone && <div><span className="text-gray-400">Tél : </span><span>{structure.contactTelephone}</span></div>}
                {structure.adresse && <div><span className="text-gray-400">Adresse : </span><span>{structure.adresse}</span></div>}
                <div><span className="text-gray-400">Tarif : </span><span className="font-medium">{structure.tarifSeance}€/séance</span></div>
                <div><span className="text-gray-400">Facturation : </span><span className="font-medium">{structure.frequenceFacturation}</span></div>
              </div>
            )}

            <div className="border-t border-gray-100 pt-4">
              <div className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-2">Accès portail</div>
              <div className="bg-gray-50 rounded-xl px-3 py-2 text-xs text-gray-600 break-all mb-3 font-mono">
                {portalUrl}
              </div>
              <div className="flex gap-2 mb-3">
                <button
                  onClick={() => { navigator.clipboard.writeText(portalUrl); toast('Lien copié !'); }}
                  className="flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg bg-primary text-white hover:bg-dark"
                >
                  <Copy size={12} /> Copier
                </button>
                <button
                  onClick={() => {
                    const body = encodeURIComponent(`Bonjour,\n\nVoici votre accès au portail de suivi APA :\n${portalUrl}\n\nVous y trouverez les progrès, séances et factures de vos patients.\n\nCordialement`);
                    window.open(`mailto:${structure.contactEmail}?subject=${encodeURIComponent('Votre accès portail APA')}&body=${body}`);
                  }}
                  className="flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50"
                >
                  <Mail size={12} /> Envoyer
                </button>
                <button
                  onClick={async () => {
                    const t = await regenererToken(structure.id);
                    if (t) toast.success('Token régénéré');
                    else toast.error('Erreur');
                  }}
                  className="flex items-center gap-1.5 text-xs px-2 py-1.5 rounded-lg border border-gray-200 text-gray-400 hover:bg-gray-50"
                  title="Régénérer le token"
                >
                  <RefreshCw size={12} />
                </button>
              </div>
              <div className="text-xs text-gray-400">⚠️ Accès lecture seule</div>
            </div>
          </div>

          {/* Danger zone */}
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
            <div className="text-sm font-bold text-gray-800 mb-3">Zone de danger</div>
            {!confirmSuppr ? (
              <button
                onClick={() => setConfirmSuppr(true)}
                className="text-xs font-medium text-red-500 border border-red-200 hover:bg-red-light px-3 py-2 rounded-lg transition-colors flex items-center gap-1.5"
              >
                <Trash2 size={12} /> Supprimer cette structure
              </button>
            ) : (
              <div>
                <p className="text-xs text-red-600 mb-3">
                  Les {patientsStr.length} bénéficiaires seront détachés (non supprimés).
                </p>
                <div className="flex gap-2">
                  <button
                    onClick={async () => {
                      if (!await supprimerStructure(structure.id)) return;
                      toast.success('Structure supprimée');
                      navigate('/');
                    }}
                    className="flex-1 text-xs font-semibold bg-danger text-white rounded-lg py-2 hover:bg-danger"
                  >
                    Confirmer
                  </button>
                  <button onClick={() => setConfirmSuppr(false)} className="text-xs px-3 py-2 border border-gray-200 rounded-lg text-gray-500">Annuler</button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {crPatient && structure && (
        <Suspense fallback={null}>
          <GenererCompteRenduModal patient={crPatient} structure={structure} onClose={() => setCrPatient(null)} />
        </Suspense>
      )}
    </PageWrapper>
  );
}
