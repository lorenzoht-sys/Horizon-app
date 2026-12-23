import { useState } from 'react';
import { toast } from 'sonner';
import type { EvenementAgenda } from '../../types';
import { periodesAbsence } from '../../lib/absences';
import ModalEvenementAgenda from './ModalEvenementAgenda';
import ModalNouvelEvenement from './ModalNouvelEvenement';

/** Fiche d'un événement d'agenda, sa modification et sa suppression : les mêmes sur ordinateur et téléphone. */
export default function DetailEvenement({ evenement, evenements, modifierEvenement, supprimerEvenements, onClose }: {
  evenement: EvenementAgenda;
  evenements: EvenementAgenda[];
  modifierEvenement: (id: string, data: Omit<EvenementAgenda, 'id'>) => Promise<boolean>;
  supprimerEvenements: (ids: readonly string[]) => Promise<boolean>;
  onClose: () => void;
}) {
  const [enModification, setEnModification] = useState(false);
  const absence = periodesAbsence(evenements).find(p => p.some(e => e.id === evenement.id));

  if (enModification) {
    return (
      <ModalNouvelEvenement
        initial={evenement}
        onCreer={async data => {
          if (await modifierEvenement(evenement.id, data)) { toast.success('Événement modifié'); onClose(); }
        }}
        onCancel={onClose}
      />
    );
  }
  return (
    <ModalEvenementAgenda
      evenement={evenement}
      absence={absence}
      onEdit={() => setEnModification(true)}
      onDelete={async () => {
        if (!(await supprimerEvenements((absence ?? [evenement]).map(e => e.id)))) return;
        toast.success(absence ? 'Absence supprimée' : 'Événement supprimé');
        onClose();
      }}
      onClose={onClose}
    />
  );
}
