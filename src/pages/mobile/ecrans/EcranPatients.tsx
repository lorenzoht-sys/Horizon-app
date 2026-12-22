import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useParticipants } from '../../../hooks/useParticipants';
import { useAgenda } from '../../../hooks/useAgenda';
import { useStructures } from '../../../hooks/useStructures';
import { useCoursCollectifs } from '../../../hooks/useCoursCollectifs';
import { useContextesBilans } from '../../../hooks/useContextesBilans';
import { getContreIndications } from '../../../lib/anamnese';
import { libelleAge } from '../../../lib/age';
import { bilanAFaire } from '../../../lib/tableauDeBord';
import { dateCivileParis } from '../../../lib/tarifsContrats';
import { derniereSeanceStructure } from '../../../lib/coursCollectifs';
import type { VueBeneficiaires } from '../../../lib/routesMobile';
import type { Participant, Seance, Structure } from '../../../types';
import { Pastille } from '../../../components/ui/Carte';
import CarteStructure from '../../../components/structures/CarteStructure';
import ModalCreationStructure from '../../../components/structures/ModalCreationStructure';
import { formatDateCourt } from './communs';
import { IconAlertTriangle, IconCalendarEvent, IconChevronRight, IconClipboardText, IconPlus, IconSearch, type TablerIcon } from '@tabler/icons-react';

// ── EcranPatients ─────────────────────────────────────────────────────────────
//
// Onglet « Bénéficiaires » du téléphone. Retour de Pierre du 02/12/2026 : comme sur ordinateur, il
// regroupe les bénéficiaires actifs, les archivés et les structures partenaires, qui n'étaient
// atteignables que par le menu « Plus ». La vue est dans l'URL (?vue=archives|structures, voir
// src/lib/routesMobile.ts) : le bouton « retour » du téléphone et un rechargement la retrouvent.

type FiltrePatients = 'tous' | 'ci' | 'bilan' | 'seance';

function hasCI(p: Participant): boolean {
  return getContreIndications(p).actif;
}

// Habillage du 15/12/2026 (demande de Lorenzo) : mêmes briques que l'accueil mobile validé le
// 23/11/2026 (EcranAujourdhui.tsx) : carte blanche à filets, pastilles, avatars de couleur, mêmes
// encres et même vert. L'ordre, les filtres et les données affichées n'ont pas changé.
const ENCRE = 'var(--color-ink)';
const AIDE = 'var(--color-ink-2)';
const VERT_ACTION = '#1A9A7F';
const VERT_TEXTE = '#147A64';
const AVATAR_COLORS = ['#2BB89A', '#1D9E9E', '#7D3C98', '#E67E22', '#C2187A', '#1A7F5A'];
const CARTE: React.CSSProperties = { background: 'white', border: '1px solid #E2EEEE', borderRadius: 20 };
const liste: React.CSSProperties = { ...CARTE, listStyle: 'none', margin: 0, padding: '4px 16px' };
const ligne = (premier: boolean): React.CSSProperties => ({
  display: 'flex', alignItems: 'center', gap: 12, minHeight: 72, padding: '12px 0', cursor: 'pointer',
  borderTop: premier ? 'none' : '1px solid #EEF4F4',
});
const nomStyle: React.CSSProperties = { fontSize: 15, fontWeight: 800, lineHeight: 1.3, color: ENCRE, overflowWrap: 'anywhere' }; // un nom long passe à la ligne
const detailStyle: React.CSSProperties = {
  fontSize: 13, lineHeight: 1.4, color: AIDE, marginTop: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
};

function Avatar({ p, attenue = false }: { p: Participant; attenue?: boolean }) {
  return (
    <span aria-hidden="true" style={{
      width: 46, height: 46, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
      background: attenue ? '#B8C7C7' : AVATAR_COLORS[p.id.charCodeAt(0) % AVATAR_COLORS.length],
      color: 'white', fontSize: 15, fontWeight: 800,
    }}>
      {`${p.prenom[0] ?? ''}${p.nom[0] ?? ''}`.toUpperCase()}
    </span>
  );
}

