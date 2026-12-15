import { Link, useNavigate } from 'react-router-dom';
import {
  IconAlertTriangle, IconBarbell, IconBuilding, IconCalendarEvent, IconChevronLeft, IconChevronRight, IconClipboardText,
  IconDots, IconMicrophone, IconNavigation, IconPhone, IconPlus, IconShieldExclamation, type TablerIcon,
} from '@tabler/icons-react';
import type { Bilan, Participant, Seance, Structure } from '../../../types';
import type { BrouillonBilan } from '../../../hooks/useBrouillonBilan';
import { TAG_CONFIG } from '../../../data/profiles';
import { Pastille } from '../../../components/ui/Carte';
import { getContreIndications } from '../../../lib/anamnese';
import { couleurAvatarMobile, lienItineraire } from '../../../lib/ficheBeneficiaire';
import { URLS_MOBILE } from '../../../lib/routesMobile';
import { echeanceBilan, type ContexteBilan } from '../../../lib/tableauDeBord';
import { PROFILS_HANDICAP } from '../profilsHandicap';

// En-tête de la fiche sur téléphone (15/12/2026, demande de Lorenzo : « un vieux visuel depuis la
// naissance du projet »). Mêmes briques que l'accueil et « Mes bénéficiaires », déjà validés. Les
// coordonnées et les mesures, qui tenaient sur huit lignes ici, sont dans les vues « Résumé » et « Santé ».

const VERT_TEXTE = '#147A64';

export function EnTeteFicheMobile({
  participant, age, structures, today, bilanInitial, contexteBilan, brouillon, prochaineSeance,
  onAction, onDicter, onOuvrirActions, onVoirBilans,
}: {
  participant: Participant;
  age: string;
  structures: Structure[];
  today: string;
  bilanInitial: Bilan | null;
  contexteBilan: ContexteBilan | undefined;
  brouillon: BrouillonBilan | null;
  prochaineSeance: Seance | null;
  onAction: (action: string) => void;
  onDicter: () => void;
  onOuvrirActions: () => void;
  onVoirBilans: () => void;
}) {
  const navigate = useNavigate();
  const ci = getContreIndications(participant, bilanInitial);
  const structure = structures.find(s => s.id === participant.structureId);
  const profil = PROFILS_HANDICAP.find(p => p.id === participant.profilHandicap);
  const itineraire = lienItineraire(participant);
  const echeance = echeanceBilan(participant.bilans, today, contexteBilan);
  const bilanAPrevoir = echeance.etat === 'retard' || echeance.etat === 'initial' || echeance.etat === 'bientot';
  const etiquettes = (participant.tags ?? []).filter(t => t in TAG_CONFIG).map(t => TAG_CONFIG[t].label);
  const aDesPastilles = participant.archive || etiquettes.length > 0 || profil || !participant.rgpd?.consentementObtenu;

  return (
    <>
      <div className="flex items-center justify-between -mx-1 mb-3">
        <Link to={participant.archive ? URLS_MOBILE.beneficiairesArchives : URLS_MOBILE.beneficiaires}
          className="inline-flex items-center gap-1 h-11 pr-3 text-sm font-bold" style={{ color: VERT_TEXTE }}>
          <IconChevronLeft size={20} aria-hidden="true" /> Bénéficiaires
        </Link>
        <button type="button" onClick={onOuvrirActions} aria-label="Autres actions" aria-haspopup="dialog"
          className="w-11 h-11 rounded-full bg-white flex items-center justify-center" style={{ border: '1px solid var(--trait)', color: 'var(--encre)' }}>
          <IconDots size={22} aria-hidden="true" />
        </button>
      </div>

      <header className="flex items-center gap-3.5">
        <span aria-hidden="true" className="w-[60px] h-[60px] rounded-full flex items-center justify-center flex-shrink-0 text-white text-xl font-extrabold"
          style={{ background: participant.archive ? '#B8C7C7' : couleurAvatarMobile(participant.id) }}>
          {`${participant.prenom[0] ?? ''}${participant.nom[0] ?? ''}`.toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="m-0 text-[23px] font-extrabold leading-[1.2]" style={{ color: 'var(--encre)', overflowWrap: 'anywhere' }}>
            {participant.prenom} {participant.nom}
          </h1>
          <p className="m-0 mt-1 text-sm leading-snug" style={{ color: 'var(--encre-2)' }}>
            {[age, participant.pathologie].filter(Boolean).join(' · ')}
          </p>
        </div>
      </header>

      {(aDesPastilles || structure) && (
        <div className="flex flex-wrap items-center gap-1.5 mt-3">
          {participant.archive && <Pastille ton="orange">Archivé</Pastille>}
          {etiquettes.map(e => <span key={e}><PastilleBlanche>{e}</PastilleBlanche></span>)}
          {profil && <PastilleBlanche>{profil.label}</PastilleBlanche>}
          {structure && (
            <Link to={`/structures/${structure.id}`} className="inline-flex items-center gap-1 -my-2 py-2">
              <PastilleBlanche><IconBuilding size={14} aria-hidden="true" style={{ color: VERT_TEXTE }} /> {structure.nom}</PastilleBlanche>
            </Link>
          )}
        </div>
      )}

      {participant.contexteClinic && (
        <p className="m-0 mt-3 text-sm leading-relaxed" style={{ color: 'var(--encre-2)' }}>{participant.contexteClinic}</p>
      )}

      {/* Sécurité d'abord : lue avant tout geste. Le détail peut manquer alors que la case est cochée. */}
      {ci.actif && (
        <section aria-label="Contre-indications à l'effort" className="mt-3.5 flex items-start gap-2.5 rounded-[16px] px-3.5 py-3" style={{ background: '#FEF0EF', color: '#B42318' }}>
          <IconAlertTriangle size={20} aria-hidden="true" className="flex-shrink-0" />
          <div className="min-w-0">
            <p className="m-0 text-sm font-extrabold leading-snug">Contre-indications à l'effort</p>
            <p className="m-0 mt-0.5 text-sm leading-relaxed whitespace-pre-line">{ci.detail || 'Signalées, sans précision. Complétez la fiche.'}</p>
          </div>
        </section>
      )}

      <div className="flex gap-2 mt-4">
        {participant.telephone && <Raccourci Icone={IconPhone} libelle="Appeler" href={`tel:${participant.telephone}`} />}
        {itineraire && <Raccourci Icone={IconNavigation} libelle="Itinéraire" href={itineraire} externe />}
        <Raccourci Icone={IconMicrophone} libelle="Dicter" nom="Dicter une séance" onClick={onDicter} />
        <Raccourci Icone={IconBarbell} libelle="Programme" onClick={() => onAction('programme')} />
      </div>
      <button type="button" onClick={() => onAction('nouveau_bilan')}
        className="mt-2.5 w-full h-12 rounded-[12px] text-[15px] font-extrabold text-white inline-flex items-center justify-center gap-2" style={{ background: '#1A9A7F' }}>
        {brouillon ? <IconClipboardText size={18} aria-hidden="true" /> : <IconPlus size={18} aria-hidden="true" />}
        {brouillon ? `Reprendre le bilan, étape ${brouillon.etapeActuelle + 1}` : 'Nouveau bilan'}
      </button>

      {/* À savoir avant la visite : une ligne par information, chacune mène à l'écran où agir. */}
      {(prochaineSeance || bilanAPrevoir || !participant.rgpd?.consentementObtenu) && (
        <div className="bg-white rounded-[20px] mt-4 px-4" style={{ border: '1px solid var(--trait)' }}>
          {prochaineSeance && (
            <LigneInfo Icone={IconCalendarEvent} ton="vert" titre="Prochaine séance"
              detail={`${libelleJour(prochaineSeance.date, today)} à ${prochaineSeance.heureDebut.slice(0, 5)}`}
              onClick={() => navigate(URLS_MOBILE.agendaJour(prochaineSeance.date))} />
          )}
          {bilanAPrevoir && (
            <LigneInfo Icone={IconClipboardText} ton={echeance.etat === 'bientot' ? 'vert' : 'orange'}
              titre={echeance.etat === 'initial' ? 'Bilan initial' : 'Prochain bilan'}
              detail={echeance.etat === 'initial' ? 'À faire' : majuscule(echeance.libelle)}
              // Avant : /agenda-v2, qui n'existe pas sur téléphone (« Bientôt en version mobile »).
              onClick={onVoirBilans} />
          )}
          {!participant.rgpd?.consentementObtenu && (
            <LigneInfo Icone={IconShieldExclamation} ton="rouge" titre="Consentement RGPD" detail="À recueillir" onClick={() => onAction('rgpd')} />
          )}
        </div>
      )}
    </>
  );
}

const majuscule = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

function libelleJour(date: string, today: string): string {
  if (date === today) return 'Aujourd’hui';
  return majuscule(new Date(date + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }));
}

