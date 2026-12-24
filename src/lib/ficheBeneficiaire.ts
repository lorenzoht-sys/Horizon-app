// Calculs de la fiche bénéficiaire (ParticipantProfile.tsx), sortis de la page
// lors de son découpage (lots Q-11 / Q-71, 2026-12) pour être testés sans
// rendu. Les règles sont reprises telles quelles : toute évolution se fait ici.
import { reglagesExercice } from './reglagesExercice';
import type { JourProgramme, Participant, ProgrammeV2, Seance } from '../types';
import { JOURS_PROGRAMME } from '../types';

type OngletFiche = 'bilans' | 'contrats' | 'cours' | 'assiduite' | 'documents' | 'rappels';

const ONGLETS_FICHE: OngletFiche[] = ['bilans', 'contrats', 'cours', 'assiduite', 'documents', 'rappels'];

/** Onglet ouvert à l'arrivée : `?onglet=` s'il est connu (accès direct depuis le contrôle de la facturation, 2026-11-19), sinon l'historique des bilans. */
export function ongletFicheInitial(demande: string | null): OngletFiche {
  return ONGLETS_FICHE.includes(demande as OngletFiche) ? demande as OngletFiche : 'bilans';
}

/** Recueil du consentement RGPD, en clair. */
export const METHODE_LABEL: Record<string, string> = {
  oral_note: 'oral noté', ecrit: 'écrit', numerique: 'numérique', declare_import: "déclaré à l'import",
};

/** Vues de la fiche sur téléphone (15/12/2026). */
export type VueFiche = 'resume' | 'sante' | 'bilans' | 'suivi';

/** Vue ouverte à l'arrivée sur téléphone : les liens `?onglet=` existants (contrôle de la facturation) y mènent aussi. */
export function vueFicheInitiale(demande: string | null): VueFiche {
  if (!ONGLETS_FICHE.includes(demande as OngletFiche)) return 'resume';
  return demande === 'bilans' ? 'bilans' : 'suivi';
}

/** Lien Google Maps vers l'adresse, ou null si la rue ou la ville manque. */
export function lienItineraire(p: Pick<Participant, 'adresseRue' | 'adresseCodePostal' | 'adresseVille'>): string | null {
  if (!p.adresseRue?.trim() || !p.adresseVille?.trim()) return null;
  const ville = [p.adresseCodePostal, p.adresseVille].filter(Boolean).join(' ');
  return `https://maps.google.com/?q=${encodeURIComponent(`${p.adresseRue}, ${ville}`)}`;
}

// Téléphone : mêmes couleurs que l'accueil et « Mes bénéficiaires », pour qu'une personne garde la
// sienne en passant de la liste à sa fiche.
const AVATAR_COLORS_MOBILE = ['#2BB89A', '#1D9E9E', '#7D3C98', '#E67E22', '#C2187A', '#1A7F5A'];

export function couleurAvatarMobile(id: string): string {
  return AVATAR_COLORS_MOBILE[id.charCodeAt(0) % AVATAR_COLORS_MOBILE.length];
}

const AVATAR_COLORS = ['#1A5F9E', 'var(--color-teal)', '#8B5CF6', '#F59E0B', '#EF4444', '#EC4899'];

export function couleurAvatar(id: string): string {
  return AVATAR_COLORS[id.charCodeAt(0) % AVATAR_COLORS.length];
}

/** IMC arrondi au dixième, ou null s'il manque la taille (cm) ou le poids (kg). */
export function calculerImc(taille: number | undefined, poids: number | undefined): number | null {
  return taille && poids
    ? Math.round((poids / ((taille / 100) ** 2)) * 10) / 10 : null;
}

/** Prochaine séance planifiée du bénéficiaire, à partir d'aujourd'hui (date AAAA-MM-JJ). */
export function prochaineSeanceDe<S extends Pick<Seance, 'participantId' | 'statut' | 'date'>>(
  seances: readonly S[], participantId: string, today: string,
): S | null {
  return seances
    .filter(s => s.participantId === participantId && s.statut === 'planifiee' && s.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date))[0] ?? null;
}

export function formatDateLongue(date: string): string {
  return new Date(date + 'T12:00').toLocaleDateString('fr-FR', {
    day: 'numeric', month: 'long', year: 'numeric',
  });
}

interface ExerciceAffiche {
  id: string; nom: string; series?: number; repetitions?: number;
  dureeSecondes?: number; charge?: string; recuperationSecondes?: number; notes?: string; seanceNom?: string;
}

/**
 * Programmes que le bénéficiaire voit dans son espace : tous les actifs, pas seulement le dernier (23/12/2026). La
 * fiche, le dossier PDF, le compte rendu et l'assistant n'en lisaient qu'un, alors que l'espace les montrait tous.
 */
export const programmesEnCours = (programmes: readonly ProgrammeV2[]): ProgrammeV2[] => programmes.filter(p => p.actif);

export const JOUR_COURT: Record<JourProgramme, string> = {
  lundi: 'Lun', mardi: 'Mar', mercredi: 'Mer', jeudi: 'Jeu', vendredi: 'Ven', samedi: 'Sam', dimanche: 'Dim',
};

/** « Lun · Mer · Ven », ou « Aucun jour prévu ». */
export function joursDuProgramme(programme: Pick<ProgrammeV2, 'planning'>): string {
  const jours = new Set(programme.planning.map(p => p.jour));
  return JOURS_PROGRAMME.filter(j => jours.has(j)).map(j => JOUR_COURT[j]).join(' · ') || 'Aucun jour prévu';
}

/** Exercices du programme, séances et exercices dans l'ordre. */
export function exercicesAffichesProgramme(programme: ProgrammeV2): ExerciceAffiche[] {
  return [...programme.seances]
    .sort((a, b) => a.ordre - b.ordre)
    .flatMap(s => [...s.exercices]
      .sort((a, b) => a.ordre - b.ordre)
      .map(e => ({
        id: e.id,
        nom: e.nom,
        series: e.series,
        repetitions: e.repetitions,
        dureeSecondes: e.dureeSecondes,
        charge: e.charge,
        recuperationSecondes: e.recuperationSecondes,
        notes: e.description || e.conseilSecurite || undefined,
        // Affiché seulement s'il y a plusieurs séances (« Séance A », « Séance B »).
        seanceNom: programme.seances.length > 1 ? s.nom : undefined,
      })));
}

/** « 3 × 10 », « 3 × 30s » ou « 30s » ; chaîne vide si rien à afficher. */
export function detailExercice(ex: Pick<ExerciceAffiche, 'series' | 'repetitions' | 'dureeSecondes' | 'charge' | 'recuperationSecondes'>): string {
  return [
    ex.series != null && ex.repetitions != null ? `${ex.series} × ${ex.repetitions}` : null,
    ex.series != null && ex.repetitions == null && ex.dureeSecondes != null ? `${ex.series} × ${ex.dureeSecondes}s` : null,
    ex.series == null && ex.dureeSecondes != null ? `${ex.dureeSecondes}s` : null,
    ...reglagesExercice(ex),
  ].filter(Boolean).join(' · ');
}

/** Part (0 à 100, arrondie) de l'objectif de séances autonomes atteinte. */
export function pourcentageObjectif(nb: number, objectif: number): number {
  return Math.min(100, Math.round((nb / objectif) * 100));
}
