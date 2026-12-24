import { useState, useEffect } from 'react';
import { useParams, useNavigate, useLocation, Link, Navigate } from 'react-router-dom';
import { useDossier } from '../hooks/useParticipants';
import {
  getBrouillon, oublierBrouillon, sauvegarderBrouillon,
  loadBrouillonFromSupabase, type BrouillonBilan,
} from '../hooks/useBrouillonBilan';
import { brouillonDejaEnregistre } from '../lib/brouillonBilan';
import { aujourdhui } from '../lib/dates';
import BilanStepper from '../components/bilan/BilanStepper';
import ModalRepriseBrouillon from '../components/bilan/ModalRepriseBrouillon';
import ModalSelectionTests from '../components/bilan/ModalSelectionTests';
import PageWrapper from '../components/layout/PageWrapper';
import { ArrowLeft } from 'lucide-react';
import type { Bilan, TestKey } from '../types';
import { toast } from 'sonner';
import { libelleBilan } from '../lib/libelleBilan';
import { utilisateurCourant } from '../lib/session';
import { bilanDeLaSeance, dateSeanceDepuisRecherche, idSeanceDepuisRecherche, messageErreurLienBilan } from '../lib/liaisonSeanceBilan';

export default function NewBilan() {
  const { id } = useParams<{ id: string }>();
  const { participant, addBilan, updateParticipant, loading: chargementParticipants } = useDossier(id);
  const navigate = useNavigate();
  const { search } = useLocation();

  // Lecture localStorage (synchrone, prioritaire)
  const [brouillonSauve, setBrouillonSauve] = useState<BrouillonBilan | null>(() =>
    id ? getBrouillon(id) : null
  );
  const [showModal, setShowModal]                         = useState(() => Boolean(id && getBrouillon(id)));
  const [brouillonPourReprise, setBrouillonPourReprise]   = useState<BrouillonBilan | null>(null);
  const [checkingCloud, setCheckingCloud]                 = useState(false);
  const [testsIgnores, setTestsIgnores]                   = useState(false);

  // Si pas de brouillon localStorage → vérifier Supabase (cross-device recovery)
  useEffect(() => {
    if (!id || brouillonSauve) return;
    setCheckingCloud(true);
    (async () => {
      try {
        const user = await utilisateurCourant();
        if (!user) return;
        const cloudDraft = await loadBrouillonFromSupabase(id, user.id);
        if (cloudDraft) {
          // Restaurer dans localStorage pour les saves suivantes
          sauvegarderBrouillon(id, cloudDraft.etapeActuelle, cloudDraft.data);
          setBrouillonSauve(cloudDraft);
          setShowModal(true);
        }
      } catch { /* non bloquant */ } finally {
        setCheckingCloud(false);
      }
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (!participant) return (
    <PageWrapper>
      <div className="text-center py-20 text-gray-400">{chargementParticipants ? 'Chargement…' : 'Participant introuvable'}</div>
    </PageWrapper>
  );

  // « Ouvrir le bilan » sur une séance déjà saisie : on rouvre ce bilan, jamais un second (20261201110000).
  const seanceId = idSeanceDepuisRecherche(search);
  const bilanExistant = bilanDeLaSeance(participant.bilans, seanceId);
  if (bilanExistant) return <Navigate to={`/participant/${participant.id}/bilan/${bilanExistant}`} replace />;

  // Premier bilan sans sélection de tests enregistrée → proposer la modale
  const isPremierBilan = participant.bilans.length === 0;
  const testsPasEncoreChoisis = !participant.testsActifs || participant.testsActifs.length === 0;

  if (checkingCloud) return (
    <PageWrapper>
      <div className="text-center py-20">
        <div className="text-gray-400 text-sm">☁️ Vérification d'un brouillon sauvegardé…</div>
      </div>
    </PageWrapper>
  );

  async function handleSave(bilan: Omit<Bilan, 'id'>) {
    // Le lien à la séance part avec le bilan : la base passe la séance en « réalisée ».
    let saved: Bilan;
    try {
      saved = await addBilan(participant!.id, { ...bilan, seanceId: seanceId ?? undefined });
    } catch (err) {
      const lisible = messageErreurLienBilan(err instanceof Error ? err.message : '');
      if (lisible) toast.error(lisible);
      throw err;  // le formulaire garde le brouillon et affiche son message
    }
    toast.success('Bilan enregistré !');
    navigate(`/participant/${participant!.id}/bilan/${saved.id}`);
  }

  // ── Modal de reprise ──────────────────────────────────────────────────────
  // Un brouillon dont le bilan est déjà enregistré ne se reprend pas : il ferait un doublon.
  const depasse = brouillonSauve !== null && brouillonDejaEnregistre(brouillonSauve.data, participant.bilans);
  if (showModal && brouillonSauve && !depasse) {
    return (
      <PageWrapper>
        <Link to={`/participant/${id}`} className="inline-flex items-center gap-2 text-sm text-gray-500 hover:text-primary mb-6 transition-colors">
          <ArrowLeft size={15} /> Retour au profil
        </Link>
        <div className="flex justify-center py-8">
          <ModalRepriseBrouillon
            brouillon={brouillonSauve}
            participantNom={`${participant.prenom} ${participant.nom}`}
            onReprendre={() => { setBrouillonPourReprise(brouillonSauve); setShowModal(false); }}
            onRecommencer={() => { void oublierBrouillon(participant.id); setShowModal(false); }}
          />
        </div>
      </PageWrapper>
    );
  }

  // ── Modale sélection tests (premier bilan uniquement) ────────────────────
  if (isPremierBilan && testsPasEncoreChoisis && !testsIgnores) {
    return (
      <PageWrapper>
        <Link to={`/participant/${id}`} className="inline-flex items-center gap-2 text-sm text-gray-500 hover:text-primary mb-6 transition-colors">
          <ArrowLeft size={15} /> Retour au profil
        </Link>
        <ModalSelectionTests
          participant={participant}
          onValider={async (tests: TestKey[]) => {
            await updateParticipant(participant.id, { testsActifs: tests });
          }}
          // Ignorer → continuer avec tous les tests. Le bouton ne faisait rien ici : la fenêtre restait
          // affichée (corrigé côté téléphone seulement, jusqu'au 22/12/2026).
          onCancel={() => setTestsIgnores(true)}
        />
      </PageWrapper>
    );
  }

  // ── Formulaire ────────────────────────────────────────────────────────────
  return (
    <PageWrapper>
      <Link to={`/participant/${id}`} className="inline-flex items-center gap-2 text-sm text-gray-500 hover:text-primary mb-6 transition-colors">
        <ArrowLeft size={15} /> Retour au profil
      </Link>

      <div className="mb-6">
        <h1 className="font-heading font-bold text-dark text-2xl">Nouveau bilan</h1>
        <p className="text-gray-500 text-sm mt-1">
          {participant.prenom} {participant.nom} — {libelleBilan({ type: participant.bilans.length === 0 ? 'initial' : 'trimestriel', trimestre: participant.bilans.length })}
          {brouillonPourReprise && (
            <span className="ml-2 text-amber-600 font-medium">· Reprise du brouillon</span>
          )}
        </p>
      </div>

      <BilanStepper
        participant={participant}
        onSave={handleSave}
        onCancel={() => navigate(`/participant/${id}`)}
        brouillon={brouillonPourReprise}
        dateInitiale={dateSeanceDepuisRecherche(search, aujourdhui())}
        onTestsHabituels={tests => updateParticipant(participant.id, { testsActifs: tests })}
      />
    </PageWrapper>
  );
}
