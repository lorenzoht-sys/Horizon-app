import { useState, type Dispatch, type SetStateAction } from 'react';
import { toast } from 'sonner';
import { Pencil, TrendingUp, Download, Trash2, Archive, ArchiveRestore } from 'lucide-react';
import type { Participant } from '../../types';
import { PROFILS_HANDICAP } from './profilsHandicap';

// Choix du profil handicap et menu « ··· » (modifier, exporter, archiver, supprimer).
export function MenusFiche({ participant, updateParticipant, menuOuvert, setMenuOuvert, onAction }: {
  participant: Participant;
  updateParticipant: (participantId: string, data: Partial<Participant>) => Promise<void>;
  menuOuvert: boolean;
  setMenuOuvert: Dispatch<SetStateAction<boolean>>;
  onAction: (action: string) => void;
}) {
  const [showProfilPicker, setShowProfilPicker] = useState(false);

  const MENU_ACTIONS = [
    { Icon: Pencil,     label: 'Modifier le bénéficiaire',    action: 'modifier' },
    { Icon: TrendingUp, label: "Rapport d'évolution",    action: 'evolution', disabled: participant.bilans.length < 2 },
    { Icon: Download,   label: 'Mes données (JSON)',      action: 'export' },
    participant.archive
      ? { Icon: ArchiveRestore, label: 'Désarchiver', action: 'desarchiver' }
      : { Icon: Archive,        label: 'Archiver',    action: 'archiver' },
    { Icon: Trash2,     label: 'Supprimer',               action: 'supprimer', danger: true },
  ];

  return (
    <div className="relative flex-shrink-0">
      <div className="flex items-center gap-2 mb-1.5 justify-end">
        <div className="relative">
          <button
            onClick={() => setShowProfilPicker(v => !v)}
            className="text-[12px] font-medium px-2.5 py-1 rounded-lg border border-gray-200 text-gray-500 hover:bg-gray-50 transition-colors"
          >
            {/* Libellé masqué sur téléphone : il écrasait le nom du bénéficiaire. */}
            ♿<span className="hidden sm:inline"> {participant.profilHandicap ? 'Modifier profil' : '+ Profil handicap'}</span>
          </button>
          {showProfilPicker && (
            <>
              <div className="fixed inset-0 z-50" onClick={() => setShowProfilPicker(false)} />
              <div className="absolute right-0 top-full mt-1 bg-white rounded-xl shadow-xl z-50 py-1 min-w-[210px] border border-gray-100">
                {participant.profilHandicap && (
                  <button
                    onClick={() => { updateParticipant(participant.id, { profilHandicap: undefined }).catch(err => { console.error('Erreur retrait profil:', err); toast.error('Erreur lors de la sauvegarde, réessayez'); }); setShowProfilPicker(false); }}
                    className="w-full text-left px-4 py-2 text-sm text-red-500 hover:bg-red-light flex items-center gap-2"
                  >
                    ✕ Retirer le profil
                  </button>
                )}
                {PROFILS_HANDICAP.map(p => (
                  <button
                    key={p.id}
                    onClick={() => { updateParticipant(participant.id, { profilHandicap: p.id }).catch(err => { console.error('Erreur changement profil:', err); toast.error('Erreur lors de la sauvegarde, réessayez'); }); setShowProfilPicker(false); }}
                    className={`w-full text-left px-4 py-2 text-sm flex items-center gap-2 transition-colors ${participant.profilHandicap === p.id ? 'bg-teal-50 text-teal-800 font-semibold' : 'text-gray-700 hover:bg-gray-50'}`}
                  >
                    {p.emoji} {p.label}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
      <div className="flex justify-end">
        <button
          onClick={() => setMenuOuvert(v => !v)}
          className="text-gray-400 hover:text-gray-700 hover:bg-gray-100 px-3 py-2 rounded-lg font-bold text-lg transition-colors"
        >
          ···
        </button>
      </div>
      {menuOuvert && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setMenuOuvert(false)} />
          <div className="absolute right-0 top-full mt-2 bg-white rounded-xl shadow-xl z-50 py-2 w-52 border border-gray-100">
            {MENU_ACTIONS.map(item => (
              <button
                key={item.action}
                onClick={() => !item.disabled && onAction(item.action)}
                disabled={item.disabled}
                className={`w-full flex items-center gap-2.5 px-4 py-2.5 text-sm font-medium transition-colors text-left
                  ${item.danger ? 'text-red-500 hover:bg-red-light' : 'text-gray-700 hover:bg-gray-50'}
                  ${item.disabled ? 'opacity-40 cursor-not-allowed' : ''}`}
              >
                <item.Icon size={13} />
                {item.label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
