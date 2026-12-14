import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileText, TrendingUp, Dumbbell, ClipboardList, Mic, ExternalLink, Bot, Phone, Navigation, ChevronDown, Eye } from 'lucide-react';
import type { Participant } from '../../types';

// Actions (refonte du 23/11/2026) : trois actions du quotidien en avant, le reste dans
// « Autres actions ». Avant : huit boutons de même poids sur une ligne. Appeler et Itinéraire
// restent visibles sur téléphone, où l'on part en visite.
export function BarreActionsFiche({
  participant, hasAddress, exportingDossier, chargementCours, ouvertureEspacePatient,
  onAction, onDicter, onExportDossier, onEspacePatient, onVoirEspacePatient,
}: {
  participant: Participant;
  hasAddress: boolean;
  exportingDossier: boolean;
  chargementCours: boolean;
  ouvertureEspacePatient: boolean;
  onAction: (action: string) => void;
  onDicter: () => void;
  onExportDossier: () => void;
  onEspacePatient: () => void;
  onVoirEspacePatient: () => void;
}) {
  const navigate = useNavigate();
  const [plusOuvert, setPlusOuvert] = useState(false);

  return (
    <div className="px-4 sm:px-5 py-3" style={{ borderTop: '1px solid #EEF4F4' }}>
      <div className="flex items-center gap-2 flex-wrap">
        <button
          onClick={() => onAction('nouveau_bilan')}
          className="flex items-center gap-1.5 text-white text-[13px] font-bold px-4 py-2 rounded-[10px] transition-colors hover:opacity-90"
          style={{ background: 'var(--color-teal)', boxShadow: '0 4px 14px rgba(43,184,154,0.28)' }}
        >
          + Nouveau bilan
        </button>
        <button
          onClick={onDicter}
          className="flex items-center gap-1.5 bg-white text-[13px] font-semibold px-3.5 py-2 rounded-[10px] hover:bg-gray-50 transition-colors"
          style={{ border: '1.5px solid #E2EEEE' }}
        >
          <Mic size={14} style={{ color: 'var(--color-teal)' }} aria-hidden="true" /> Dicter une séance
        </button>
        <button
          onClick={() => onAction('programme')}
          className="flex items-center gap-1.5 bg-white text-[13px] font-semibold px-3.5 py-2 rounded-[10px] hover:bg-gray-50 transition-colors"
          style={{ border: '1.5px solid #E2EEEE' }}
        >
          <Dumbbell size={14} style={{ color: 'var(--color-teal)' }} aria-hidden="true" /> Programme
        </button>
        {participant.telephone && (
          <a
            href={`tel:${participant.telephone}`}
            className="md:hidden flex items-center gap-1.5 bg-white text-[13px] font-semibold px-3.5 py-2 rounded-[10px]"
            style={{ border: '1.5px solid #E2EEEE' }}
          >
            <Phone size={14} style={{ color: 'var(--color-teal)' }} aria-hidden="true" /> Appeler
          </a>
        )}
        {hasAddress && (
          <a
            href={`https://maps.google.com/?q=${encodeURIComponent(`${participant.adresseRue}, ${participant.adresseCodePostal} ${participant.adresseVille}`)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="md:hidden flex items-center gap-1.5 bg-white text-[13px] font-semibold px-3.5 py-2 rounded-[10px]"
            style={{ border: '1.5px solid #E2EEEE' }}
          >
            <Navigation size={14} style={{ color: 'var(--color-teal)' }} aria-hidden="true" /> Itinéraire
          </a>
        )}

        <div className="relative" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setPlusOuvert(false); }}>
          <button
            type="button"
            onClick={() => setPlusOuvert(v => !v)}
            onKeyDown={e => { if (e.key === 'Escape') setPlusOuvert(false); }}
            aria-expanded={plusOuvert}
            aria-haspopup="menu"
            className="flex items-center gap-1 bg-white text-[13px] font-semibold px-3.5 py-2 rounded-[10px] hover:bg-gray-50 transition-colors"
            style={{ border: '1.5px solid #E2EEEE' }}
          >
            {/* « Autres actions » et non « Plus » : la barre de navigation mobile a déjà un bouton « Plus ». */}
            Autres actions <ChevronDown size={14} aria-hidden="true" />
          </button>
          {plusOuvert && (
            <div role="menu" className="absolute left-0 top-full mt-1.5 bg-white rounded-xl shadow-xl z-50 py-1.5 w-64 border border-gray-100">
              {/* Assistant : ordinateur seulement (retiré du périmètre mobile). */}
              <button role="menuitem" type="button"
                onClick={() => { setPlusOuvert(false); navigate(`/assistant?beneficiaire=${encodeURIComponent(participant.id)}`, { state: { patientId: participant.id } }); }}
                className="hidden md:flex w-full items-center gap-2.5 px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 text-left">
                <Bot size={14} aria-hidden="true" /> Assistant
              </button>
              {participant.bilans.length >= 2 && (
                <button role="menuitem" type="button" onClick={() => { setPlusOuvert(false); onAction('evolution'); }}
                  className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 text-left">
                  <TrendingUp size={14} aria-hidden="true" /> Évolution
                </button>
              )}
              {/* Désactivé tant que les cours se chargent : le dossier sortirait SANS les cours. */}
              <button role="menuitem" type="button" disabled={exportingDossier || chargementCours}
                onClick={() => { setPlusOuvert(false); onExportDossier(); }}
                className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 text-left disabled:opacity-50">
                <FileText size={14} aria-hidden="true" /> {exportingDossier ? 'Dossier PDF…' : 'Dossier PDF'}
              </button>
              <button role="menuitem" type="button" onClick={() => { setPlusOuvert(false); onAction('nouveau_contrat'); }}
                className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 text-left">
                <ClipboardList size={14} aria-hidden="true" /> Contrat
              </button>
              <button role="menuitem" type="button" onClick={() => { setPlusOuvert(false); onEspacePatient(); }}
                className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 text-left">
                <Eye size={14} aria-hidden="true" /> Espace bénéficiaire (code d’accès)
              </button>
              <button role="menuitem" type="button" disabled={ouvertureEspacePatient}
                title="Ouvrir l'espace bénéficiaire de ce participant dans un nouvel onglet"
                onClick={() => { setPlusOuvert(false); onVoirEspacePatient(); }}
                className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 text-left disabled:opacity-50">
                <ExternalLink size={14} aria-hidden="true" /> {ouvertureEspacePatient ? 'Ouverture…' : "Voir l'espace bénéficiaire"}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
