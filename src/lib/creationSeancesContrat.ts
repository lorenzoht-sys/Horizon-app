import type { Contrat, Participant, Seance } from '../types';
import { ChevauchementError } from '../utils/horaires';
import type { SeanceGeneree } from './rythmeContrat';

type CreerSeances = (data: Omit<Seance, 'id'>[], options?: { ignorerChevauchements?: boolean }) => Promise<Seance[]>;

/** « normal » s'arrête et compte les conflits ; les deux autres traduisent le choix du praticien. */
export type ModeConflits = 'normal' | 'ignorer' | 'sans_conflits';

/** Place dans l'agenda des séances calculées pour un contrat (prolongation, séances manquantes). */
export async function creerSeancesDuContrat(params: {
  contrat: Pick<Contrat, 'id' | 'participantId'>;
  participant: Participant | undefined;
  seances: readonly SeanceGeneree[];
  mode: ModeConflits;
  creerSeances: CreerSeances;
}): Promise<{ creees: number } | { conflits: number }> {
  const { contrat, participant, seances, mode, creerSeances } = params;
  const adresse = participant
    ? [participant.adresseRue, participant.adresseCodePostal, participant.adresseVille].filter(Boolean).join(', ')
    : '';
  const coordonnees = participant?.coordonnees ? { lat: participant.coordonnees.lat, lng: participant.coordonnees.lng } : undefined;
  const aCreer: Omit<Seance, 'id'>[] = seances.map(s => ({
    participantId: contrat.participantId, contratId: contrat.id, date: s.date,
    heureDebut: s.heureDebut, heureFin: s.heureFin, dureeMinutes: s.dureeMinutes,
    type: 'seance' as const, statut: 'planifiee' as const, adresse, coordonnees,
  }));
  if (aCreer.length === 0) return { creees: 0 };
  try {
    return { creees: (await creerSeances(aCreer, { ignorerChevauchements: mode === 'ignorer' })).length };
  } catch (err) {
    if (!(err instanceof ChevauchementError)) throw err;
    if (mode !== 'sans_conflits') return { conflits: err.conflits.length };
    const enConflit = new Set(err.conflits.map(c => c.creneau.date));
    const libres = aCreer.filter(s => !enConflit.has(s.date));
    return { creees: libres.length > 0 ? (await creerSeances(libres)).length : 0 };
  }
}
