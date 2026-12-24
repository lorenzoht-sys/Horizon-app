interface Reglages { charge?: string | null; recuperationSecondes?: number | null }

/** « 45 s », « 1 min 30 », « 2 min ». */
function duree(s: number): string {
  if (s < 60) return `${s} s`;
  const reste = s % 60;
  return `${Math.floor(s / 60)} min${reste ? ` ${reste}` : ''}`;
}

/** Charge et récupération, écrites de la même façon partout (Pierre, 24/12/2026). Vide si rien n'est réglé. */
export function reglagesExercice(ex: Reglages): string[] {
  return [
    ...(ex.charge?.trim() ? [`Charge : ${ex.charge.trim()}`] : []),
    ...(ex.recuperationSecondes ? [`Repos : ${duree(ex.recuperationSecondes)}`] : []),
  ];
}
