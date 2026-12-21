// Helpers de dates civiles communs (lot Q-30, décembre 2026).
//
// Pourquoi : les mêmes quelques lignes de dates étaient recopiées dans une
// dizaine de fichiers (formatage AAAA-MM-JJ à l'heure locale, décalage de mois,
// libellés français). Chaque copie évoluait à part. Ce module ne regroupe que
// les copies STRICTEMENT identiques au caractère près : le lot Q-30 ne devait
// changer aucun comportement. Les variantes qui diffèrent (UTC contre local,
// `toISOString`, `toLocaleDateString('sv-SE')`, découpage `slice(0, 10)` de
// l'entrée, garde contre une date invalide) sont restées en place ; elles
// relèvent des lots Q-31/Q-32 (voir .claude/chantiers/BACKLOG.md).
//
// Deux familles :
//   - dates locales (fuseau du navigateur) : `moisLocal`, `jourLocal` et les
//     libellés, qui lisent « AAAA-MM-JJ » à MIDI local (`T12:00`) pour qu'aucun
//     changement d'heure ne fasse basculer le jour ;
//   - arithmétique de calendrier sans fuseau : `moisDecale`, `ajouterMois`,
//     `dernierJourDuMois`.
// Pour « aujourd'hui à Paris », utiliser `dateCivileParis()` (tarifsContrats.ts).

const deuxChiffres = (n: number) => String(n).padStart(2, '0');

/** Mois civil AAAA-MM d'un objet Date, à l'heure locale. */
export function moisLocal(d: Date): string {
  return `${d.getFullYear()}-${deuxChiffres(d.getMonth() + 1)}`;
}

/** Date civile AAAA-MM-JJ d'un objet Date, à l'heure locale (toISOString passe en UTC et recule d'un jour la nuit). */
export function jourLocal(d: Date): string {
  return `${moisLocal(d)}-${deuxChiffres(d.getDate())}`;
}

/** « AAAA-MM » décalé de n mois (négatif pour reculer). */
export function moisDecale(cle: string, n: number): string {
  const [a, m] = cle.split('-').map(Number);
  const i = a * 12 + (m - 1) + n;
  return `${Math.floor(i / 12)}-${deuxChiffres((i % 12) + 1)}`;
}

/**
 * Ajoute `n` mois (négatif pour reculer) à un mois AAAA-MM-01. Le quantième
 * est ignoré : ajouterMois('2026-01-31', 1) donne '2026-02-01' (comportement
 * de la version d'origine, dans chiffreAffaires.ts).
 */
export function ajouterMois(mois: string, n: number): string {
  return `${moisDecale(mois, n)}-01`;
}

/** Nombre de jours du mois (mois de 1 à 12), en calendrier pur (Date.UTC : aucun fuseau en jeu). */
export function dernierJourDuMois(annee: number, mois: number): number {
  return new Date(Date.UTC(annee, mois, 0)).getUTCDate();
}

/** « 5 mars 2026 » pour un jour AAAA-MM-JJ. */
export function jourMoisAnnee(date: string): string {
  return new Date(date + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
}

/**
 * « 5 mars 2026 » pour un jour AAAA-MM-JJ ou un horodatage complet (lu tel
 * quel : un horodatage UTC est affiché au jour local).
 */
export function jourMoisAnneeSouple(d: string): string {
  return new Date(d + (d.includes('T') ? '' : 'T12:00')).toLocaleDateString('fr-FR', {
    day: 'numeric', month: 'long', year: 'numeric',
  });
}

/** « 12 janv. 2026 » pour un jour AAAA-MM-JJ. */
export function jourMoisAbregeAnnee(date: string): string {
  return new Date(date + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** « 12 janv. » pour un jour AAAA-MM-JJ. */
export function jourMoisAbrege(date: string): string {
  return new Date(date + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
}

/** « lun. 12 janv. » pour un jour AAAA-MM-JJ. */
export function jourSemaineMoisAbrege(date: string): string {
  return new Date(date + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
}
