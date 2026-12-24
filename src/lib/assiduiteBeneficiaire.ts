// Onglet « Assiduité » de la fiche bénéficiaire : taux de réalisation, alertes
// « à surveiller » et courbe des ressentis. Sorti de ParticipantProfile.tsx lors
// de son découpage (lots Q-11 / Q-71, 2026-12), règles inchangées.
// Chargement des données : voir lib/suiviBeneficiaire.ts.
import type { RetourSeance, SeancePatientStat } from './suiviBeneficiaire';
import { seanceFaite } from './raisonsPatient';
import { douleurDeLaSeance, type DouleurSignalee } from './douleurSignalee';

// Libellés Borg RPE simplifié (valeurs utilisées : 2/4/6/8/10)
const BORG_LABEL: Record<number, string> = {
  2: 'Très facile', 4: 'Facile', 6: 'Modéré', 8: 'Difficile', 10: 'Très difficile',
};
const BIEN_ETRE_LABEL: Record<number, string> = {
  1: 'Très bien', 2: 'Bien', 3: 'Correct', 4: 'Fatigué', 5: 'Épuisé',
};

export function labelBorg(v: number): string { return BORG_LABEL[v] ?? `${v}`; }
export function labelBienEtre(v: number): string { return BIEN_ETRE_LABEL[v] ?? `${v}`; }

// Libellé Borg côté praticien (carte de séance, onglet Assiduité) — distinct du
// libellé simplifié utilisé pour le graphique.
const BORG_LABEL_PRATICIEN: Record<number, string> = {
  2: 'Borg 2 — Très léger', 4: 'Borg 4 — Léger', 6: 'Borg 6 — Modéré', 8: 'Borg 8 — Intense', 10: 'Borg 10 — Très intense',
};
export function labelBorgPraticien(v: number): string { return BORG_LABEL_PRATICIEN[v] ?? `Borg ${v}`; }

// Normalise une date Supabase ("YYYY-MM-DD" pour une colonne DATE, mais
// potentiellement "YYYY-MM-DDTHH:mm:ss+00:00" pour une colonne TIMESTAMP) en
// "YYYY-MM-DD" — seances_patient ayant été créée hors migration (Studio), son
// type de colonne réel n'est pas garanti identique à celui de retours_seance.
function dateOnly(s: string): string { return s.slice(0, 10); }

/** Ressenti saisi le même jour que la séance, s'il existe. */
export function retourDeLaSeance(retours: readonly RetourSeance[], seance: { id: string; dateSeance: string }): RetourSeance | undefined {
  return retours.find(r => r.seancePatientId === seance.id)
    ?? retours.find(r => !r.seancePatientId && dateOnly(r.date) === dateOnly(seance.dateSeance));
}

/** Vert à partir de 70 %, orange à partir de 50 %, rouge en dessous (ou sans taux). */
export function couleurTaux(taux: number | null): string {
  return taux !== null && taux >= 70 ? '#16A34A' : taux !== null && taux >= 50 ? '#EA580C' : '#DC2626';
}

interface PointRessenti {
  date: string;
  Effort: number;
  'Bien-être': number;
}

interface StatsAssiduite {
  nbFaites: number;
  /** Séances que le bénéficiaire a notées « pas faites » sur 30 jours. */
  nonFaites30: number;
  seances30: number;
  totalRealises30: number;
  totalEx30: number;
  taux30: number | null;
  taux14: number | null;
  joursInactivite: number | null;
  alerteDouleur: DouleurSignalee | null;
  alerteEffort: boolean;
  alerteBienEtre: boolean;
  chartData: PointRessenti[];
}

/**
 * `seancesStats` et `retours` sont triés du plus récent au plus ancien
 * (voir chargerSeancesStats / chargerRetoursSeance).
 */
export function statsAssiduite(
  toutes: readonly SeancePatientStat[],
  retours: readonly RetourSeance[],
  now: Date,
): StatsAssiduite {
  const seancesStats = toutes.filter(seanceFaite);
  const j30 = new Date(now); j30.setDate(j30.getDate() - 30);
  const j14 = new Date(now); j14.setDate(j14.getDate() - 14);

  const s30 = seancesStats.filter(s => new Date(s.dateSeance) >= j30);
  const s14 = seancesStats.filter(s => new Date(s.dateSeance) >= j14);

  const nonFaites30 = toutes.filter(s => !seanceFaite(s) && new Date(s.dateSeance) >= j30).length;

  const totalRealises30 = s30.reduce((a, s) => a + s.nbRealises, 0);
  const totalEx30       = s30.reduce((a, s) => a + s.nbTotal, 0);
  const taux30          = totalEx30 > 0 ? Math.round((totalRealises30 / totalEx30) * 100) : null;

  const totalRealises14 = s14.reduce((a, s) => a + s.nbRealises, 0);
  const totalEx14       = s14.reduce((a, s) => a + s.nbTotal, 0);
  const taux14          = totalEx14 > 0 ? Math.round((totalRealises14 / totalEx14) * 100) : null;

  const derniereSeance  = seancesStats[0];
  const joursInactivite = derniereSeance
    ? Math.floor((now.getTime() - new Date(derniereSeance.dateSeance).getTime()) / 86400000)
    : null;

  const alerteDouleur = toutes.slice(0, 5).map(douleurDeLaSeance).find(d => d !== null) ?? null;

  // Ressentis post-séance (Borg RPE + bien-être) : alerte si 3 dernières séances dégradées
  const last3 = retours.slice(0, 3);
  const alerteEffort = retours.length >= 3 && last3.every(r => r.borgRpe >= 8);
  const alerteBienEtre = retours.length >= 3 && last3.every(r => r.bienEtre >= 4);

  // Données graphique (chronologique, anciens→récents)
  const chartData = [...retours].reverse().slice(-20).map(r => ({
    date: new Date(r.date + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }),
    Effort: r.borgRpe,
    'Bien-être': r.bienEtre,
  }));

  return {
    nbFaites: seancesStats.length, nonFaites30,
    seances30: s30.length, totalRealises30, totalEx30, taux30, taux14,
    joursInactivite, alerteDouleur, alerteEffort, alerteBienEtre, chartData,
  };
}