function PastilleBlanche({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-full bg-white" style={{ border: '1px solid var(--trait)', color: '#3D4C5A' }}>
      {children}
    </span>
  );
}

function Raccourci({ Icone, libelle, nom, href, externe, onClick }: {
  Icone: TablerIcon; libelle: string; nom?: string; href?: string; externe?: boolean; onClick?: () => void;
}) {
  const classes = 'flex-1 min-w-0 h-[68px] rounded-[16px] bg-white flex flex-col items-center justify-center gap-1 text-[12px] tracking-tight font-bold';
  const style = { border: '1px solid var(--trait)', color: 'var(--encre)' };
  const contenu = <><Icone size={22} aria-hidden="true" style={{ color: '#1A9A7F' }} />{libelle}</>;
  return href
    ? <a href={href} className={classes} style={style} {...(externe ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{contenu}</a>
    : <button type="button" onClick={onClick} aria-label={nom} className={classes} style={style}>{contenu}</button>;
}

const TONS = {
  vert: { fond: '#E6F5F1', texte: '#147A64' },
  orange: { fond: '#FEF5E7', texte: '#8A5300' },
  rouge: { fond: '#FEF0EF', texte: '#B42318' },
};

function LigneInfo({ Icone, ton, titre, detail, onClick }: {
  Icone: TablerIcon; ton: keyof typeof TONS; titre: string; detail: string; onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} className="ligne-info w-full flex items-center gap-3 min-h-[64px] py-2.5 text-left">
      <span aria-hidden="true" className="w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0" style={{ background: TONS[ton].fond, color: TONS[ton].texte }}>
        <Icone size={20} />
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-[13px] leading-snug" style={{ color: 'var(--encre-2)' }}>{titre}</span>
        <span className="block text-[15px] font-extrabold leading-snug" style={{ color: ton === 'vert' ? 'var(--encre)' : TONS[ton].texte }}>{detail}</span>
      </span>
      <IconChevronRight size={18} aria-hidden="true" className="flex-shrink-0" style={{ color: 'var(--color-ink-3)' }} />
    </button>
  );
}
