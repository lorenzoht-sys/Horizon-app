// Ce qu'il y a à faire, écrit en toutes lettres pour le bénéficiaire (24/12/2026) : « 3 séries de 10 répétitions »
// se comprend sans connaître les cases « séries », « répétitions », « secondes » qu'il voyait côte à côte.

interface Dosage { series?: number | null; repetitions?: number | null; dureeSecondes?: number | null }

/** « 45 secondes », « 1 min 30 », « 2 minutes ». */
export function dureeEnClair(s: number): string {
  if (s < 60) return `${s} seconde${s > 1 ? 's' : ''}`;
  const min = Math.floor(s / 60), reste = s % 60;
  return reste ? `${min} min ${String(reste).padStart(2, '0')}` : `${min} minute${min > 1 ? 's' : ''}`;
}

export function dosageEnClair(ex: Dosage): string {
  const series = ex.series && ex.series > 0 ? ex.series : null;
  const quoi = [
    ...(ex.repetitions ? [`${ex.repetitions} répétition${ex.repetitions > 1 ? 's' : ''}`] : []),
    ...(ex.dureeSecondes ? [dureeEnClair(ex.dureeSecondes)] : []),
  ].join(', ');
  if (!series) return quoi;
  const s = `${series} série${series > 1 ? 's' : ''}`;
  return quoi ? `${s} de ${quoi}` : s;
}

/** Affichage d'un compte à rebours : « 0:09 », « 1:30 ». */
export function rebours(s: number): string {
  const n = Math.max(0, Math.ceil(s));
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
}