function ListeVide({ children }: { children: React.ReactNode }) {
  return <div style={{ ...CARTE, color: AIDE, fontSize: 14, textAlign: 'center', padding: '40px 24px' }}>{children}</div>;
}

export function EcranPatients({ vue, onVoirFiche, onChangerVue }: {
  vue: VueBeneficiaires;
  onVoirFiche: (id: string) => void;
  onChangerVue: (vue: VueBeneficiaires) => void;
}) {
  const { participantsActifs: participants, participantsArchives, archiverParticipant, loading } = useParticipants();
  const { seances } = useAgenda();
  const { structures, creerStructure } = useStructures();
  const [q, setQ] = useState('');
  const [filtre, setFiltre] = useState<FiltrePatients>('tous');
  const [reactivation, setReactivation] = useState<string | null>(null);

  // Même geste que la page Archives de l'ordinateur (ArchivesPage.tsx) : rien n'a été supprimé,
  // la personne revient simplement parmi les bénéficiaires actifs.
  async function reactiver(id: string, nomComplet: string) {
    if (reactivation) return;
    setReactivation(id);
    try {
      await archiverParticipant(id, false);
      toast.success(`${nomComplet} est de nouveau parmi les bénéficiaires actifs.`);
    } catch (err) {
      console.error('Erreur désarchivage:', err);
      toast.error('Impossible de réactiver ce bénéficiaire. Réessayez.');
    } finally {
      setReactivation(null);
    }
  }
  // Jour civil à Paris (toISOString, en UTC, changeait de jour une heure trop tôt).
  const today = dateCivileParis();
  // Filtre « Bilan » : la règle de tout Horizon (fréquence réglée sur la fiche, bilan ponctuel ou aucun,
  // bilan déjà planifié, bilan à saisir), comme l'accueil. Il appliquait 90 jours à tout le monde.
  const contextesBilans = useContextesBilans(participants, seances, today);

  const recherche = q.trim().toLowerCase();
  const correspond = (texte: string) => texte.toLowerCase().includes(recherche);

  const filtered = participants
    .filter(p => correspond(`${p.prenom} ${p.nom}`))
    .filter(p => {
      if (filtre === 'ci')     return hasCI(p);
      if (filtre === 'bilan')  return bilanAFaire(p.bilans, today, contextesBilans.get(p.id));
      if (filtre === 'seance') return seances.some(s => s.participantId === p.id && s.date === today && s.statut === 'planifiee');
      return true;
    });
  const archivesFiltres = participantsArchives.filter(p => correspond(`${p.prenom} ${p.nom}`));
  const structuresFiltrees = structures.filter(s => correspond(s.nom));

  const FILTRES: { id: FiltrePatients; label: string; Icone?: TablerIcon }[] = [
    { id: 'tous',   label: 'Tous' },
    { id: 'seance', label: 'Aujourd\'hui', Icone: IconCalendarEvent },
    { id: 'bilan',  label: 'Bilan', Icone: IconClipboardText },
    { id: 'ci',     label: 'Contre-indication', Icone: IconAlertTriangle },
  ];

  const VUES: { id: VueBeneficiaires; label: string; nombre: number }[] = [
    { id: 'actifs',     label: 'Actifs', nombre: participants.length },
    { id: 'archives',   label: 'Archivés', nombre: participantsArchives.length },
    { id: 'structures', label: 'Structures', nombre: structures.length },
  ];

  const titre = vue === 'structures' ? 'Structures partenaires' : vue === 'archives' ? 'Bénéficiaires archivés' : 'Mes bénéficiaires';

  return (
    <div>
      {/* 24 px sous l'encoche : iOS floute ce qui passe juste sous l'heure, le titre était pris dedans. */}
      <div style={{ padding: 'calc(env(safe-area-inset-top, 44px) + 24px) 16px 24px' }}>
        <h1 style={{ fontSize: 26, fontWeight: 800, lineHeight: 1.2, color: ENCRE, margin: '0 0 16px' }}>{titre}</h1>

        {/* Actifs · Archivés · Structures */}
        <div role="tablist" aria-label="Catégorie" style={{ ...CARTE, borderRadius: 16, display: 'flex', padding: 4, marginBottom: 12 }}>
          {VUES.map(v => {
            const choisie = vue === v.id;
            return (
              <button key={v.id} role="tab" aria-selected={choisie} onClick={() => onChangerVue(v.id)} style={{
                flex: '1 1 auto', minHeight: 44, padding: '0 6px', borderRadius: 12, border: 'none', cursor: 'pointer',
                fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap',
                background: choisie ? '#E3F4EF' : 'transparent', color: choisie ? VERT_TEXTE : AIDE,
              }}>
                {v.label} ({v.nombre})
              </button>
            );
          })}
        </div>

        <div style={{ position: 'relative', marginBottom: 12 }}>
          <IconSearch size={19} aria-hidden="true" style={{ position: 'absolute', left: 16, top: '50%', transform: 'translateY(-50%)', color: VERT_ACTION, pointerEvents: 'none' }} />
          {/* 16 px : en dessous, iOS zoome sur la page dès qu'on touche le champ. */}
          <input type="search" placeholder="Rechercher..." aria-label="Rechercher" value={q} onChange={e => setQ(e.target.value)}
            className="focus-visible:ring-2 focus-visible:ring-[#1A9A7F]"
            style={{ ...CARTE, borderRadius: 16, width: '100%', height: 50, padding: '0 14px 0 44px', fontSize: 16, color: ENCRE, outline: 'none', boxSizing: 'border-box', WebkitAppearance: 'none' }} />
        </div>

        {vue === 'actifs' && (
          <div style={{ display: 'flex', gap: 8, overflowX: 'auto', scrollbarWidth: 'none', margin: '0 -16px 16px', padding: '0 16px' }}>
            {FILTRES.map(({ id, label, Icone }) => {
              const choisi = filtre === id;
              return (
                <button key={id} aria-pressed={choisi} onClick={() => setFiltre(id)} style={{
                  flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 6, height: 40, padding: '0 13px', borderRadius: 999,
                  fontSize: 13, fontWeight: 700, cursor: 'pointer', border: `1px solid ${choisi ? VERT_ACTION : '#E2EEEE'}`,
                  background: choisi ? VERT_ACTION : 'white', color: choisi ? 'white' : ENCRE,
                }}>
                  {Icone && <Icone size={16} aria-hidden="true" style={{ color: choisi ? 'white' : VERT_ACTION }} />}{label}
                </button>
              );
            })}
          </div>
        )}

        {vue === 'actifs' && (filtered.length === 0 ? (
          <ListeVide>{loading ? 'Chargement…' : 'Aucun bénéficiaire trouvé'}</ListeVide>
        ) : (
          <ul style={liste}>
            {filtered.map((p, i) => {
              const prochaine = seances.filter(s => s.participantId === p.id && s.date >= today && s.statut === 'planifiee').sort((a, b) => a.date.localeCompare(b.date))[0];
              const contexte = p.contexteClinic || p.pathologie;
              return (
                <li key={p.id} onClick={() => onVoirFiche(p.id)} style={ligne(i === 0)}>
                  <Avatar p={p} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={nomStyle}>{p.prenom} {p.nom}</span>
                      {hasCI(p) && (
                        <span role="img" aria-label="Contre-indications actives" title="Contre-indications actives" style={{ display: 'inline-flex', flexShrink: 0, color: '#8A5300' }}>
                          <IconAlertTriangle size={16} aria-hidden="true" />
                        </span>
                      )}
                    </div>
                    <div style={detailStyle}>{libelleAge(p.dateNaissance)}{contexte ? ` · ${contexte}` : ''}</div>
                  </div>
                  {prochaine && (
                    <span aria-label={`Prochaine séance le ${formatDateCourt(prochaine.date)}`} style={{ flexShrink: 0 }}>
                      <Pastille ton={prochaine.date === today ? 'plein' : 'vert'}>{prochaine.date === today ? 'Aujourd\'hui' : formatDateCourt(prochaine.date)}</Pastille>
                    </span>
                  )}
                  <IconChevronRight size={18} aria-hidden="true" style={{ color: 'var(--color-ink-3)', flexShrink: 0, marginLeft: -4, marginRight: -4 }} />
                </li>
              );
            })}
          </ul>
        ))}

        {/* Archivés : leur fiche porte « Désarchiver » ; rien n'est supprimé (même liste que /archives). */}
        {vue === 'archives' && (archivesFiltres.length === 0 ? (
          <ListeVide>{loading ? 'Chargement…' : participantsArchives.length === 0 ? 'Aucun bénéficiaire archivé' : 'Aucun bénéficiaire trouvé'}</ListeVide>
        ) : (
          <ul style={liste}>
            {archivesFiltres.map((p, i) => (
              <li key={p.id} onClick={() => onVoirFiche(p.id)} style={ligne(i === 0)}>
                <Avatar p={p} attenue />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={nomStyle}>{p.prenom} {p.nom}</div>
                  <div style={detailStyle}>
                    {libelleAge(p.dateNaissance)}{p.dateArchivage ? ` · archivé le ${formatDateCourt(p.dateArchivage.slice(0, 10))}` : ''}
                  </div>
                </div>
                <button type="button" disabled={reactivation === p.id}
                  onClick={e => { e.stopPropagation(); void reactiver(p.id, `${p.prenom} ${p.nom}`); }}
                  aria-label={`Désarchiver / Réactiver ${p.prenom} ${p.nom}`}
                  style={{ flexShrink: 0, height: 44, padding: '0 12px', borderRadius: 12, border: 'none', background: '#E6F5F1', color: VERT_TEXTE, fontSize: 13, fontWeight: 700, cursor: 'pointer', opacity: reactivation === p.id ? 0.6 : 1 }}>
                  {reactivation === p.id ? 'Réactivation…' : 'Réactiver'}
                </button>
              </li>
            ))}
          </ul>
        ))}

        {vue === 'structures' && (
          <VueStructures structures={structuresFiltrees} aucuneStructure={structures.length === 0} creerStructure={creerStructure}
            rattachesDe={id => [...participants, ...participantsArchives].filter(p => p.structureId === id)} seances={seances} />
        )}
      </div>

    </div>
  );
}

