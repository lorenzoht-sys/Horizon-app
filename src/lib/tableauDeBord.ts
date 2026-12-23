import { libelleBilan } from './libelleBilan';
import type { Bilan, Seance, SuiviBilans } from '../types';
import { calculerNote, NORMES_SCORING } from '../data/norms';
import { resultatTm6 } from './tm6';
import { libelleEcheanceContrat } from './contratsARenouveler';
import { lienPoursuivreContrat } from './prolongationContrat';

/**
 * Calculs du tableau de bord praticien (refonte du 23/11/2026, maquette validée par Lorenzo).
 * Logique pure, sans requête : les données viennent des hooks existants.
 */

/**
 * Fréquence des bilans quand la fiche n'en règle aucune : tous les trois mois. Jusqu'au 30/11/2026, la
 * règle était « 85 jours » pour tout le monde, quelle que soit la fréquence réglée sur la fiche
 * (audit du 30/11 : un bénéficiaire suivi tous les 6 mois paraissait en retard au bout de 3).
 */
const FREQUENCE_BILAN_PAR_DEFAUT_MOIS = 3;

const JOUR_MS = 86_400_000;

function jourUtc(iso: string): number {
  return Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
}

function ecartJours(de: string, a: string): number {
  return Math.round((jourUtc(a) - jourUtc(de)) / JOUR_MS);
}

function enSemaines(jours: number): string {
  if (jours < 14) return `${jours} j`;
  return `${Math.round(jours / 7)} sem.`;
}

/**
 * « planifie » : un bilan est déjà posé dans l'agenda, le rappel cède la place à sa date.
 * « a_saisir » : un bilan a été fait dans l'agenda (séance réalisée) mais ses résultats ne sont pas saisis.
 * « a_confirmer » : un bilan était prévu, sa date est passée, et l'agenda ne dit pas s'il a eu lieu (23/12/2026).
 * « aucun » : rien à rappeler (bénéficiaire archivé).
 */
export type EtatEcheance = 'initial' | 'retard' | 'a_saisir' | 'a_confirmer' | 'bientot' | 'a_jour' | 'planifie' | 'aucun';

interface EcheanceBilan {
  etat: EtatEcheance;
  libelle: string;
}

/** Ce que la fiche et l'agenda disent du suivi d'un bénéficiaire. Tout est facultatif. */
export interface ContexteBilan {
  /** Bénéficiaire archivé : plus suivi, plus aucun rappel. */
  archive?: boolean;
  /** Suivi réglé sur la fiche : réguliers (défaut), un bilan ponctuel, ou aucun pour l'instant. */
  suivi?: SuiviBilans;
  /** Fréquence des bilans réguliers réglée sur la fiche, 3 mois sinon. */
  frequenceMois?: number;
  /** Date (AAAA-MM-JJ) du bilan ponctuel. */
  datePonctuel?: string;
  /** Date (AAAA-MM-JJ) du prochain bilan planifié dans l'agenda, aujourd'hui ou plus tard. */
  prochainPlanifie?: string | null;
  /**
   * Date (AAAA-MM-JJ) du dernier bilan fait dans l'agenda (séance réalisée) sans fiche de bilan liée et
   * postérieur au dernier bilan saisi : ses résultats restent à saisir (audit du 2026-12-01).
   */
  aSaisir?: string | null;
  /** Date (AAAA-MM-JJ) d'un bilan prévu, passé, ni confirmé ni annulé, et sans bilan saisi depuis. */
  aConfirmer?: string | null;
  /** Séance d'agenda dont parle l'échéance (à confirmer, sinon prochain bilan planifié). */
  seanceId?: string | null;
}

/** Ajoute des mois à un jour civil, en restant au dernier jour du mois si besoin (31/01 + 1 mois = 28/02). */
function plusMois(iso: string, mois: number): string {
  const a = Number(iso.slice(0, 4)), m = Number(iso.slice(5, 7)) - 1 + mois, j = Number(iso.slice(8, 10));
  const annee = a + Math.floor(m / 12), moisCible = ((m % 12) + 12) % 12;
  const dernierJour = new Date(Date.UTC(annee, moisCible + 1, 0)).getUTCDate();
  return new Date(Date.UTC(annee, moisCible, Math.min(j, dernierJour))).toISOString().slice(0, 10);
}

