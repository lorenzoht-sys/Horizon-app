// Contrats à renouveler : ceux qui finissent bientôt ET ceux qui viennent de finir.
//
// Pourquoi (audit du 2026-12-01) : depuis que le statut suit les dates (migration 20261201120000), un
// contrat échu passe « terminé » le lendemain de sa fin. L'ancienne alerte ne regardait que les contrats
// « actifs » finissant dans 0 à 14 jours : un contrat échu disparaissait de l'accueil sans que personne
// n'ait décidé de la suite, et le bénéficiaire restait sans contrat en cours. Il reste signalé 30 jours,
// tant qu'aucun autre contrat (en cours, à venir ou suspendu) ne prend le relais.
//
// Les contrats à durée indéterminée en sont exclus : ils se prolongent seuls (renouvellementContrats.ts).

import type { Contrat } from '../types';

const JOURS_AVANT_FIN = 14;
const JOURS_APRES_FIN = 30;

type ContratARenouveler = Contrat & {
  /** Positif : jours avant la fin (0 = finit aujourd'hui) ; négatif : jours depuis la fin. */
  joursRestants: number;
};

/** Écart en jours civils entre deux dates AAAA-MM-JJ (b − a), sans effet de fuseau ni d'heure d'été. */
function ecartJours(a: string, b: string): number {
  return Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 86_400_000);
}

export function contratsARenouveler(contrats: readonly Contrat[], jour: string): ContratARenouveler[] {
  const relais = new Set(
    contrats.filter(c => c.statut === 'actif' || c.statut === 'a_venir' || c.statut === 'suspendu').map(c => c.participantId),
  );
  const resultat: ContratARenouveler[] = [];
  for (const c of contrats) {
    if (c.dureeIndeterminee) continue;
    const joursRestants = ecartJours(jour, c.dateFin);
    // La suite est déjà prévue : un autre contrat va plus loin (retour de Pierre, 21/12/2026).
    const suitePrevue = contrats.some(a => a.id !== c.id && a.participantId === c.participantId
      && (a.statut === 'actif' || a.statut === 'a_venir') && (a.dureeIndeterminee || a.dateFin > c.dateFin));
    const finitBientot = c.statut === 'actif' && joursRestants >= 0 && joursRestants <= JOURS_AVANT_FIN && !suitePrevue;
    const vientDeFinir = c.statut === 'termine' && joursRestants < 0 && joursRestants >= -JOURS_APRES_FIN && !relais.has(c.participantId);
    if (finitBientot || vientDeFinir) resultat.push({ ...c, joursRestants });
  }
  // Un seul signalement par bénéficiaire : le contrat dont la fin est la plus récente.
  const parBeneficiaire = new Map<string, ContratARenouveler>();
  for (const r of resultat) {
    const deja = parBeneficiaire.get(r.participantId);
    if (!deja || r.dateFin > deja.dateFin) parBeneficiaire.set(r.participantId, r);
  }
  return [...parBeneficiaire.values()].sort((a, b) => a.joursRestants - b.joursRestants);
}

/** « se termine aujourd'hui », « dans 3 jours », « terminé hier », « terminé depuis 12 jours ». */
export function libelleEcheanceContrat(joursRestants: number): string {
  if (joursRestants === 0) return 'se termine aujourd’hui';
  if (joursRestants > 0) return `dans ${joursRestants} jour${joursRestants > 1 ? 's' : ''}`;
  if (joursRestants === -1) return 'terminé hier';
  return `terminé depuis ${-joursRestants} jours`;
}
