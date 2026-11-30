import { useEffect, useState } from 'react';
import { compterRendezVousAVenir } from '../../lib/acces/archivage';
import { dateCivileParis } from '../../lib/facturesAValider';

// Confirmation d'archivage, commune à l'accueil et à la fiche (30/11/2026). Elle dit ce qui part
// (bilan commencé, bilans automatiques, rendez-vous à venir) et ce qui reste (le dossier). Les
// rendez-vous à venir sont retirés par défaut : la case se décoche pour les garder.

interface Props {
  participantId: string;
  nom: string;
  enCours: boolean;
  onConfirmer: (retirerRendezVous: boolean) => void;
  onAnnuler: () => void;
}

export default function ModalArchiverBeneficiaire({ participantId, nom, enCours, onConfirmer, onAnnuler }: Props) {
  const [aVenir, setAVenir] = useState<number | null>(null);
  const [retirerRendezVous, setRetirerRendezVous] = useState(true);

  useEffect(() => {
    let annule = false;
    void compterRendezVousAVenir(participantId, dateCivileParis()).then(({ count, error }) => {
      if (annule) return;
      if (error) console.error('Comptage des rendez-vous à venir :', error);
      setAVenir(error ? null : count ?? 0);
    });
    return () => { annule = true; };
  }, [participantId]);

  const pluriel = (aVenir ?? 0) > 1;

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" role="dialog" aria-modal="true" aria-label="Confirmer l'archivage">
      <div className="bg-white rounded-[20px] shadow-2xl w-full max-w-sm p-6 space-y-4">
        <h2 className="font-heading font-extrabold text-lg m-0" style={{ color: 'var(--color-ink)' }}>Archiver {nom} ?</h2>
        <p className="text-sm m-0" style={{ color: '#3D4C5A' }}>
          Cette personne quittera la liste des bénéficiaires suivis : plus de rappel de bilan, son bilan commencé
          et ses bilans automatiques sont retirés. Son dossier (bilans, séances passées, programmes, facturation)
          est entièrement conservé, et vous pourrez la réactiver depuis « Archivés ».
        </p>
        {aVenir !== null && aVenir > 0 && (
          <label className="flex items-start gap-2.5 text-sm cursor-pointer" style={{ color: 'var(--color-ink)' }}>
            <input
              type="checkbox"
              checked={retirerRendezVous}
              onChange={e => setRetirerRendezVous(e.target.checked)}
              className="mt-0.5 w-4 h-4 flex-shrink-0"
            />
            <span>
              Retirer de l’agenda {pluriel ? `ses ${aVenir} rendez-vous à venir` : 'son rendez-vous à venir'} (séances et bilans)
            </span>
          </label>
        )}
        <div className="flex gap-3">
          <button type="button" onClick={() => onConfirmer(retirerRendezVous && (aVenir ?? 0) > 0)} disabled={enCours}
            className="flex-1 text-white rounded-[11px] h-[42px] font-bold text-sm hover:opacity-90 disabled:opacity-60" style={{ background: '#147A64' }}>
            {enCours ? 'Archivage…' : 'Archiver'}
          </button>
          <button type="button" onClick={onAnnuler} disabled={enCours}
            className="px-5 rounded-[11px] text-sm font-bold hover:bg-gray-50" style={{ border: '1.5px solid #D5E4E6', color: '#3D4C5A' }}>
            Annuler
          </button>
        </div>
      </div>
    </div>
  );
}
