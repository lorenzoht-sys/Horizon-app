import { toast } from 'sonner';
import { useProgrammesModeles } from '../../../hooks/useProgrammesModeles';
import { versSeancesModele, type SeancesModele } from '../../../lib/programmeWizard';
import { versDonneesModele } from '../../../data/modelesMouvApa';
import { EXERCICES_BASE } from '../../../data/exercices';
import ChoixModele from '../ChoixModele';

/** Ajoute les séances d'un modèle au programme en cours de saisie. Rien n'est écrit en base avant « Enregistrer ». */
export default function AjouterDepuisModele({ onAjouter, onClose }: { onAjouter: (modele: SeancesModele) => void; onClose: () => void }) {
  const { modeles, loading } = useProgrammesModeles();
  const ajouter = (nom: string, modele: SeancesModele) => {
    onAjouter(modele);
    toast.success(`« ${nom} » ajouté à la suite`);
    onClose();
  };
  return (
    <ChoixModele titre="Ajouter un modèle à ce programme" libelleAction="Ajouter" modeles={modeles} chargement={loading}
      onModele={m => ajouter(m.nom, versSeancesModele(m))}
      onModeleHorizon={async m => ajouter(m.nom, versDonneesModele(m, EXERCICES_BASE))}
      onClose={onClose} />
  );
}
