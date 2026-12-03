// « Mes obligations » et « Mon année » de l'écran unique « Facturation » (2026-12-03). Logique pure, testée
// dans obligations.test.ts : lecture sans confiance de recapitulatif_activite et prevision_mois (migration
// 20261203130000), regroupement par trimestre, heures NOVA, plafond de 30 % hors SAP, échéances.
//
// Ces chiffres sont des AIDES À LA DÉCLARATION, pas un avis : l'écran le dit, et les règles (arrondi des
// heures, déclaration mensuelle ou trimestrielle) restent à confirmer par l'expert-comptable du professionnel.

export interface MoisActivite {
  mois: string;
  minutesSap: number;
  clientsSap: number;
  caSap: number;
  caHorsSap: number;
  encaisse: number;
  revenusCesu: number;
}

const nombre = (v: unknown) => Number(v) || 0;

export function lireMoisActivite(r: Record<string, unknown>): MoisActivite {
  return {
    mois: String(r.mois ?? '').slice(0, 10),
    minutesSap: nombre(r.minutes_sap),
    clientsSap: nombre(r.clients_sap),
    caSap: nombre(r.ca_sap),
    caHorsSap: nombre(r.ca_hors_sap),
    encaisse: nombre(r.encaisse),
    revenusCesu: nombre(r.revenus_cesu),
  };
}

export interface Prevision { nbSeances: number; montant: number; sansTarif: number }

export function lirePrevision(r: Record<string, unknown> | null | undefined): Prevision {
  return { nbSeances: nombre(r?.nb_seances), montant: nombre(r?.montant_prevu), sansTarif: nombre(r?.seances_sans_tarif) };
}

const centimes = (e: number) => Math.round(e * 100);
const euros = (c: number) => c / 100;

/** Heures à déclarer : à l'heure supérieure (une demi-heure compte pour une heure). */
export const heuresArrondies = (minutes: number) => Math.ceil(Math.max(0, minutes) / 60);

interface Trimestre {
  numero: 1 | 2 | 3 | 4;
  mois: MoisActivite[];
  heures: number;
  caSap: number;
  caHorsSap: number;
  encaisse: number;
  revenusCesu: number;
}

/** Les quatre trimestres de l'année ; heures arrondies mois par mois (c'est le mois qui se déclare). */
export function parTrimestre(annee: MoisActivite[]): Trimestre[] {
  return ([1, 2, 3, 4] as const).map(numero => {
    const mois = annee.filter(m => Math.ceil(Number(m.mois.slice(5, 7)) / 3) === numero);
    const somme = (f: (m: MoisActivite) => number) => euros(mois.reduce((s, m) => s + centimes(f(m)), 0));
    return {
      numero, mois,
      heures: mois.reduce((s, m) => s + heuresArrondies(m.minutesSap), 0),
      caSap: somme(m => m.caSap), caHorsSap: somme(m => m.caHorsSap), encaisse: somme(m => m.encaisse), revenusCesu: somme(m => m.revenusCesu),
    };
  });
}

interface Totaux { caSap: number; caHorsSap: number; ca: number; encaisse: number; revenusCesu: number; heures: number }

export function totauxAnnee(annee: MoisActivite[]): Totaux {
  const s = (f: (m: MoisActivite) => number) => euros(annee.reduce((t, m) => t + centimes(f(m)), 0));
  const caSap = s(m => m.caSap);
  const caHorsSap = s(m => m.caHorsSap);
  return {
    caSap, caHorsSap, ca: euros(centimes(caSap) + centimes(caHorsSap)), encaisse: s(m => m.encaisse), revenusCesu: s(m => m.revenusCesu),
    heures: annee.reduce((t, m) => t + heuresArrondies(m.minutesSap), 0),
  };
}

type NiveauPlafond = 'ok' | 'attention' | 'depasse' | 'inconnu';

/**
 * Plafond de l'activité hors SAP (aménagement de la condition d'activité exclusive, 2025) : 30 % du chiffre
 * d'affaires TOTAL de l'année civile précédente. Sans chiffre de l'année précédente dans Horizon, le plafond
 * est inconnu : on donne la part hors SAP de l'année en cours, à titre indicatif.
 */
export function plafondHorsSap(horsSapAnnee: number, caTotalAnneePrecedente: number, caTotalAnnee: number):
  { niveau: NiveauPlafond; plafond: number | null; utilise: number; partAnnee: number } {
  const partAnnee = caTotalAnnee > 0 ? horsSapAnnee / caTotalAnnee : 0;
  if (caTotalAnneePrecedente <= 0) return { niveau: 'inconnu', plafond: null, utilise: 0, partAnnee };
  const plafond = euros(Math.round(centimes(caTotalAnneePrecedente) * 0.3));
  const utilise = plafond > 0 ? horsSapAnnee / plafond : 0;
  return { niveau: utilise > 1 ? 'depasse' : utilise >= 0.8 ? 'attention' : 'ok', plafond, utilise, partAnnee };
}

interface Echeance { quoi: string; date: string; detail: string }

/**
 * Prochaines échéances, à partir d'aujourd'hui : déclaration du trimestre écoulé (heures NOVA, chiffre
 * d'affaires Urssaf s'il est trimestriel) au plus tard à la fin du mois qui suit le trimestre, et
 * attestations fiscales annuelles avant le 31 mars. Dates indicatives.
 */
export function prochainesEcheances(aujourdhui: string): Echeance[] {
  const [a, m] = aujourdhui.split('-').map(Number);
  const trimestreCourant = Math.ceil(m / 3);
  // Le trimestre écoulé, puis le trimestre en cours : on garde la première déclaration encore à venir.
  const candidats = [
    trimestreCourant === 1 ? { t: 4, annee: a - 1 } : { t: trimestreCourant - 1, annee: a },
    { t: trimestreCourant, annee: a },
  ].map(({ t, annee }) => {
    const moisLimite = t * 3 + 1; // le mois qui suit le trimestre (13 = janvier suivant)
    const finMois = new Date(Date.UTC(annee, moisLimite, 0)).toISOString().slice(0, 10);
    return {
      quoi: `Déclarations du ${t}${t === 1 ? 'er' : 'e'} trimestre ${annee}`,
      date: finMois,
      detail: 'Heures et clients sur NOVA, chiffre d\'affaires encaissé à l\'Urssaf (si vous déclarez au trimestre).',
    };
  });
  const echeances: Echeance[] = [candidats.find(c => c.date >= aujourdhui)!];
  const anneeAttestations = m <= 3 ? a - 1 : a;
  echeances.push({
    quoi: `Attestations fiscales ${anneeAttestations}`,
    date: `${anneeAttestations + 1}-03-31`,
    detail: 'Une par client SAP, avant le 31 mars : elle lui permet d\'obtenir son crédit d\'impôt.',
  });
  return echeances.sort((x, y) => x.date.localeCompare(y.date));
}