export function jjmm(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

/**
 * Échéance du prochain bilan, LA règle de tout Horizon (accueil, téléphone, statistiques, fiche,
 * carte) : en suivi régulier, la fréquence de la fiche (3 mois par défaut) après le dernier bilan
 * saisi ; en suivi ponctuel, la date choisie ; « bientôt » dans les 14 derniers jours. Un bilan déjà
 * planifié dans l'agenda remplace le rappel par sa date ; un bénéficiaire archivé ou sans bilan prévu
 * n'a pas d'échéance.
 */
export function echeanceBilan(
  bilans: readonly Pick<Bilan, 'date'>[],
  aujourdhui: string,
  contexte: ContexteBilan = {},
): EcheanceBilan {
  if (contexte.archive) return { etat: 'aucun', libelle: 'Plus suivi' };
  // Avant tout rappel : un bilan déjà fait attend sa saisie, c'est la seule action utile.
  if (contexte.aSaisir) return { etat: 'a_saisir', libelle: `Résultats du ${jjmm(contexte.aSaisir)} à saisir` };
  // Un bilan prévu reste affiché jusqu'à ce qu'il soit fait (Pierre, 21/12/2026). Sa date passée, il quittait la liste :
  // selon la dernière échéance, la personne redevenait « en retard » ou n'apparaissait plus du tout.
  if (contexte.aConfirmer) return { etat: 'a_confirmer', libelle: `${jjmm(contexte.aConfirmer)}, à confirmer` };
  if (contexte.prochainPlanifie && contexte.prochainPlanifie >= aujourdhui) {
    return { etat: 'planifie', libelle: contexte.prochainPlanifie === aujourdhui ? 'Prévu aujourd’hui' : `Prévu le ${jjmm(contexte.prochainPlanifie)}` };
  }
  if (contexte.suivi === 'aucun') return { etat: 'aucun', libelle: 'Pas de bilan prévu' };
  const dernier = [...bilans].map(b => b.date.slice(0, 10)).sort().at(-1);
  let echeance: string;
  if (contexte.suivi === 'ponctuel' && contexte.datePonctuel) {
    // Le bilan ponctuel est fait dès qu'un bilan est saisi dans le mois qui précède sa date, ou après.
    if (dernier && dernier >= plusMois(contexte.datePonctuel, -1)) return { etat: 'aucun', libelle: 'Bilan ponctuel fait' };
    echeance = contexte.datePonctuel;
  } else {
    if (!dernier) return { etat: 'initial', libelle: 'Bilan initial à faire' };
    const frequence = contexte.frequenceMois && contexte.frequenceMois > 0 ? contexte.frequenceMois : FREQUENCE_BILAN_PAR_DEFAUT_MOIS;
    echeance = plusMois(dernier, frequence);
  }
  const restant = ecartJours(aujourdhui, echeance);
  if (restant < 0) return { etat: 'retard', libelle: `En retard de ${enSemaines(-restant)}` };
  if (restant === 0) return { etat: 'retard', libelle: 'À faire aujourd’hui' };
  if (restant <= 14) return { etat: 'bientot', libelle: `Dans ${enSemaines(restant)}` };
  return { etat: 'a_jour', libelle: `Dans ${enSemaines(restant)}` };
}

/** Sur la fiche, une ligne à part : tout sauf un suivi à jour, sans date posée, ou l'absence de suivi. */
export function bilanASignaler(etat: EtatEcheance): boolean {
  return etat !== 'a_jour' && etat !== 'aucun';
}

/** « Bilan à faire » : initial, en retard, à saisir ou à confirmer (un bilan planifié ou un archivé n'en est pas un). */
export function bilanAFaire(bilans: readonly Pick<Bilan, 'date'>[], aujourdhui: string, contexte: ContexteBilan = {}): boolean {
  const { etat } = echeanceBilan(bilans, aujourdhui, contexte);
  return etat === 'initial' || etat === 'retard' || etat === 'a_saisir' || etat === 'a_confirmer';
}

/** Séance qui compte comme bilan : type bilan, ou séance habituelle passée dans la catégorie « Bilan ». */
function estSeanceBilan(s: Pick<Seance, 'type' | 'categorieId'>, categorieBilanId?: string | null): boolean {
  return s.type === 'bilan' || s.type === 'bilan_initial' || (!!categorieBilanId && s.categorieId === categorieBilanId);
}

/**
 * Contexte de chaque bénéficiaire, calculé une fois pour tout un écran : archivage, suivi réglé sur
 * la fiche, prochain bilan planifié (non annulé) dans l'agenda, bilan fait mais pas encore saisi.
 */
export function contextesBilans(
  participants: readonly { id: string; archive?: boolean; bilans?: readonly Pick<Bilan, 'date' | 'seanceId'>[] }[],
  seances: readonly Pick<Seance, 'id' | 'participantId' | 'type' | 'categorieId' | 'statut' | 'date'>[],
  reglages: ReadonlyMap<string, Pick<ContexteBilan, 'suivi' | 'frequenceMois' | 'datePonctuel'>>,
  aujourdhui: string,
  categorieBilanId?: string | null,
): Map<string, ContexteBilan> {
  type BilanAgenda = { id: string; date: string };
  const prochain = new Map<string, BilanAgenda>();
  const faits = new Map<string, BilanAgenda[]>();
  const passes = new Map<string, BilanAgenda[]>();
  const ajouter = (m: Map<string, BilanAgenda[]>, s: { id: string; participantId: string; date: string }) =>
    m.set(s.participantId, [...(m.get(s.participantId) ?? []), { id: s.id, date: s.date }]);
  for (const s of seances) {
    if (!estSeanceBilan(s, categorieBilanId)) continue;
    if (s.statut === 'planifiee' && s.date >= aujourdhui) {
      const deja = prochain.get(s.participantId);
      if (!deja || s.date < deja.date) prochain.set(s.participantId, { id: s.id, date: s.date });
    } else if (s.statut === 'planifiee') {
      ajouter(passes, s);
    } else if (s.statut === 'realisee' && s.date <= aujourdhui) {
      ajouter(faits, s);
    }
  }
  return new Map(participants.map(p => {
    const aConfirmer = sansBilanSaisi(passes.get(p.id) ?? [], p.bilans ?? []);
    const planifie = prochain.get(p.id);
    return [p.id, {
      archive: p.archive,
      ...reglages.get(p.id),
      prochainPlanifie: planifie?.date ?? null,
      aSaisir: sansBilanSaisi(faits.get(p.id) ?? [], p.bilans ?? [])?.date ?? null,
      aConfirmer: aConfirmer?.date ?? null,
      seanceId: (aConfirmer ?? planifie)?.id ?? null,
    }];
  }));
}

/** Dernier bilan de l'agenda parmi ceux donnés (faits, ou prévus et passés), sans fiche liée et postérieur au dernier bilan saisi ; sinon null. */
function sansBilanSaisi(
  dates: readonly { id: string; date: string }[],
  bilans: readonly Pick<Bilan, 'date' | 'seanceId'>[],
): { id: string; date: string } | null {
  const lies = new Set(bilans.map(b => b.seanceId).filter(Boolean));
  const dernierSaisi = bilans.map(b => b.date.slice(0, 10)).sort().at(-1) ?? '';
  // Un bilan saisi le même jour, même sans lien (saisi avant 20261201110000), vaut saisie : `>` strict.
  return dates
    .filter(f => !lies.has(f.id) && f.date > dernierSaisi)
    .sort((a, b) => a.date.localeCompare(b.date))
    .at(-1) ?? null;
}

export type Niveau = 'norme' | 'surveiller' | 'difficulte';

/** Même lecture que le profil fonctionnel : note 4-5 dans la norme, 3 à surveiller, 1-2 en difficulté. */
function niveauDeNote(note: 1 | 2 | 3 | 4 | 5): Niveau {
  if (note >= 4) return 'norme';
  if (note === 3) return 'surveiller';
  return 'difficulte';
}

export const LIBELLE_NIVEAU: Record<Niveau, string> = {
  norme: 'Dans la norme',
  surveiller: 'À surveiller',
  difficulte: 'En difficulté',
};

interface ResultatCle {
  cle: string;
  libelle: string;
  valeur: string;
  /** null : pas de norme applicable (TM6 en pas ou en tours). */
  niveau: Niveau | null;
}

function noter(valeur: number, cleNorme: string): Niveau | null {
  const norme = NORMES_SCORING[cleNorme];
  return norme ? niveauDeNote(calculerNote(valeur, norme)) : null;
}

/** Les quatre résultats montrés sur la carte d'un bénéficiaire, tirés de son dernier bilan. */
export function resultatsCles(bilan: Bilan | undefined): ResultatCle[] {
  if (!bilan) return [];
  const sortie: ResultatCle[] = [];
  if (bilan.tug3m != null) {
    sortie.push({ cle: 'tug', libelle: 'TUG', valeur: `${bilan.tug3m} s`, niveau: noter(bilan.tug3m, 'tug3m') });
  }
  if (bilan.chairStand30 != null) {
    sortie.push({ cle: 'lever', libelle: 'Lever', valeur: String(bilan.chairStand30), niveau: noter(bilan.chairStand30, 'chairStand30') });
  }
  const grip = bilan.handGrip?.droite ?? null;
  if (grip != null) {
    sortie.push({ cle: 'grip', libelle: 'Force', valeur: `${grip} kg`, niveau: noter(grip, 'handGrip') });
  }
  const tm6 = resultatTm6(bilan.tm6);
  if (tm6.valeur != null) {
    // Pas ou tours : aucune norme commune avec les mètres (cf. tm6.ts), donc pas de couleur.
    sortie.push({
      cle: 'tm6', libelle: 'TM6',
      valeur: tm6.type === 'distance' ? `${tm6.valeur} m` : tm6.texte,
      niveau: tm6.type === 'distance' ? noter(tm6.valeur, 'tm6Distance') : null,
    });
  }
  return sortie;
}

/** Prochaine séance non annulée d'un bénéficiaire, à partir de maintenant. */
export function prochaineSeance(
  seances: readonly Seance[],
  participantId: string,
  aujourdhui: string,
  maintenant: string,
): Seance | null {
  return seances
    .filter(s => s.participantId === participantId && s.statut === 'planifiee'
      && (s.date > aujourdhui || (s.date === aujourdhui && s.heureDebut.slice(0, 5) >= maintenant)))
    .sort((a, b) => a.date.localeCompare(b.date) || a.heureDebut.localeCompare(b.heureDebut))[0] ?? null;
}

const JOURS_COURTS = ['Dim.', 'Lun.', 'Mar.', 'Mer.', 'Jeu.', 'Ven.', 'Sam.'];

/** « Aujourd'hui · 14:30 », « Demain · 09:00 », « Jeu. 26 · 09:00 », « 12 déc. · 10:00 ». */
export function libelleRendezVous(s: Pick<Seance, 'date' | 'heureDebut'>, aujourdhui: string): string {
  const heure = s.heureDebut.slice(0, 5);
  const ecart = ecartJours(aujourdhui, s.date);
  if (ecart === 0) return `Aujourd’hui · ${heure}`;
  if (ecart === 1) return `Demain · ${heure}`;
  const d = new Date(`${s.date}T12:00:00`);
  if (ecart > 1 && ecart < 7) return `${JOURS_COURTS[d.getDay()]} ${d.getDate()} · ${heure}`;
  return `${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })} · ${heure}`;
}

/**
 * Séances passées restées « planifiées » : elles n'entrent pas dans la facture. Sans limite de
 * date (retour de Pierre du 23/11/2026) : une séance reste à confirmer tant qu'elle n'est ni
 * réalisée ni annulée.
 */
export function seancesNonConfirmees(seances: readonly Seance[], aujourdhui: string, maintenant: string): Seance[] {
  return seances.filter(s => s.statut === 'planifiee' && (
    s.date < aujourdhui || (s.date === aujourdhui && s.heureFin.slice(0, 5) < maintenant)
  ));
}

// ── « À surveiller » ─────────────────────────────────────────────────────────
// Remplace les bandeaux empilés (contrats, ressentis, bilans en cours) par une seule ligne de
// pastilles, une action par point. Ordre : la santé, puis l'administratif. Les séances à
// confirmer ont leur propre bloc.

// « douleur » : écrite par le bénéficiaire dans son espace (src/lib/douleurSignalee.ts), de retour le 23/12/2026. Il
// était parti le 02/12 avec le journal de séance, où c'est le praticien qui la notait.
type TypeATraiter = 'douleur' | 'ressentis' | 'brouillon' | 'contrat' | 'relancer';

export interface ElementATraiter {
  cle: string;
  type: TypeATraiter;
  titre: string;
  detail: string;
  action: string;
  lien: string;
  /** Rouge pour la santé, orange pour le reste. */
  gravite: 'haute' | 'normale';
}

interface EntreesATraiter {
  douleurs: { id: string; nom: string; date: string; texte: string }[];
  ressentis: { id: string; nom: string }[];
  brouillons: { participantId: string; nom: string; etape: number }[];
  /** joursRestants négatif : contrat terminé depuis ce nombre de jours (src/lib/contratsARenouveler.ts). */
  contratsARenouveler: { id: string; participantId: string; nom: string; joursRestants: number }[];
}

export function elementsATraiter(e: EntreesATraiter): ElementATraiter[] {
  const liste: ElementATraiter[] = [];
  for (const d of e.douleurs) {
    liste.push({
      cle: `douleur-${d.id}`, type: 'douleur', gravite: 'haute',
      titre: 'Douleur signalée', detail: `${d.nom} · le ${jjmm(d.date)}, ${d.texte}`,
      action: 'Voir', lien: `/participant/${d.id}?onglet=assiduite`,
    });
  }
  for (const r of e.ressentis) {
    liste.push({
      cle: `ressentis-${r.id}`, type: 'ressentis', gravite: 'haute',
      titre: 'Ressentis dégradés', detail: `${r.nom} · 3 séances difficiles de suite`,
      action: 'Voir', lien: `/participant/${r.id}`,
    });
  }
  for (const b of e.brouillons) {
    liste.push({
      cle: `brouillon-${b.participantId}`, type: 'brouillon', gravite: 'normale',
      titre: 'Bilan commencé', detail: `${b.nom} · arrêté à l’étape ${b.etape + 1}`,
      action: 'Reprendre', lien: `/participant/${b.participantId}/bilan/new`,
    });
  }
  for (const c of e.contratsARenouveler) {
    liste.push({
      cle: `contrat-${c.participantId}`, type: 'contrat', gravite: 'normale',
      titre: c.joursRestants < 0 ? 'Plus de contrat en cours' : 'Contrat bientôt terminé',
      detail: `${c.nom} · ${libelleEcheanceContrat(c.joursRestants)}`,
      // « Prolonger » le contrat existant plutôt qu'en créer un second (deux factures le même mois, 21/12/2026).
      action: 'Prolonger', lien: lienPoursuivreContrat(c),
    });
  }
  return liste;
}

// ── Tableau de bord V1 (maquette validée par Lorenzo le 23/11/2026, après-midi) ─────────────
// Ton voulu : humain, qui donne envie, pédagogique. Les fonctions ci-dessous fabriquent les
// phrases et les listes ; l'écran ne fait que les afficher.

/** Minutes entre deux heures « HH:MM » du même jour (négatif si `a` est avant `de`). */
function minutesEntre(de: string, a: string): number {
  const m = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
  return m(a) - m(de);
}

/** « dans 25 min », « dans 2 h 10 », « dans 3 h » ; « maintenant » à moins de 5 minutes. */
export function libelleDelai(minutes: number): string {
  if (minutes < 5) return 'maintenant';
  if (minutes < 60) return `dans ${minutes} min`;
  const h = Math.floor(minutes / 60);
  const reste = minutes % 60;
  return reste === 0 ? `dans ${h} h` : `dans ${h} h ${String(reste).padStart(2, '0')}`;
}

/** Délai affiché pour un rendez-vous : « dans 2 h 10 » aujourd'hui, sinon « demain », « jeudi »… */
export function delaiRendezVous(s: Pick<Seance, 'date' | 'heureDebut'>, aujourdhui: string, maintenant: string): string {
  const ecart = ecartJours(aujourdhui, s.date);
  if (ecart === 0) return libelleDelai(minutesEntre(maintenant, s.heureDebut.slice(0, 5)));
  if (ecart === 1) return 'demain';
  const d = new Date(`${s.date}T12:00:00`);
  if (ecart < 7) return d.toLocaleDateString('fr-FR', { weekday: 'long' });
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
}

/** Prochain rendez-vous individuel, tous bénéficiaires confondus (séance ou bilan planifié). */
export function prochainRendezVous(seances: readonly Seance[], aujourdhui: string, maintenant: string): Seance | null {
  return seances
    .filter(s => s.statut === 'planifiee' && !!s.participantId
      && (s.date > aujourdhui || (s.date === aujourdhui && s.heureDebut.slice(0, 5) >= maintenant)))
    .sort((a, b) => a.date.localeCompare(b.date) || a.heureDebut.localeCompare(b.heureDebut))[0] ?? null;
}

/**
 * Délai avant le prochain rendez-vous du jour, séances et cours collectifs confondus ; null s'il n'y en
 * a plus. Les cours comptaient dans le nombre mais pas ici : un cours l'après-midi donnait « déjà passé ».
 */
export function delaiProchainDuJour(heuresDebut: readonly string[], maintenant: string): string | null {
  const suivante = heuresDebut.map(h => h.slice(0, 5)).filter(h => h >= maintenant).sort()[0];
  return suivante ? libelleDelai(minutesEntre(maintenant, suivante)) : null;
}

interface ResumeJournee {
  nbRendezVous: number;
  /** Délai avant le prochain rendez-vous du jour, null s'il n'y en a plus. */
  prochainDans: string | null;
  nbAConfirmer: number;
  /** Bilans du jour encore à venir (un bilan passé non confirmé est compté dans nbAConfirmer). */
  nbBilansAujourdhui: number;
}

/**
 * La phrase sous « Bonjour » : la journée racontée en une ou deux phrases, au lieu d'une rangée
 * de chiffres. Exemple : « Une journée bien remplie : 4 rendez-vous, le prochain dans 2 h 10.
 * 2 séances attendent juste votre confirmation. »
 */
export function phraseDuJour(r: ResumeJournee): string {
  const phrases: string[] = [];
  if (r.nbRendezVous === 0) {
    phrases.push('Aucun rendez-vous aujourd’hui : un bon moment pour préparer vos bilans et vos programmes.');
  } else {
    const debut = r.nbRendezVous >= 4 ? 'Une journée bien remplie : ' : 'Aujourd’hui : ';
    const rdv = `${r.nbRendezVous} rendez-vous`;
    const suite = r.prochainDans
      ? (r.prochainDans === 'maintenant' ? ', le prochain commence maintenant' : `, le prochain ${r.prochainDans}`)
      : r.nbRendezVous === 1 ? ', déjà passé' : ', tous passés';
    phrases.push(`${debut}${rdv}${suite}.`);
  }
  if (r.nbBilansAujourdhui > 0) {
    phrases.push(r.nbBilansAujourdhui === 1 ? 'Un bilan est prévu aujourd’hui.' : `${r.nbBilansAujourdhui} bilans sont prévus aujourd’hui.`);
  }
  if (r.nbAConfirmer > 0) {
    phrases.push(r.nbAConfirmer === 1
      ? 'Une séance attend juste votre confirmation.'
      : `${r.nbAConfirmer} séances attendent juste votre confirmation.`);
  }
  return phrases.join(' ');
}

export interface ContexteBeneficiaire {
  /** Objectif personnel noté au bilan (le plus récent qui en a un). */
  objectif: string | null;
  /** Points de vigilance du dernier bilan. */
  vigilance: string | null;
}

/** Ce qu'il faut avoir en tête avant de voir quelqu'un, tiré de ses bilans. */
export function contexteBeneficiaire(bilans: readonly Pick<Bilan, 'date' | 'pointsVigilance' | 'profilEnrichi'>[]): ContexteBeneficiaire {
  const tries = [...bilans].sort((a, b) => b.date.localeCompare(a.date));
  const objectif = tries.map(b => b.profilEnrichi?.objectifsPersonnels?.trim()).find(o => !!o) ?? null;
  const vigilance = tries[0]?.pointsVigilance?.trim() || null;
  return { objectif, vigilance };
}

export interface Progres {
  test: string;
  /** « −4 s », « +90 m », « +5 » */
  delta: string;
  /** Ce que ça veut dire, en mots simples. */
  sens: string;
}

interface MesureProgres {
  test: string;
  lire: (b: Bilan) => number | null;
  unite: string;
  plusPetitEstMieux: boolean;
  /** Écart minimal pour parler de progrès (au-delà de la variation d'un jour à l'autre). */
  seuil: number;
  /** Poids pour choisir le progrès le plus parlant quand il y en a plusieurs. */
  echelle: number;
  sens: string;
}

const MESURES_PROGRES: MesureProgres[] = [
  { test: 'au TUG', lire: b => b.tug3m, unite: ' s', plusPetitEstMieux: true, seuil: 1, echelle: 4,
    sens: 'Se lever et marcher 3 m plus vite : moins de risque de chute.' },
  { test: 'levers de chaise', lire: b => b.chairStand30, unite: '', plusPetitEstMieux: false, seuil: 2, echelle: 4,
    sens: 'Des jambes plus fortes, en 30 secondes.' },
  { test: 'au TM6', lire: b => { const t = resultatTm6(b.tm6); return t.type === 'distance' ? t.valeur : null; },
    unite: ' m', plusPetitEstMieux: false, seuil: 25, echelle: 80, sens: 'Plus loin en 6 minutes de marche qu’au départ.' },
  { test: 'de force de main', lire: b => b.handGrip?.droite ?? null, unite: ' kg', plusPetitEstMieux: false, seuil: 2, echelle: 5,
    sens: 'Plus de force pour porter, ouvrir, se tenir.' },
];

function formaterEcart(ecart: number, unite: string): string {
  const arrondi = Math.round(ecart * 10) / 10;
  const texte = String(Math.abs(arrondi)).replace('.', ',');
  return `${arrondi < 0 ? '−' : '+'}${texte}${unite}`;
}

/**
 * Le progrès le plus parlant entre le premier et le dernier bilan, ou null s'il n'y a pas
 * deux bilans comparables ou aucun progrès net. Ne montre jamais un recul : ce bloc est fait
 * pour encourager, les reculs restent visibles sur la fiche (profil fonctionnel).
 */
export function progresDepuisInitial(bilans: readonly Bilan[]): Progres | null {
  if (bilans.length < 2) return null;
  const tries = [...bilans].sort((a, b) => a.date.localeCompare(b.date));
  let meilleur: { score: number; progres: Progres } | null = null;
  for (const m of MESURES_PROGRES) {
    const premier = tries.map(m.lire).find(v => v != null) ?? null;
    const dernier = [...tries].reverse().map(m.lire).find(v => v != null) ?? null;
    if (premier == null || dernier == null) continue;
    const ecart = dernier - premier;
    const gain = m.plusPetitEstMieux ? -ecart : ecart;
    if (gain < m.seuil) continue;
    const score = gain / m.echelle;
    if (!meilleur || score > meilleur.score) {
      meilleur = { score, progres: { test: m.test, delta: formaterEcart(ecart, m.unite), sens: m.sens } };
    }
  }
  return meilleur?.progres ?? null;
}

const RANG_ECHEANCE: Record<EtatEcheance, number> = { retard: 0, a_saisir: 1, a_confirmer: 2, initial: 3, bientot: 4, planifie: 5, a_jour: 6, aucun: 7 };

export interface BilanAPrevoir {
  participantId: string;
  etat: EtatEcheance;
  libelle: string;
  /** « Bilan initial », « Bilan de suivi n° 2 » : même numéro que sur le bilan lui-même. */
  type: string;
  /** Séance d'agenda, pour un bilan prévu (à venir ou à confirmer). */
  seanceId: string | null;
}

/** Tous les bilans à venir ou à faire, du plus urgent au plus lointain ; les bilans prévus par date. */
export function prochainsBilans(
  participants: readonly { id: string; bilans: readonly Pick<Bilan, 'date'>[] }[],
  aujourdhui: string,
  contextes: ReadonlyMap<string, ContexteBilan> = new Map(),
): BilanAPrevoir[] {
  return participants
    .map(p => {
      const contexte = contextes.get(p.id);
      const e = echeanceBilan(p.bilans, aujourdhui, contexte);
      const rang = p.bilans.length + 1;
      return { participantId: p.id, etat: e.etat, libelle: e.libelle, type: rang === 1 ? 'Bilan initial' : libelleBilan({ type: 'trimestriel', trimestre: rang - 1 }), tri: (e.etat === 'planifie' ? contexte?.prochainPlanifie : [...p.bilans].map(b => b.date).sort().at(-1)) ?? '',
        seanceId: e.etat === 'planifie' || e.etat === 'a_confirmer' ? contexte?.seanceId ?? null : null };
    })
    .filter(b => b.etat !== 'aucun')
    .sort((a, b) => RANG_ECHEANCE[a.etat] - RANG_ECHEANCE[b.etat] || a.tri.localeCompare(b.tri))
    .map(({ participantId, etat, libelle, type, seanceId }) => ({ participantId, etat, libelle, type, seanceId }));
}

/**
 * Ce que l'accueil montre d'emblée. Les plus urgents, mais la moitié des lignes reste aux bilans déjà prévus : dès
 * quatre retards, plus aucun rendez-vous de bilan n'était visible. Le reste est derrière « Tout voir ».
 */
export function apercuBilans(bilans: readonly BilanAPrevoir[], combien = 4): BilanAPrevoir[] {
  const prevus = bilans.filter(b => b.etat === 'planifie').slice(0, Math.floor(combien / 2));
  const autres = bilans.filter(b => !prevus.includes(b)).slice(0, combien - prevus.length);
  return bilans.filter(b => prevus.includes(b) || autres.includes(b));
}

export interface ResumeFactures {
  aValider: number;
  enRetard: number;
  nonReglees: number;
}

/**
 * Compteurs des factures en attente, en lecture seule (le tableau de bord ne modifie rien).
 * « À valider » : brouillons dont le mois est terminé (même règle que « Mon mois »).
 */
export function resumeFactures(
  nbBrouillonsValidables: number,
  validees: readonly { type: string; statut: string }[],
): ResumeFactures {
  const factures = validees.filter(f => f.type === 'facture');
  return {
    aValider: nbBrouillonsValidables,
    enRetard: factures.filter(f => f.statut === 'en_retard').length,
    nonReglees: factures.filter(f => f.statut === 'validee' || f.statut === 'envoyee').length,
  };
}

export interface Astuce {
  cle: string;
  texte: string;
  action: string;
  lien: string;
}

/** Une astuce à la fois, qu'on peut écarter : on apprend Horizon en s'en servant. */
export const ASTUCES: Astuce[] = [
  // lien « action:dictee » : le tableau de bord ouvre directement « Dicter une séance : pour qui ? ».
  { cle: 'dictee', texte: 'Juste après une séance, touchez « Dicter une séance » et parlez deux minutes : Horizon rédige le compte rendu et coche les exercices faits.', action: 'Essayer maintenant', lien: 'action:dictee' },
  { cle: 'comparaison', texte: 'Dès le deuxième bilan, « Évolution » sur la fiche montre les progrès test par test : un bon support à montrer à la personne et à son médecin.', action: 'Voir mes bénéficiaires', lien: '/#beneficiaires' },
  { cle: 'bibliotheque', texte: 'Vos programmes partent de la bibliothèque d’exercices : enregistrez un programme comme modèle pour le réutiliser en un clic.', action: 'Ouvrir la bibliothèque', lien: '/bibliotheque' },
  { cle: 'espace', texte: 'Chaque bénéficiaire peut retrouver son programme sur son téléphone, avec un code d’accès : « Espace bénéficiaire » sur sa fiche.', action: 'Voir mes bénéficiaires', lien: '/#beneficiaires' },
  { cle: 'factures', texte: 'Les factures se préparent seules à partir des séances réalisées : confirmez vos séances, puis validez-les en début de mois.', action: 'Ouvrir les factures', lien: '/factures/a-valider' },
];

/** L'astuce du jour : change chaque jour, saute celles déjà écartées ; null quand tout est vu. */
export function astuceDuJour(aujourdhui: string, ecartees: ReadonlySet<string>): Astuce | null {
  const restantes = ASTUCES.filter(a => !ecartees.has(a.cle));
  if (restantes.length === 0) return null;
  const jour = Math.floor(jourUtc(aujourdhui) / JOUR_MS);
  return restantes[jour % restantes.length];
}

// ── Regroupement de « À surveiller » (retour de Lorenzo du 23/11/2026) ─────────────────────
// Avec une vingtaine de bénéficiaires, une pastille par personne remplissait quatre lignes. On
// affiche une pastille par type (« 5 bilans commencés »), qui se déplie sur la liste des noms.

const LIBELLES_GROUPE: Record<TypeATraiter, [string, string]> = {
  douleur: ['douleur signalée', 'douleurs signalées'],
  ressentis: ['bénéficiaire aux ressentis dégradés', 'bénéficiaires aux ressentis dégradés'],
  brouillon: ['bilan commencé', 'bilans commencés'],
  contrat: ['contrat bientôt terminé', 'contrats bientôt terminés'],
  relancer: ['bénéficiaire sans séance depuis 3 semaines', 'bénéficiaires sans séance depuis 3 semaines'],
};

// Santé d'abord, puis l'administratif.
const ORDRE_GROUPES: TypeATraiter[] = ['douleur', 'ressentis', 'brouillon', 'contrat', 'relancer'];

interface GroupeASurveiller {
  type: TypeATraiter;
  gravite: 'haute' | 'normale';
  /** « 5 bilans commencés », « 1 contrat bientôt terminé » */
  libelle: string;
  elements: ElementATraiter[];
}

export function regrouperASurveiller(elements: readonly ElementATraiter[]): GroupeASurveiller[] {
  return ORDRE_GROUPES.flatMap(type => {
    const du = elements.filter(e => e.type === type);
    if (du.length === 0) return [];
    const [un, plusieurs] = LIBELLES_GROUPE[type];
    return [{
      type,
      gravite: du.some(e => e.gravite === 'haute') ? 'haute' as const : 'normale' as const,
      libelle: `${du.length} ${du.length > 1 ? plusieurs : un}`,
      elements: du,
    }];
  });
}
