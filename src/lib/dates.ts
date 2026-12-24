// Dates civiles (AAAA-MM-JJ) des contrats et de l'agenda, sans fuseau horaire en jeu.
//
// Pourquoi (retour de Pierre du 20/12/2026, « des jours qui sautent » entre les contrats et
// l'agenda) : la même échéance se calculait de trois façons. Le formulaire de contrat partait de
// minuit UTC puis relisait l'heure locale, la reprise d'un contrat partait de midi local, le
// renouvellement automatique passait par date-fns sur le serveur. Résultats vérifiés par
// exécution : un contrat d'un an commencé le 29/02/2028 finissait le 01/03/2029 à l'écran mais le
// 28/02/2029 au renouvellement ; une fin « dans 3 mois » saisie le 30/11 tombait le 02/03 ; un
// contrat créé entre minuit et 1 h (2 h l'été) commençait la veille ; à la Martinique, chaque
// séance de l'agenda s'affichait la veille. Toute l'arithmétique passe désormais par ce fichier,
// en jours UTC purs, comme `ajouterJoursCalendaires` (src/utils/horaires.ts, incident du 28/11).
//
// Les imports relatifs portent l'extension `.js` : ce fichier est aussi chargé par api/
// (NodeNext), via src/utils/horaires.ts.

/** Fuseau de référence tant que le fuseau par praticien n'existe pas (lot A des contrats, 08/12/2026). */
const FUSEAU_PAR_DEFAUT = 'Europe/Paris';

/** Date civile du jour à Paris. À utiliser pour « aujourd'hui », jamais la date UTC de toISOString. */
export function aujourdhui(instant: Date = new Date(), fuseau: string = FUSEAU_PAR_DEFAUT): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: fuseau, year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant);
}

/** Heure du moment à Paris, « HH:MM ». */
export function heureActuelle(instant: Date = new Date(), fuseau: string = FUSEAU_PAR_DEFAUT): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: fuseau, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(instant);
}

function decouper(dateStr: string): [number, number, number] {
  const [a, m, j] = dateStr.slice(0, 10).split('-').map(Number);
  return [a, m, j];
}

function versChaine(a: number, m: number, j: number): string {
  return `${String(a).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(j).padStart(2, '0')}`;
}

/** Nombre de jours du mois `m` (1 à 12) de l'année `a`. */
function joursDuMois(a: number, m: number): number {
  return new Date(Date.UTC(a, m, 0)).getUTCDate();
}

/**
 * Même jour `n` mois plus tard (ou plus tôt si `n` < 0), ramené au dernier jour du mois quand il
 * n'existe pas : 31/01 + 1 mois = 28/02 (29/02 les années bissextiles), 30/11 + 3 mois = 28/02.
 * Même règle que `addMonths` de date-fns, utilisée par le renouvellement automatique.
 */
export function ajouterMois(dateStr: string, n: number): string {
  const [a, m, j] = decouper(dateStr);
  const total = a * 12 + (m - 1) + n;
  const annee = Math.floor(total / 12);
  const mois = total - annee * 12 + 1;
  return versChaine(annee, mois, Math.min(j, joursDuMois(annee, mois)));
}

/** Même jour `n` ans plus tard ; le 29/02 devient le 28/02 d'une année non bissextile. */
export function ajouterAns(dateStr: string, n: number): string {
  return ajouterMois(dateStr, 12 * n);
}

/**
 * Instant LOCAL (fuseau du navigateur) d'une date civile et d'une heure « HH:MM », pour les
 * calendriers qui attendent un objet Date. `new Date('AAAA-MM-JJ')` vaut minuit UTC, donc la
 * veille au soir à l'ouest de Greenwich (Antilles, Guyane) : la séance s'y affichait un jour trop tôt.
 */
export function instantLocal(dateStr: string, heure: string = '00:00'): Date {
  const [a, m, j] = decouper(dateStr);
  const [h, min] = heure.split(':').map(Number);
  return new Date(a, m - 1, j, h || 0, min || 0, 0, 0);
}
