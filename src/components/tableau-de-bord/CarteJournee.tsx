import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import type { CoursCollectif, Participant, Seance } from '../../types';
import { LABEL_TYPE } from '../../lib/agendaCommun';
import { Carte, Pastille, type TonPastille } from '../ui/Carte';

// « Aujourd'hui » : la journée dans l'ordre, avec l'état de chaque rendez-vous en toutes lettres.

type Etat = 'realisee' | 'en_cours' | 'a_confirmer' | 'prochaine' | 'a_venir';

const PASTILLE: Record<Etat, { libelle: string; ton: TonPastille; point: string }> = {
  realisee:    { libelle: 'Réalisée',    ton: 'vert',   point: '#2BB89A' },
  en_cours:    { libelle: 'En cours',    ton: 'plein',  point: '#1A9A7F' },
  a_confirmer: { libelle: 'À confirmer', ton: 'orange', point: '#F0A429' },
  prochaine:   { libelle: 'Prochaine',   ton: 'plein',  point: '#1A9A7F' },
  a_venir:     { libelle: 'À venir',     ton: 'neutre', point: '#C9D3DC' },
};

/** Rendez-vous de la journée : une séance individuelle ou un cours collectif. */
interface Ligne { id: string; heure: string; nom: string; detail: string; lien: string; etat: Etat }

function etatDuCours(c: CoursCollectif, maintenant: string): Etat {
  if (c.statut === 'realise') return 'realisee';
  const minutes = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
  const debut = minutes(c.heureDebut);
  if (debut + c.dureeMinutes <= minutes(maintenant)) return 'a_confirmer';
  return debut <= minutes(maintenant) ? 'en_cours' : 'a_venir';
}

function etatDe(s: Seance, maintenant: string, prochaineId: string | null): Etat {
  if (s.statut === 'realisee') return 'realisee';
  if (s.heureFin.slice(0, 5) <= maintenant) return 'a_confirmer';
  if (s.heureDebut.slice(0, 5) <= maintenant) return 'en_cours';
  return s.id === prochaineId ? 'prochaine' : 'a_venir';
}

export function CarteJournee({ seances, cours, nbInscrits, participants, maintenant, prochaineId }: {
  /** Séances du jour, non annulées, triées par heure. */
  seances: Seance[];
  /** Cours collectifs du jour, non annulés. */
  cours: CoursCollectif[];
  nbInscrits: (coursId: string) => number;
  participants: Participant[];
  maintenant: string;
  prochaineId: string | null;
}) {
  const lignes: Ligne[] = [
    ...seances.map(s => {
      const p = participants.find(x => x.id === s.participantId);
      return {
        id: s.id, heure: s.heureDebut.slice(0, 5), nom: p ? `${p.prenom} ${p.nom}` : 'Bénéficiaire',
        detail: [LABEL_TYPE[s.type], p?.adresseVille].filter(Boolean).join(' · '),
        lien: p ? `/participant/${p.id}` : '/agenda-v2', etat: etatDe(s, maintenant, prochaineId),
      };
    }),
    ...cours.map(c => ({
      id: c.id, heure: c.heureDebut.slice(0, 5), nom: c.titre,
      detail: `Cours collectif · ${nbInscrits(c.id)} inscrit${nbInscrits(c.id) > 1 ? 's' : ''}`,
      lien: '/agenda-v2', etat: etatDuCours(c, maintenant),
    })),
  ].sort((a, b) => a.heure.localeCompare(b.heure));
  const faites = lignes.filter(l => l.etat === 'realisee').length;
  return (
    <Carte
      id="titre-journee"
      titre="Aujourd’hui"
      badge={lignes.length > 0 ? <span className="text-sm font-semibold" style={{ color: 'var(--color-ink-2)' }}>· {lignes.length} rendez-vous, {faites} fait{faites > 1 ? 's' : ''}</span> : undefined}
      action={<Link to="/agenda-v2" className="text-[13px] font-bold text-primary-dark hover:underline flex items-center gap-0.5 whitespace-nowrap">Ouvrir l’agenda <ChevronRight size={14} aria-hidden="true" /></Link>}
    >
      {lignes.length === 0 ? (
        <p className="m-0 py-6 text-sm text-center" style={{ color: '#3D4C5A' }}>
          Aucun rendez-vous aujourd’hui : un bon moment pour préparer les bilans de la semaine.
        </p>
      ) : (
        <ol className="list-none m-0 p-0">
          {lignes.map(({ id, heure, nom, detail, lien, etat }, i) => {
            const pastille = PASTILLE[etat];
            return (
              <li key={id} style={{ borderTop: i === 0 ? 'none' : '1px solid #EEF4F4' }}>
                <Link to={lien} className="grid items-center gap-3 py-2.5 rounded-lg hover:bg-gray-50 -mx-1 px-1"
                  style={{ gridTemplateColumns: '52px 14px minmax(0,1fr) auto' }}>
                  <span className="font-extrabold text-sm" style={{ color: etat === 'prochaine' ? '#1A9A7F' : etat === 'a_venir' ? 'var(--color-ink)' : 'var(--color-ink-2)' }}>
                    {heure}
                  </span>
                  <span className="w-2.5 h-2.5 rounded-full" style={{ background: pastille.point, boxShadow: `0 0 0 3px ${pastille.point}22` }} aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block text-sm font-bold truncate" style={{ color: 'var(--color-ink)' }}>{nom}</span>
                    <span className="block text-xs truncate" style={{ color: 'var(--color-ink-2)' }}>{detail}</span>
                  </span>
                  <Pastille ton={pastille.ton}>{pastille.libelle}</Pastille>
                </Link>
              </li>
            );
          })}
        </ol>
      )}
    </Carte>
  );
}