// Structures : mêmes cartes et même création que la page Structures de l'ordinateur. Composant à part
// pour ne charger les cours collectifs (dernière séance d'une structure) que sur cette vue.
function VueStructures({ structures, aucuneStructure, creerStructure, rattachesDe, seances }: {
  structures: Structure[];
  aucuneStructure: boolean;
  creerStructure: ReturnType<typeof useStructures>['creerStructure'];
  rattachesDe: (structureId: string) => Participant[];
  seances: Seance[];
}) {
  const navigate = useNavigate();
  const { coursCollectifs } = useCoursCollectifs();
  const [creation, setCreation] = useState(false);
  return (
    <>
      <button onClick={() => setCreation(true)} style={{
        width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
        minHeight: 48, padding: '0 16px', margin: '0 0 12px', background: VERT_ACTION, color: 'white',
        border: 'none', borderRadius: 12, fontSize: 15, fontWeight: 800, cursor: 'pointer',
      }}>
        <IconPlus size={18} aria-hidden="true" /> Créer une structure
      </button>
      {structures.length === 0 && (
        <ListeVide>{aucuneStructure ? 'Aucune structure pour l\'instant' : 'Aucune structure trouvée'}</ListeVide>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {structures.map(s => {
          const rattaches = rattachesDe(s.id);
          return (
            <CarteStructure
              key={s.id}
              structure={s}
              nbPatients={rattaches.filter(p => !p.archive).length}
              derniereSeance={derniereSeanceStructure(s.id, new Set(rattaches.map(p => p.id)), seances, coursCollectifs ?? [])}
            />
          );
        })}
      </div>
      {creation && (
        <ModalCreationStructure
          onClose={() => setCreation(false)}
          onCreer={async (data) => {
            const s = await creerStructure(data);
            if (s) {
              toast.success(`Structure "${s.nom}" créée !`);
              navigate(`/structures/${s.id}`, { state: { structure: s } });
            } else {
              toast.error('Erreur lors de la création de la structure');
            }
          }}
        />
      )}
    </>
  );
}
