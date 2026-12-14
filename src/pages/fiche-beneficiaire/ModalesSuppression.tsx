import { toast } from 'sonner';
import { Trash2 } from 'lucide-react';
import type { Participant } from '../../types';

export function ModalSupprimerProgramme({ programme, supprimer, onFermer }: {
  programme: { id: string; titre: string };
  supprimer: (programmeId: string) => Promise<void>;
  onFermer: () => void;
}) {
  return (
    <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-[1100] flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-full bg-red-light flex items-center justify-center flex-shrink-0">
            <Trash2 size={18} className="text-red-500" />
          </div>
          <h2 className="font-heading font-bold text-gray-900 text-lg">Supprimer le programme ?</h2>
        </div>
        <p className="text-sm text-gray-600 mb-4">
          Le programme <strong>"{programme.titre}"</strong> sera définitivement supprimé.
        </p>
        <div className="flex gap-3">
          <button
            onClick={async () => {
              try {
                await supprimer(programme.id);
                onFermer();
                toast.success('Programme supprimé');
              } catch (err) {
                console.error('Erreur suppression programme:', err);
                toast.error('Erreur lors de la suppression, réessayez');
              }
            }}
            className="flex-1 bg-danger text-white rounded-xl py-2.5 font-semibold text-sm hover:bg-danger transition-colors flex items-center justify-center gap-2"
          >
            <Trash2 size={14} /> Supprimer
          </button>
          <button onClick={onFermer} className="px-4 border border-gray-200 rounded-xl text-gray-600 hover:bg-gray-50 text-sm">Annuler</button>
        </div>
      </div>
    </div>
  );
}

export function ModalSupprimerBeneficiaire({ participant, supprimer, onFermer, onSupprime }: {
  participant: Participant;
  supprimer: (participantId: string) => Promise<{ ok: true } | { erreur: string }>;
  onFermer: () => void;
  /** Appelé seulement si la base a accepté la suppression. */
  onSupprime: () => void;
}) {
  return (
    <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-[1100] flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-full bg-red-light flex items-center justify-center flex-shrink-0">
            <Trash2 size={18} className="text-red-500" />
          </div>
          <h2 className="font-heading font-bold text-gray-900 text-lg">Supprimer ce bénéficiaire ?</h2>
        </div>
        <p className="text-sm text-gray-600 mb-1">
          Vous allez supprimer <strong>{participant.prenom} {participant.nom}</strong> et toutes ses données.
        </p>
        <ul className="text-xs text-gray-400 mb-4 pl-4 list-disc space-y-0.5">
          <li>{participant.bilans.length} bilan{participant.bilans.length !== 1 ? 's' : ''}</li>
          <li>{participant.programmes?.length ?? 0} programme{(participant.programmes?.length ?? 0) !== 1 ? 's' : ''}</li>
        </ul>
        <p className="text-xs text-red-500 font-semibold mb-4">⚠ Cette action est irréversible.</p>
        <div className="flex gap-3">
          <button onClick={onFermer}
            className="flex-1 border border-gray-200 text-gray-600 py-2.5 rounded-xl text-sm font-medium hover:bg-gray-50 transition-colors">
            Annuler
          </button>
          <button
            onClick={async () => {
              // On n'annonce la suppression et on ne quitte la fiche qu'une fois la base d'accord : un
              // bénéficiaire avec un historique financier ne se supprime pas (il s'archive).
              const r = await supprimer(participant.id);
              onFermer();
              if ('erreur' in r) { toast.error(r.erreur, { duration: 10000 }); return; }
              toast.success(`${participant.prenom} ${participant.nom} supprimé(e).`);
              onSupprime();
            }}
            style={{ backgroundColor: '#E24B4A', color: 'white', border: 'none' }}
            className="flex-1 py-2.5 rounded-xl text-sm font-semibold hover:opacity-90 transition-opacity">
            Supprimer définitivement
          </button>
        </div>
      </div>
    </div>
  );
}
