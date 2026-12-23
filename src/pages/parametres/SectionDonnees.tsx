import { useState } from 'react';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { listerMesBeneficiaires } from '../../lib/acces/mesDonnees';
import { dbToParticipant } from '../../lib/mappers';
import { aujourdhui } from '../../lib/dates';
import { BOUTON_SECONDAIRE, Section } from './communs';

// L'import d'un fichier JSON est retiré (23/12/2026) : il réécrivait les fiches existantes avec celles du fichier, donc une
// vieille sauvegarde effaçait ce qui avait été saisi depuis, et l'échec d'un bilan ou d'un programme n'était pas signalé.
// Une restauration se fait depuis la sauvegarde de la base ; l'arrivée de nouveaux bénéficiaires, par « Import Excel ».

export function SectionDonnees() {
  const [enCours, setEnCours] = useState(false);

  async function exporter() {
    setEnCours(true);
    try {
      const { data, error } = await listerMesBeneficiaires();
      if (error) throw error;
      const fiches = (data ?? []).map(dbToParticipant);
      const url = URL.createObjectURL(new Blob([JSON.stringify(fiches, null, 2)], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `horizon-beneficiaires-${aujourdhui()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`${fiches.length} fiche${fiches.length > 1 ? 's' : ''} téléchargée${fiches.length > 1 ? 's' : ''}`);
    } catch (err) {
      console.error('[SectionDonnees] export :', err);
      toast.error('Le téléchargement a échoué. Réessayez.');
    } finally {
      setEnCours(false);
    }
  }

  return (
    <Section titre="Mes données" aide="Les fiches et les bilans de vos bénéficiaires, dans un fichier. Il contient des données de santé : gardez-le en lieu sûr. L'agenda, les contrats et les factures n'y sont pas.">
      <button type="button" onClick={() => void exporter()} disabled={enCours} className={BOUTON_SECONDAIRE}>
        <Download size={16} aria-hidden="true" />{enCours ? 'Préparation…' : 'Télécharger les fiches'}
      </button>
    </Section>
  );
}
