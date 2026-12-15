import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import {
  IconArchive, IconArchiveOff, IconCheck, IconChevronLeft, IconDisabled, IconDownload, IconExternalLink, IconFileText, IconKey,
  IconPencil, IconSignature, IconTrash, IconTrendingUp, IconX, type TablerIcon,
} from '@tabler/icons-react';
import type { Participant } from '../../../types';
import { PROFILS_HANDICAP } from '../profilsHandicap';

// Toutes les actions moins fréquentes de la fiche, dans une seule feuille qui monte du bas
// (15/12/2026). Avant, sur téléphone : trois menus (« ♿ », « ··· », « Autres actions ») dont deux
// proposaient l'évolution. Rendue dans <body> : elle passe au-dessus de la barre du bas (z 100).

export function FeuilleActions({
  participant, updateParticipant, exportingDossier, chargementCours, ouvertureEspacePatient,
  onFermer, onAction, onExportDossier, onEspacePatient, onVoirEspacePatient,
}: {
  participant: Participant;
  updateParticipant: (participantId: string, data: Partial<Participant>) => Promise<void>;
  exportingDossier: boolean;
  chargementCours: boolean;
  ouvertureEspacePatient: boolean;
  onFermer: () => void;
  onAction: (action: string) => void;
  onExportDossier: () => void;
  onEspacePatient: () => void;
  onVoirEspacePatient: () => void;
}) {
  const [choixProfil, setChoixProfil] = useState(false);
  const feuille = useRef<HTMLDivElement>(null);

  // Le focus entre dans la feuille puis revient au bouton qui l'a ouverte ; Échap ferme.
  useEffect(() => {
    const avant = document.activeElement as HTMLElement | null;
    return () => avant?.focus();
  }, []);
  // Aussi au changement de liste : le bouton touché disparaît, et avec lui le focus (Échap ne fermait plus).
  useEffect(() => { feuille.current?.focus(); }, [choixProfil]);

  function clavier(e: React.KeyboardEvent) {
    if (e.key === 'Escape') { onFermer(); return; }
    if (e.key !== 'Tab' || !feuille.current) return;
    const boutons = [...feuille.current.querySelectorAll<HTMLElement>('button:not(:disabled)')];
    const premier = boutons[0], dernier = boutons[boutons.length - 1];
    if (e.shiftKey && (document.activeElement === premier || document.activeElement === feuille.current)) { e.preventDefault(); dernier?.focus(); }
    else if (!e.shiftKey && document.activeElement === dernier) { e.preventDefault(); premier?.focus(); }
  }

  const puis = (geste: () => void) => () => { onFermer(); geste(); };

  function choisirProfil(profilHandicap: Participant['profilHandicap']) {
    updateParticipant(participant.id, { profilHandicap }).catch(err => {
      console.error('Erreur changement profil:', err);
      toast.error('Erreur lors de la sauvegarde, réessayez');
    });
    onFermer();
  }

  return createPortal(
    <div className="fixed inset-0 flex items-end" style={{ zIndex: 1000 }}>
      <div className="absolute inset-0" style={{ background: 'rgba(26,35,50,0.45)' }} onClick={onFermer} />
      <div ref={feuille} role="dialog" aria-modal="true" aria-label={choixProfil ? 'Profil handicap' : 'Autres actions'} tabIndex={-1} onKeyDown={clavier}
        className="feuille-actions relative w-full max-h-[86vh] overflow-y-auto outline-none rounded-t-[24px] px-4 pt-3"
        style={{ background: 'var(--color-bg)', paddingBottom: 'calc(env(safe-area-inset-bottom) + 20px)' }}>
        <div className="flex items-center justify-between gap-2 mb-2">
          {choixProfil ? (
            <button type="button" onClick={() => setChoixProfil(false)} className="inline-flex items-center gap-1 h-11 text-[17px] font-extrabold" style={{ color: 'var(--encre)' }}>
              <IconChevronLeft size={20} aria-hidden="true" /> Profil handicap
            </button>
          ) : (
            <p className="m-0 text-[17px] font-extrabold" style={{ color: 'var(--encre)' }}>Autres actions</p>
          )}
          <button type="button" onClick={onFermer} aria-label="Fermer" className="w-11 h-11 -mr-1 rounded-full bg-white flex items-center justify-center" style={{ border: '1px solid var(--trait)', color: 'var(--encre)' }}>
            <IconX size={20} aria-hidden="true" />
          </button>
        </div>

        {choixProfil ? (
          <Groupe>
            {PROFILS_HANDICAP.map(p => (
              <Ligne key={p.id} libelle={p.label} choisi={participant.profilHandicap === p.id} onClick={() => choisirProfil(p.id)} />
            ))}
            {participant.profilHandicap && <Ligne Icone={IconX} libelle="Retirer le profil" danger onClick={() => choisirProfil(undefined)} />}
          </Groupe>
        ) : (
          <>
            <Groupe>
              <Ligne Icone={IconPencil} libelle="Modifier le bénéficiaire" onClick={puis(() => onAction('modifier'))} />
              <Ligne Icone={IconDisabled} libelle="Profil handicap" onClick={() => setChoixProfil(true)} />
              <Ligne Icone={IconSignature} libelle="Nouveau contrat" onClick={puis(() => onAction('nouveau_contrat'))} />
            </Groupe>
            <Groupe>
              <Ligne Icone={IconTrendingUp} libelle="Rapport d'évolution" aide={participant.bilans.length < 2 ? 'À partir de deux bilans' : undefined}
                desactive={participant.bilans.length < 2} onClick={puis(() => onAction('evolution'))} />
              {/* Désactivé tant que les cours se chargent : le dossier sortirait SANS les cours. */}
              <Ligne Icone={IconFileText} libelle={exportingDossier ? 'Dossier PDF…' : 'Dossier PDF'} desactive={exportingDossier || chargementCours} onClick={puis(onExportDossier)} />
              <Ligne Icone={IconDownload} libelle="Exporter les données (JSON)" onClick={puis(() => onAction('export'))} />
            </Groupe>
            <Groupe>
              <Ligne Icone={IconKey} libelle="Espace bénéficiaire (code d’accès)" onClick={puis(onEspacePatient)} />
              <Ligne Icone={IconExternalLink} libelle={ouvertureEspacePatient ? 'Ouverture…' : "Voir l'espace bénéficiaire"} desactive={ouvertureEspacePatient} onClick={puis(onVoirEspacePatient)} />
            </Groupe>
            <Groupe>
              {participant.archive
                ? <Ligne Icone={IconArchiveOff} libelle="Désarchiver" onClick={puis(() => onAction('desarchiver'))} />
                : <Ligne Icone={IconArchive} libelle="Archiver" onClick={puis(() => onAction('archiver'))} />}
              <Ligne Icone={IconTrash} libelle="Supprimer" danger onClick={puis(() => onAction('supprimer'))} />
            </Groupe>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

function Groupe({ children }: { children: React.ReactNode }) {
  return <div className="groupe-actions bg-white rounded-[20px] px-4 mb-3" style={{ border: '1px solid var(--trait)' }}>{children}</div>;
}

function Ligne({ Icone, libelle, aide, danger, desactive, choisi, onClick }: {
  Icone?: TablerIcon; libelle: string; aide?: string; danger?: boolean; desactive?: boolean; choisi?: boolean; onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} disabled={desactive} aria-pressed={choisi}
      className="w-full flex items-center gap-3 min-h-[52px] py-2 text-left text-[15px] font-semibold disabled:opacity-50" style={{ color: danger ? '#B42318' : 'var(--encre)' }}>
      {Icone && <Icone size={20} aria-hidden="true" className="flex-shrink-0" style={{ color: danger ? '#B42318' : '#1A9A7F' }} />}
      <span className="flex-1 min-w-0">{libelle}{aide && <span className="block text-xs font-normal" style={{ color: 'var(--encre-2)' }}>{aide}</span>}</span>
      {choisi && <IconCheck size={20} aria-hidden="true" style={{ color: '#147A64' }} />}
    </button>
  );
}
