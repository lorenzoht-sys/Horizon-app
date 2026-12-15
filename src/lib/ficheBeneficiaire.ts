// Calculs de la fiche bénéficiaire (ParticipantProfile.tsx), sortis de la page
// lors de son découpage (lots Q-11 / Q-71, 2026-12) pour être testés sans
// rendu. Les règles sont reprises telles quelles : toute évolution se fait ici.
import type { ExerciceProgramme, Participant, ProgrammeV2, Seance } from '../types';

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
  dureeSecondes?: number; notes?: string; seanceNom?: string;
}

// Programme affiché sur la fiche : programmeActif (useProgramme, V1) lit une colonne
// JSON `exercices` sur la table `programmes`, laissée VIDE par toute création récente
// (useProgrammeV2.createProgramme insère `exercices: []` — les exercices vivent dans
// programme_seances/programme_exercices depuis la V2, seul chemin de création restant
// dans ProgrammePage.tsx). Résultat avant ce chantier : la carte de la fiche n'affichait
// ni compte ni liste d'exercices pour tout programme créé aujourd'hui — pas seulement
// "limité à 4", comme le diagnostic initial du chantier le supposait (vérifié en lisant
// useProgramme.ts, useProgrammeV2.ts et dbToProgramme, lib/mappers.ts).
// titre/dateCreation/objectif restent lisibles via programmeActif (V1) même pour une
// ligne V2 : createProgramme (V2) les écrit aussi sur les colonnes historiques
// (titre/date_creation/objectif — "backward compat", useProgrammeV2.ts) pour ne pas
// casser la carte. Seuls exercices/count doivent donc être re-sourcés depuis V2.
export function exercicesAffichesProgramme(
  activeProgV2: ProgrammeV2 | null,
  exercicesV1: readonly Pick<ExerciceProgramme, 'exerciceId' | 'series' | 'repetitions' | 'dureeSecondes' | 'notePersonnalisee'>[],
): ExerciceAffiche[] {
  return activeProgV2
    ? [...activeProgV2.seances]
        .sort((a, b) => a.ordre - b.ordre)
        .flatMap(s => [...s.exercices]
          .sort((a, b) => a.ordre - b.ordre)
          .map(e => ({
            id: e.id,
            nom: e.nom,
            series: e.series,
            repetitions: e.repetitions,
            dureeSecondes: e.dureeSecondes,
            notes: e.description || e.conseilSecurite || undefined,
            // Regroupement affiché seulement si le programme a plusieurs
            // séances distinctes (ex. "Séance A" / "Séance B") — inutile de
            // le répéter s'il n'y en a qu'une.
            seanceNom: activeProgV2.seances.length > 1 ? s.nom : undefined,
          })))
    // Repli V1 : programme légacy jamais migré vers V2 (plus créé par l'UI
    // actuelle, voir commentaire ci-dessus) — exerciceId brut faute de
    // catalogue chargé ici, comportement inchangé par rapport à avant.
    : exercicesV1.map(e => ({
        id: e.exerciceId,
        nom: e.exerciceId.replace(/-/g, ' '),
        series: e.series,
        repetitions: e.repetitions,
        dureeSecondes: e.dureeSecondes,
        notes: e.notePersonnalisee,
      }));
}

/** « 3 × 10 », « 3 × 30s » ou « 30s » ; chaîne vide si rien à afficher. */
export function detailExercice(ex: Pick<ExerciceAffiche, 'series' | 'repetitions' | 'dureeSecondes'>): string {
  return [
    ex.series != null && ex.repetitions != null ? `${ex.series} × ${ex.repetitions}` : null,
    ex.series != null && ex.repetitions == null && ex.dureeSecondes != null ? `${ex.series} × ${ex.dureeSecondes}s` : null,
    ex.series == null && ex.dureeSecondes != null ? `${ex.dureeSecondes}s` : null,
  ].filter(Boolean).join(' · ');
}

/** Part (0 à 100, arrondie) de l'objectif de séances autonomes atteinte. */
export function pourcentageObjectif(nb: number, objectif: number): number {
  return Math.min(100, Math.round((nb / objectif) * 100));
}
