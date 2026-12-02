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
import CarteStructure from '../../../components/structures/CarteStructure';
import ModalCreationStructure from '../../../components/structures/ModalCreationStructure';
import { C, card, formatDateCourt } from './communs';
import { IconChevronRight, IconPlus } from '@tabler/icons-react';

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

function Avatar({ p, attenue = false }: { p: Participant; attenue?: boolean }) {
  return (
    <div style={{ width: 42, height: 42, borderRadius: '50%', background: attenue ? '#B8C7C7' : C.primary, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 700, color: 'white', flexShrink: 0 }}>
      {p.prenom[0]}{p.nom[0]}
    </div>
  );
}

export function EcranPatients({ vue, onVoirFiche, onChangerVue }: {
  vue: VueBeneficiaires;
  onVoirFiche: (id: string) => void;
  onChangerVue: (vue: VueBeneficiaires) => void;
}) {
  const { participantsActifs: participants, participantsArchives, archiverParticipant } = useParticipants();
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

  const FILTRES: { id: FiltrePatients; label: string }[] = [
    { id: 'tous',   label: 'Tous' },
    { id: 'ci',     label: '⚠️ CI' },
    { id: 'bilan',  label: '📊 Bilan' },
    { id: 'seance', label: '📅 Aujourd\'hui' },
  ];

  const VUES: { id: VueBeneficiaires; label: string }[] = [
    { id: 'actifs',     label: `Actifs (${participants.length})` },
    { id: 'archives',   label: `Archivés (${participantsArchives.length})` },
    { id: 'structures', label: `Structures (${structures.length})` },
  ];

  const titre = vue === 'structures' ? 'Structures partenaires' : vue === 'archives' ? 'Bénéficiaires archivés' : 'Mes bénéficiaires';

  return (
    <div>
      <div style={{ background: 'white', paddingTop: 'calc(env(safe-area-inset-top, 44px) + 12px)', paddingLeft: 16, paddingRight: 16, paddingBottom: 12, borderBottom: `1px solid ${C.border}`, position: 'sticky', top: 0, zIndex: 10 }}>
        <div style={{ fontSize: 18, fontWeight: 700, color: C.text, marginBottom: 10 }}>{titre}</div>

        {/* Actifs · Archivés · Structures */}
        <div role="tablist" aria-label="Catégorie" style={{ display: 'flex', background: C.bg, borderRadius: 10, padding: 3, marginBottom: 10 }}>
          {VUES.map(v => (
            <button key={v.id} role="tab" aria-selected={vue === v.id} onClick={() => onChangerVue(v.id)} style={{
              flex: 1, padding: '7px 4px', borderRadius: 8, border: 'none', cursor: 'pointer',
              fontSize: 12, fontWeight: vue === v.id ? 700 : 500, whiteSpace: 'nowrap',
              background: vue === v.id ? 'white' : 'transparent',
              color: vue === v.id ? C.text : 'var(--color-ink-2)',
              boxShadow: vue === v.id ? '0 1px 3px rgba(13,43,43,0.12)' : 'none',
            }}>{v.label}</button>
          ))}
        </div>

        <input type="search" placeholder="Rechercher..." value={q} onChange={e => setQ(e.target.value)}
          style={{ width: '100%', padding: '10px 14px', border: `1px solid ${C.border}`, borderRadius: 10, fontSize: 14, background: C.bg, outline: 'none', boxSizing: 'border-box', marginBottom: vue === 'actifs' ? 10 : 0 }} />
        {vue === 'actifs' && (
          <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 2 }}>
            {FILTRES.map(f => (
              <button key={f.id} onClick={() => setFiltre(f.id)} style={{
                flexShrink: 0, padding: '5px 12px', borderRadius: 20, fontSize: 12, fontWeight: 600, cursor: 'pointer', border: 'none',
                background: filtre === f.id ? C.primary : C.bg,
                color: filtre === f.id ? 'white' : 'var(--color-ink-2)',
              }}>{f.label}</button>
            ))}
          </div>
        )}
      </div>

      <div style={{ padding: '8px 16px' }}>
        {vue === 'actifs' && (
          <>
            {filtered.length === 0 && (
              <div style={{ color: C.muted, textAlign: 'center', padding: 30 }}>Aucun bénéficiaire trouvé</div>
            )}
            {filtered.map(p => {
              const prochaine = seances.filter(s => s.participantId === p.id && s.date >= today && s.statut === 'planifiee').sort((a, b) => a.date.localeCompare(b.date))[0];
              const ci = hasCI(p);
              return (
                <div key={p.id} onClick={() => onVoirFiche(p.id)} style={{ ...card, display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer', position: 'relative' }}>
                  <Avatar p={p} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 600, color: C.text, display: 'flex', alignItems: 'center', gap: 6 }}>
                      {p.prenom} {p.nom}
                      {ci && <span style={{ fontSize: 13 }} title="Contre-indications actives">⚠️</span>}
                    </div>
                    <div style={{ fontSize: 12, color: C.muted, marginTop: 1 }}>
                      {libelleAge(p.dateNaissance)}{prochaine ? ` · ${formatDateCourt(prochaine.date)}` : ''}
                    </div>
                    {(p.contexteClinic || p.pathologie) && (
                      <div style={{ fontSize: 11, color: 'var(--color-ink-2)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {p.contexteClinic || p.pathologie}
                      </div>
                    )}
                  </div>
                  <IconChevronRight size={18} style={{ color: '#D0DCDC' }} />
                </div>
              );
            })}
          </>
        )}

        {/* Archivés : leur fiche porte « Désarchiver » ; rien n'est supprimé (même liste que /archives). */}
        {vue === 'archives' && (
          <>
            {archivesFiltres.length === 0 && (
              <div style={{ color: C.muted, textAlign: 'center', padding: 30 }}>
                {participantsArchives.length === 0 ? 'Aucun bénéficiaire archivé' : 'Aucun bénéficiaire trouvé'}
              </div>
            )}
            {archivesFiltres.map(p => (
              <div key={p.id} onClick={() => onVoirFiche(p.id)} style={{ ...card, display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer' }}>
                <Avatar p={p} attenue />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 600, color: C.text }}>{p.prenom} {p.nom}</div>
                  <div style={{ fontSize: 12, color: C.muted, marginTop: 1 }}>
                    {libelleAge(p.dateNaissance)}{p.dateArchivage ? ` · archivé le ${formatDateCourt(p.dateArchivage.slice(0, 10))}` : ''}
                  </div>
                </div>
                <button type="button" disabled={reactivation === p.id}
                  onClick={e => { e.stopPropagation(); void reactiver(p.id, `${p.prenom} ${p.nom}`); }}
                  aria-label={`Désarchiver / Réactiver ${p.prenom} ${p.nom}`}
                  style={{ flexShrink: 0, padding: '6px 10px', borderRadius: 8, border: `1px solid ${C.primary}55`, background: 'white', color: C.primary, fontSize: 12, fontWeight: 600, cursor: 'pointer', opacity: reactivation === p.id ? 0.6 : 1 }}>
                  {reactivation === p.id ? 'Réactivation…' : 'Réactiver'}
                </button>
              </div>
            ))}
          </>
        )}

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
        padding: '11px 16px', margin: '4px 0 12px', background: C.primary, color: 'white',
        border: 'none', borderRadius: 12, fontSize: 14, fontWeight: 700, cursor: 'pointer',
      }}>
        <IconPlus size={18} aria-hidden="true" /> Créer une structure
      </button>
      {structures.length === 0 && (
        <div style={{ color: C.muted, textAlign: 'center', padding: 30 }}>
          {aucuneStructure ? 'Aucune structure pour l\'instant' : 'Aucune structure trouvée'}
        </div>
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
