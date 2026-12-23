import { useState } from 'react';
import { toast } from 'sonner';
import { useProgrammesModeles } from '../../hooks/useProgrammesModeles';
import ChoixModele from './ChoixModele';
import { versDonneesModele, type ModeleMouvApa } from '../../data/modelesMouvApa';
import { EXERCICES_BASE } from '../../data/exercices';

interface Props {
  participantId: string;
  onClose: () => void;
  onApplied: (nouveauProgrammeId: string) => void;
}

export default function AppliquerModeleModal({ participantId, onClose, onApplied }: Props) {
  const { modeles, loading, appliquerModele, createModele } = useProgrammesModeles();
  const [applying, setApplying] = useState<string | null>(null);

  // Modèle Mouv'APA : copie dans « Mes modèles », puis application par le mécanisme habituel
  // (dupliquer_programme_modele). Le programme créé est indépendant du modèle et du catalogue.
  async function handleUtiliserMouvApa(modele: ModeleMouvApa) {
    const copieId = await createModele(versDonneesModele(modele, EXERCICES_BASE));
    if (!copieId) { toast.error('Impossible de préparer ce modèle. Réessayez.'); return; }
    await handleApply(copieId);
  }

  async function handleApply(modeleId: string) {
    setApplying(modeleId);
    try {
      const nouveauProgrammeId = await appliquerModele(modeleId, participantId);
      if (nouveauProgrammeId) {
        toast.success('Modèle appliqué au bénéficiaire !');
        onApplied(nouveauProgrammeId);
      } else {
        toast.error("Erreur lors de l'application du modèle");
      }
    } finally {
      setApplying(null);
    }
  }

  return (
    <ChoixModele titre="Utiliser un modèle" libelleAction="Utiliser" modeles={modeles} chargement={loading} enCours={applying}
      onModele={m => void handleApply(m.id)} onModeleHorizon={handleUtiliserMouvApa} onClose={onClose} />
  );
}
