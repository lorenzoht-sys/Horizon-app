// Cours collectifs du mois, prêts à facturer dans un autre logiciel (23/12/2026).
//
// Un cours collectif n'entre dans aucune facture Horizon : « Mon mois » part des contrats, et ces cours n'y paraissaient
// pas du tout. Le cours dit déjà qui paie (structure ou chaque participant) ; il ne porte pas de prix, donc aucun montant
// ici. Le texte destiné à une structure ne contient aucun nom : seulement le nombre de présents.

import { dureeTexte } from './releveMois';

type Presence = 'present' | 'absent' | 'excuse';

export interface CoursDuMois {
  id: string;
  titre: string;
  date: string;
  heure: string;
  dureeMinutes: number;
  statut: 'planifie' | 'realise' | 'annule';
  structure: { id: string; nom: string } | null;
  parStructure: boolean;
  inscrits: { participantId: string; presence: Presence }[];
}

/** Une ligne de listerMesCoursDuMois, lue sans confiance. */
export function lireCoursDuMois(r: Record<string, unknown>): CoursDuMois {
  const structure = r.structures as { nom?: unknown } | null | undefined;
  return {
    id: String(r.id),
    titre: String(r.titre ?? 'Cours collectif'),
    date: String(r.date),
    heure: String(r.heure_debut ?? '').slice(0, 5),
    dureeMinutes: Number(r.duree_minutes) || 0,
    statut: r.statut === 'realise' || r.statut === 'annule' ? r.statut : 'planifie',
    structure: r.structure_id ? { id: String(r.structure_id), nom: String(structure?.nom ?? 'Structure') } : null,
    parStructure: r.mode_facturation === 'structure',
    inscrits: ((r.participations_cours_collectifs ?? []) as Record<string, unknown>[]).map(p => ({
      participantId: String(p.participant_id),
      presence: p.statut_presence === 'absent' || p.statut_presence === 'excuse' ? p.statut_presence : 'present',
    })),
  };
}

export interface PayeurCours {
  cle: string;
  /** Null : c'est la structure qui paie. */
  participantId: string | null;
  structure: string | null;
  cours: CoursDuMois[];
  /** Cours où ce participant était absent sans être excusé : au praticien de décider s'il les facture. */
  absences: CoursDuMois[];
}

/** Cours réalisés, regroupés par payeur (structures d'abord), et cours passés encore « planifiés ». */
export function regrouperCours(cours: readonly CoursDuMois[], aujourdhui: string): { payeurs: PayeurCours[]; aConfirmer: CoursDuMois[] } {
  const tries = [...cours].sort((a, b) => `${a.date}${a.heure}`.localeCompare(`${b.date}${b.heure}`));
  const payeurs = new Map<string, PayeurCours>();
  const payeur = (cle: string, participantId: string | null, structure: string | null) => {
    const p = payeurs.get(cle) ?? { cle, participantId, structure, cours: [], absences: [] };
    payeurs.set(cle, p);
    return p;
  };
  for (const c of tries) {
    if (c.statut !== 'realise') continue;
    if (c.parStructure) {
      payeur(`s-${c.structure?.id ?? ''}`, null, c.structure?.nom ?? 'Structure').cours.push(c);
      continue;
    }
    for (const i of c.inscrits) {
      if (i.presence === 'excuse') continue;
      const p = payeur(`p-${i.participantId}`, i.participantId, null);
      (i.presence === 'present' ? p.cours : p.absences).push(c);
    }
  }
  const liste = [...payeurs.values()];
  return {
    payeurs: [...liste.filter(p => p.structure !== null), ...liste.filter(p => p.structure === null)],
    aConfirmer: tries.filter(c => c.statut === 'planifie' && c.date < aujourdhui),
  };
}

const jour = (date: string) => date.split('-').reverse().join('/');
const nbPresents = (c: CoursDuMois) => c.inscrits.filter(i => i.presence === 'present').length;
const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`;

/** « 3 cours · 3 h ». */
export function resumeCours(p: PayeurCours): string {
  const minutes = p.cours.reduce((t, c) => t + c.dureeMinutes, 0);
  return [p.cours.length > 0 ? `${p.cours.length} cours` : '', dureeTexte(minutes), p.absences.length > 0 ? pluriel(p.absences.length, 'absence') : ''].filter(Boolean).join(' · ');
}

/** Détail à coller dans le logiciel de facturation ; `mois` au format « décembre 2026 ». */
export function texteCours(p: PayeurCours, mois: string): string {
  const ligne = (c: CoursDuMois) => {
    const duree = dureeTexte(c.dureeMinutes);
    return `${c.titre}, le ${jour(c.date)}${duree ? ` (${duree})` : ''}${p.structure !== null ? ` : ${pluriel(nbPresents(c), 'présent')}` : ''}`;
  };
  return [
    `Cours collectifs d'activité physique adaptée, ${mois} : ${resumeCours(p)}`,
    ...p.cours.map(ligne),
    ...p.absences.map(c => `${ligne(c)} : absence`),
  ].join('\n');
}
