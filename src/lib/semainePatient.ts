// La semaine du bénéficiaire, du lundi au dimanche : ce qui est fait, ce qui est prévu (24/12/2026).
// Un jour passé sans séance faite reste neutre (« libre ») : l'écran encourage, il ne reproche rien. Le planning a
// d'ailleurs pu changer depuis, on ne sait donc pas ce qui était vraiment prévu ce jour-là.
import type { JourProgramme } from '../types';
import { JOURS_PROGRAMME } from '../types';

export interface JourSemaine {
  jour: JourProgramme;
  date: string;
  etat: 'fait' | 'prevu' | 'libre';
  aujourdhui: boolean;
}

/** Prochain jour de séance après aujourd'hui, null si rien n'est prévu dans la semaine. */
export function prochainJour(joursPrevus: ReadonlySet<JourProgramme>, aujourdhui: JourProgramme): JourProgramme | null {
  const rang = JOURS_PROGRAMME.indexOf(aujourdhui);
  for (let i = 1; i <= 7; i++) {
    const jour = JOURS_PROGRAMME[(rang + i) % 7];
    if (joursPrevus.has(jour)) return jour;
  }
  return null;
}

/** `aujourdhui` : date civile de Paris, AAAA-MM-JJ. */
export function semainePatient(
  joursPrevus: ReadonlySet<JourProgramme>,
  historique: readonly { dateSeance: string; statut: string }[],
  aujourdhui: string,
): JourSemaine[] {
  const [a, m, j] = aujourdhui.split('-').map(Number);
  const rang = JOURS_PROGRAMME.indexOf(jourDe(aujourdhui));
  const faites = new Set(historique.filter(h => h.statut === 'terminee' || h.statut === 'partielle').map(h => h.dateSeance.slice(0, 10)));
  return JOURS_PROGRAMME.map((jour, i) => {
    const d = new Date(Date.UTC(a, m - 1, j + i - rang));
    const date = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
    const etat = faites.has(date) ? 'fait' : date >= aujourdhui && joursPrevus.has(jour) ? 'prevu' : 'libre';
    return { jour, date, etat, aujourdhui: date === aujourdhui };
  });
}

/** Jour de la semaine d'une date AAAA-MM-JJ. */
export function jourDe(date: string): JourProgramme {
  const [a, m, j] = date.split('-').map(Number);
  return JOURS_PROGRAMME[(new Date(Date.UTC(a, m - 1, j)).getUTCDay() + 6) % 7];
}
