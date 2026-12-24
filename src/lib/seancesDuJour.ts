// Séances à faire aujourd'hui dans l'espace bénéficiaire (24/12/2026). La même séance peut être prévue deux fois, et
// refaite librement : le « passage » (1, 2…) dit laquelle. Le serveur n'accepte qu'une ligne par passage, ce qui
// protège d'un double envoi sans interdire de refaire.

export type EtatSeance = 'faite' | 'non_realisee';
export type EtatsDuJour = Readonly<Record<string, EtatSeance>>;

/** Même borne que la contrainte seances_patient_passage_valide. */
const PASSAGES_MAX = 10;

export const clePassage = (seanceId: string, passage: number): string => `${seanceId}:${passage}`;

/** États enregistrés ce jour-là, par séance et passage. */
export function etatsDuJour(historique: readonly { seanceId: string; dateSeance: string; statut: string; passage?: number }[], jour: string): EtatsDuJour {
  return Object.fromEntries(historique
    .filter(h => h.dateSeance.slice(0, 10) === jour)
    .map(h => [clePassage(h.seanceId, h.passage ?? 1), h.statut === 'non_realisee' ? 'non_realisee' : 'faite']));
}

/** Passage à envoyer pour faire cette séance maintenant : le premier qui n'est pas déjà fait. null au-delà du maximum. */
export function passageSuivant(seanceId: string, etats: EtatsDuJour): number | null {
  for (let p = 1; p <= PASSAGES_MAX; p++) if (etats[clePassage(seanceId, p)] !== 'faite') return p;
  return null;
}

export interface CarteDuJour<S> {
  seance: S;
  passage: number;
  /** Nombre de fois prévues aujourd'hui. */
  prevues: number;
  etat: EtatSeance | null;
  /** Sur la dernière carte d'une séance : passage à envoyer pour la refaire, null si c'est impossible. */
  refaire: number | null;
  nbFaites: number;
}

export function cartesDuJour<S extends { id: string }>(prevues: readonly S[], etats: EtatsDuJour): CarteDuJour<S>[] {
  return prevues.map((seance, i) => {
    const passage = prevues.slice(0, i + 1).filter(s => s.id === seance.id).length;
    const total = prevues.filter(s => s.id === seance.id).length;
    const faits = Array.from({ length: PASSAGES_MAX }, (_, k) => k + 1).filter(p => etats[clePassage(seance.id, p)] === 'faite');
    const etat = etats[clePassage(seance.id, passage)] ?? null;
    const suivant = Math.max(total, ...faits) + 1;
    return {
      seance, passage, prevues: total, etat, nbFaites: faits.length,
      refaire: etat === 'faite' && passage === total && suivant <= PASSAGES_MAX ? suivant : null,
    };
  });
}
