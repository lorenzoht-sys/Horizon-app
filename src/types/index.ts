export interface Bilan {
  id: string;
  date: string;
  type: 'initial' | 'trimestriel';
  trimestre: number;

  equilibre: {
    droite: number | null;
    gauche: number | null;
  };

  chairStand30: number | null;

  handGrip: {
    droite: number | null;
    gauche: number | null;
  };

  tug3m: number | null;

  souplesse: {
    methode: 'debout' | 'assis';
    valeur: number | null;
  };

  tm6: {
    mode?: 'standard' | 'marche_sur_place' | 'stepper';
    distanceMetres: number | null;
    repetitions?: number | null;
    fcAvant: number | null;
    fcApres: number | null;
    fc1min?: number | null;
    fc2min: number | null;
    spo2Avant: number | null;
    spo2Apres: number | null;
    spo21min?: number | null;
    spo22min: number | null;
    borgRPE: number | null;
    dureeMode: 'fixe' | 'libre' | null;
    dureeCibleSecondes: number | null;
    dureeReelleSecondes: number | null;
    nbPauses: number | null;
    dureePausesSecondes: number | null;
    notesPauses: string;
    pausesDetail?: { debutSecondes: number; dureeSecondes: number }[];
    /**
     * Tableau chronologique unique. Ancien format (avant fusion) : 6 entrées sans
     * `kind`, une par minute — voir lib/tm6.ts pour la lecture compatible.
     */
    mesuresParMinute?: { bpm: number | null; spo2: number | null; kind?: 'avant' | 'minute' | 'apres' | 'rec1' | 'rec2' | 'autre'; label?: string }[];
    nbPas?: number | null;
    nbTours?: number | null;
    varianteId?: string | null;
  };

  memoire: {
    scoreImmediat: number | null;
    scoreDiffere: number | null;
    dubois?: {
      rappelImmediatLibre: number | null;
      rappelImmediatIndice: number | null;
      rappelDiffereLibre: number | null;
      rappelDiffereIndice: number | null;
      scoreImmediat: number | null;
      scoreDiffere: number | null;
      scoreMIS: number | null;
    };
  };

  apley?: {
    haut_d: string | null;
    haut_g: string | null;
    bas_d: string | null;
    bas_g: string | null;
    score: number | null;
    notes: string;
    /**
     * Mesure en centimètres signés (demande de Pierre, 23/11/2026) : négatif si les doigts ne se
     * touchent pas, 0 s'ils se touchent, positif s'ils se chevauchent. Deux positions, gardées
     * séparément. Absentes des bilans saisis avant : leurs niveaux (haut_d…) restent tels quels,
     * jamais convertis (aucune correspondance fiable entre niveau et centimètres).
     */
    cmDroiteDessus?: number | null;
    cmGaucheDessus?: number | null;
  };
  tinetti?: TinettiData;
  berg?: BergData | null;
  mocaScore?: number | null;
  marche10m?: { habituel: number | null; max: number | null } | null;
  adl?: AdlData | null;
  iadl?: IadlData | null;
  douleurEva?: number | null;
  notesProfessionnelles: string;
  objectifsSuivants: string;
  pointsVigilance: string;
  messageClient: string;
  profilEnrichi?: ProfilEnrichi;
  bilanInitialData?: BilanInitialData;
  notesBilan?: NotesBilan;
  interpretationIA?: InterpretationIA | null;
  /** Résultats explicitement autorisés à être vus par le bénéficiaire —
   *  clé absente ou `false` = caché (défaut : tout caché tant que le
   *  praticien ne coche pas explicitement). Appliqué côté serveur dans
   *  api/patient/me.ts, pas seulement côté affichage. */
  visibleBeneficiaire?: Partial<Record<'equilibre' | 'force' | 'handGrip' | 'mobilite' | 'endurance', boolean>>;
  /**
   * Séance de l'agenda d'où vient ce bilan (bilans.seance_id, 20261201110000). À l'enregistrement, la
   * base passe cette séance en « réalisée » ; « Ouvrir le bilan » sur une séance déjà liée rouvre ce
   * bilan au lieu d'un formulaire vierge.
   */
  seanceId?: string;
}

export interface NotesBilan {
  equilibre?: number;   // 1-5
  force?: number;
  handGrip?: number;
  mobilite?: number;
  souplesse?: number;
  endurance?: number;
  memoire?: number;
}

export interface InterpretationIA {
  textePro: string;
  messageClient: string;
  pointsForts: string[];
  pointsATravail: string[];
  recommandations: string[];
  genereParIA: boolean;
  dateGeneration: string;
}

// ============================================================
// PROFILS PATIENTS — ancien système (conservé pour migration)
// ============================================================

export type ProfilPatient =
  | 'senior_chutes'
  | 'post_operatoire'
  | 'pathologie_chronique'
  | 'adulte_blessure'
  | 'personnalise';

// Nouveau système — tags multiples
export type TagPatient = 'senior' | 'post_op' | 'chronique' | 'adulte_blessure';

export type ProfilHandicap = 'fauteuil_roulant' | 'avc_hemiplegie' | 'parkinson' | 'sep';
export type ProfilPathologie = 'obesite' | 'diabete' | 'prothese_hanche' | 'prothese_genou';

export type TestKey = 'equilibre' | 'chairStand' | 'handGrip' | 'tug' | 'souplesse' | 'tm6' | 'memoire' | 'apley' | 'tinetti' | 'eva' | 'berg' | 'moca' | 'marche10m' | 'adl';

// ── Berg Balance Scale ────────────────────────────────────────────────────────
export type BergScore = 0 | 1 | 2 | 3 | 4;
export interface BergData {
  items: (BergScore | null)[];
}

// ── ADL / IADL (Katz) ────────────────────────────────────────────────────────
export interface AdlData {
  bain: boolean;
  habillage: boolean;
  toilette: boolean;
  transfert: boolean;
  continence: boolean;
  alimentation: boolean;
}

export interface IadlData {
  telephone: boolean;
  courses: boolean;
  cuisine: boolean;
  menage: boolean;
  linge: boolean;
  transport: boolean;
  medicaments: boolean;
  argent: boolean;
}

// ============================================================
// TEST DE TINETTI (POMA) — équilibre & marche
// ============================================================

export interface TinettiEquilibre {
  assis: 0 | 1 | null;
  leverChaise: 0 | 1 | 2 | null;
  tentativesLever: 0 | 1 | 2 | null;
  deboutImmediat: 0 | 1 | 2 | null;
  deboutStable: 0 | 1 | 2 | null;
  pousseeSternale: 0 | 1 | 2 | null;
  yeuxFermes: 0 | 1 | null;
  pivotContinuite: 0 | 1 | null;
  pivotStabilite: 0 | 1 | null;
  sasseoir: 0 | 1 | 2 | null;
}

export interface TinettiMarche {
  initiation: 0 | 1 | null;
  pasDroit: 0 | 1 | 2 | null;
  pasGauche: 0 | 1 | 2 | null;
  symetrie: 0 | 1 | null;
  continuite: 0 | 1 | null;
  trajectoire: 0 | 1 | 2 | null;
  tronc: 0 | 1 | 2 | null;
  baseMarche: 0 | 1 | null;
}

export interface TinettiData {
  equilibre: TinettiEquilibre;
  marche: TinettiMarche;
  notes: string;
}

type TypeQuestion = 'texte' | 'note' | 'oui_non';

interface QuestionPerso {
  id: string;
  label: string;
  type: TypeQuestion;
  repeter: boolean;
  valeur: string | number | boolean | null;
}

export interface ProfilEnrichi {
  chutes12mois: number | null;
  chutesAvecBlessure: boolean | null;
  peurDeTomber: number | null;
  douleursNiveau: number | null;
  douleursLocalisation: string;
  nbMedicaments: number | null;
  anticoagulants: boolean | null;
  activiteHebdoHeures: number | null;
  sedentariteHeures: number | null;
  objectifsPersonnels: string;
  motivationScore: number | null;
  autresInfos: string;
  questionsPerso: QuestionPerso[];
}

// ============================================================
// BILAN INITIAL
// ============================================================

export interface BilanInitialData {
  formulaireFlat?: {
    data: Record<string, any>;
    reponsesClés: Record<string, 'oui' | 'non' | null>;
  };
}

// ── RGPD ─────────────────────────────────────────────────────────────────────

export interface RgpdConsent {
  consentementDate: string;
  consentementObtenu: boolean;
  droitAcces: boolean;
  droitRectification: boolean;
  droitEffacement: boolean;
  // 'declare_import' : consentement déclaré par le praticien dans la colonne
  // « Consentement RGPD » de l'import Excel — le mode réel n'est pas connu.
  methodeConsentement: 'oral_note' | 'ecrit' | 'numerique' | 'declare_import';
}

export type Direction = 'up' | 'down' | 'equal' | 'first';

export interface DeltaResult {
  current: number | null;
  previous: number | null;
  delta: number | null;
  direction: Direction;
  lowerIsBetter: boolean;
  isPositive: boolean;
}

// ============================================================
// EXERCICES & PROGRAMME
// ============================================================

export type CategorieExercice = 'equilibre' | 'force' | 'mobilite' | 'souplesse' | 'endurance' | 'memoire';

// Familles « métier » de la bibliothèque (chantier bibliothèque Mouv'APA, 2026-10-25). Elles servent
// au filtrage et à l'affichage, EN PLUS de `categorie` — qui reste la seule valeur lue par l'espace
// patient, les PDF et le parcours de programme (6 valeurs, inchangées). Un exercice peut appartenir à
// plusieurs familles (ex. « Bascule du bassin » : mobilité et Pilates).
export type FamilleExercice =
  | 'renforcement' | 'cardio' | 'mobilite' | 'souplesse' | 'equilibre'
  | 'coordination' | 'cognitif' | 'pilates' | 'respiration' | 'recuperation';

export type MaterielExercice =
  | 'aucun' | 'chaise' | 'mur' | 'elastique' | 'ballon' | 'coussin'
  | 'petits_poids' | 'step' | 'tapis';
export type NiveauExercice = 'debutant' | 'intermediaire' | 'avance';
export type Ressenti = 'bien' | 'moyen' | 'difficile' | 'douleur';

export interface NiveauConfig {
  series: number;
  repetitions: number | null;
  duree_secondes: number | null;
  description: string;
  conseil: string;
}

export interface Exercice {
  id: string;
  nom: string;
  categorie: CategorieExercice;
  description: string;
  consigneSecurite?: string;
  photoUrl?: string;
  videoYoutubeId?: string;
  niveaux: {
    debutant: string;
    intermediaire: string;
    avance: string;
  };
  materielNecessaire?: string;
  dureeEstimeeMinutes: number;
  custom?: boolean;
  profilsCompatibles?: (ProfilHandicap | ProfilPathologie | 'tous')[];
  // Élargi de ProfilHandicap à ProfilHandicap | ProfilPathologie (lot Otago) :
  // profilsCompatibles acceptait déjà les deux depuis l'origine, adaptations
  // était resté limité aux 4 profils handicap. Incohérence de type, pas un
  // choix voulu — aucun exercice n'avait de texte d'adaptation pour
  // diabete/obesite/prothese_genou/prothese_hanche avant ce lot.
  adaptations?: Partial<Record<ProfilHandicap | ProfilPathologie, string>>;
  positionRequise?: 'debout' | 'assis' | 'couche' | 'fauteuil' | 'tous';
  niveauMobilite?: 'minimal' | 'modere' | 'complet';
  reference?: string;
  niveau_config?: {
    "1": NiveauConfig;
    "2": NiveauConfig;
    "3": NiveauConfig;
  };
  // ── Champs facultatifs de la bibliothèque Mouv'APA (absents des exercices historiques) ──
  familles?: FamilleExercice[];
  materiels?: MaterielExercice[];
  objectif?: string;
  /** Consigne respiratoire (systématique pour les exercices Pilates). */
  respiration?: string;
  varianteFacile?: string;
  varianteDifficile?: string;
  /** Exclu du catalogue envoyé à la génération de programme par IA : le prompt a un plafond de
   *  taille (api/_lib/guard.ts, verrouillé par genererProgrammeIA.test.ts) que l'ajout de la
   *  bibliothèque Mouv'APA ferait dépasser. L'exercice reste dans la bibliothèque et les modèles. */
  horsCatalogueIA?: boolean;
}

export interface DossierExercice {
  id: string;
  nom: string;
  ordre: number;
}

// ── Rattachement exercice ↔ dossier (base ou personnalisé) ─────────────────
// Table dossier_exercice_membres (20260718_dossier_exercice_membres.sql) —
// remplace l'ancien rangement par exercices_personnalises.dossier_id (colonne
// retirée le 2026-12-12, 20261212100000_retrait_colonnes_mortes.sql). exerciceRef est l'id EXERCICES_BASE
// (ex. 'eq-unipodal') ou l'uuid exercices_personnalises.id selon typeExercice.
// Un même exercice peut appartenir à plusieurs dossiers (multi-dossier assumé).

export type TypeExerciceRef = 'base' | 'personnalise';

export interface DossierExerciceMembre {
  id: string;
  dossierId: string;
  exerciceRef: string;
  typeExercice: TypeExerciceRef;
  ordre: number;
}

export interface ExerciceProgramme {
  exerciceId: string;
  niveau: NiveauExercice;
  series: number;
  repetitions?: number;
  dureeSecondes?: number;
  pauseSecondes: number;
  frequenceParSemaine: number[];
  notePersonnalisee?: string;
  ordre: number;
}

// ============================================================
// ACTIVITÉS HORS PROGRAMME — tests étalons & exercices libres
// ============================================================

/** Catalogue figé en code (src/data/testsEtalons.ts) — pas de création libre par le praticien en V1. */
export interface TestEtalon {
  id: string;
  nom: string;
  dureeSecondes: number;
  unite: string; // ex: 'répétitions', 'pas'
  consigne: string;
  consigneSecurite: string;
}

export interface SuiviJour {
  exerciceId: string;
  fait: boolean;
  ressenti?: Ressenti;
  notePatient?: string;
}

export interface SuiviSemaine {
  semaine: string;
  jours: Record<string, SuiviJour[]>;
}

export interface Programme {
  id: string;
  participantId: string;
  dateCreation: string;
  dateDebut: string;
  dateFin?: string;
  titre: string;
  objectif: string;
  messageMotivation: string;
  exercices: ExerciceProgramme[];
  actif: boolean;
  suiviSemaines: SuiviSemaine[];
}

// ── ZONES GÉOGRAPHIQUES ───────────────────────────────────────────────────────

export const COULEURS_ZONES = [
  '#1A5F9E', 'var(--color-teal)', '#F59E0B', '#3B6D11', '#8B5CF6', '#EF4444',
];

export interface ZoneGeographique {
  id: string;
  nom: string;
  couleur: string;
  participantIds: string[];
  centroide: { lat: number; lng: number };
  joursAssignes: JourSemaine[];
}

// ── AGENDA & TOURNÉE ──────────────────────────────────────────────────────────

export type JourSemaine = 'lun' | 'mar' | 'mer' | 'jeu' | 'ven' | 'sam';
export type CreneauPreference = 'matin' | 'apres-midi' | 'soiree';
export type StatutSeance = 'planifiee' | 'realisee' | 'annulee' | 'reportee';
export type TypeSeance = 'seance' | 'bilan' | 'bilan_initial';

// Raison d'annulation (facultative) — donnée interne au praticien, jamais
// exposée à l'espace bénéficiaire (voir api/patient/me.ts).
export type RaisonAnnulation =
  | 'maladie' | 'vacances' | 'rdv_medical' | 'indisponibilite_personnelle'
  | 'transport' | 'meteo' | 'hospitalisation' | 'autre';

export interface DisponibilitesPatient {
  joursDisponibles: JourSemaine[];
  creneauxPreference: CreneauPreference[];
  contraintes?: string;
  dureeSeanceMinutes: number;
}

export interface Indisponibilite {
  id: string;
  jour: JourSemaine | 'dim';
  heureDebut: string;
  heureFin: string;
  recurrente: boolean;
  label?: string;
}

export type StatutContrat = 'actif' | 'termine' | 'suspendu' | 'a_venir';

// Espacement du cycle de séances : 'semaine' = nbSeancesSemaine séances chaque
// semaine (comportement historique) ; 'deux_semaines'/'trois_semaines' = une
// seule séance (nbSeancesSemaine vaut alors toujours 1), répétée une semaine
// sur deux / sur trois. Le cycle est ancré sur la semaine de dateDebut du
// contrat (cadence fixe — voir estSemaineDue() dans planificateur.ts).
export type PeriodiciteContrat = 'semaine' | 'deux_semaines' | 'trois_semaines';

export interface Contrat {
  id: string;
  participantId: string;
  praticienId?: string;
  dateDebut: string;
  dateFin: string;
  /** Jours de la semaine où une séance a lieu, saisis obligatoirement à la
   * création (ContratNouveauPage.tsx) — même longueur que dureesSeances,
   * dans le même ordre chronologique (lundi → dimanche). Source exclusive du
   * motif hebdomadaire utilisé par le renouvellement automatique
   * (api/_lib/renouvellementContrats.ts) : jamais déduit des séances déjà
   * générées. Peut être vide sur un contrat créé avant cette exigence — voir
   * useContrats.ts (contratsSansJours) pour le signalement de ce cas. */
  joursFixe: (JourSemaine | 'dim')[];
  nbSeancesSemaine: number;
  /** Défaut 'semaine' si absent (contrats créés avant cette fonctionnalité). */
  periodicite?: PeriodiciteContrat;
  heureDebut: string;
  /** Représentatif = dureesSeances[0] — conservé pour les affichages à valeur unique. */
  dureeMinutes: number;
  /** Durée de chaque séance de la semaine, dans l'ordre chronologique (séance 1, séance 2...). */
  dureesSeances: number[];
  statut: StatutContrat;
  notes?: string;
  dateCreation: string;
  /**
   * `contrats.nombre_seances_realisees`, en lecture seule : séances faites hors de l'agenda (contrats
   * repris d'avant Horizon). Plus jamais écrit ni affiché tel quel : la progression se calcule depuis
   * l'agenda (src/lib/progressionContrat.ts, audit du 2026-12-01).
   */
  seancesRealiseesHistorique: number;
  dureeIndeterminee?: boolean;
  /** Date de reprise prévue — n'a de sens que si statut === 'suspendu'.
   * Purement indicative (calcule le point de départ de la régénération à la
   * reprise, voir calculerDebutReprise dans utils/horaires.ts) : le cron de
   * renouvellement ne la lit jamais, il exclut déjà tout contrat suspendu
   * via son filtre statut = 'actif'. */
  dateReprisePrevue?: string;
  /** @deprecated Dépréciée informellement depuis tarifs_contrats (bug 07,
   * 2026-09-17) : plus aucun écran ne lit ni n'écrit ce champ. Le tarif d'un
   * contrat est désormais une suite de versions datées — voir TarifContrat
   * et trouverTarifApplicable() (src/lib/tarifsContrats.ts). Conservée en
   * base et dans ce type pour compatibilité descendante et comme source du
   * backfill initial ; à retirer une fois confirmé qu'aucun usage résiduel
   * n'en dépend. */
  tarifSeance?: number;
  /** Si true, ce contrat est ignoré par le planificateur de tournée (Mode A et
   * B) — le patient reste visible partout ailleurs dans l'app, mais n'est
   * jamais candidaté pour une optimisation automatique. */
  exclureTournee?: boolean;
  /** Présentation des factures de ce contrat (migration 20261028100000) : null = celle du profil de
   * facturation du praticien. Écrite seulement par modifierPresentationFacture (useContrats), jamais
   * par contratToDb : un enregistrement complet du contrat ne doit pas l'écraser. */
  presentationFacture?: 'detaillee' | 'globale' | null;
}

/**
 * Une version datée du tarif d'un contrat (bug 07). Le tarif n'est jamais
 * une valeur unique mutable : chaque changement ferme la version en cours
 * (dateFinValidite) et en ouvre une nouvelle à partir d'aujourd'hui — une
 * ligne existante n'est jamais réécrite (sauf pour la fermer). Voir
 * trouverTarifApplicable() dans src/lib/tarifsContrats.ts, seule fonction du
 * projet qui résout quelle version s'applique à une date de séance donnée.
 */
export interface TarifContrat {
  id: string;
  contratId: string;
  tarifSeance: number;
  fraisDeplacement: number;
  dateDebutValidite: string;
  /** undefined = version actuelle (en cours). */
  dateFinValidite?: string;
  createdAt: string;
}

export type ModeFacturationCours = 'structure' | 'individuel';
export type StatutCoursCollectif = 'planifie' | 'realise' | 'annule';
export type StatutPresenceCours = 'present' | 'absent' | 'excuse';

/**
 * Cours collectif : plusieurs bénéficiaires sur un même créneau (EHPAD/
 * structures). programmeCommunId référence programmes_modeles, jamais
 * programmes — programmes.participantId est obligatoire, incompatible avec
 * un programme commun à un groupe (voir migration
 * 20260917_cours_collectifs.sql).
 */
export interface CoursCollectif {
  id: string;
  praticienId: string;
  /** Obligatoire si modeFacturation === 'structure' (contrainte DB). */
  structureId?: string;
  titre: string;
  date: string;
  heureDebut: string;
  dureeMinutes: number;
  programmeCommunId?: string;
  modeFacturation: ModeFacturationCours;
  statut: StatutCoursCollectif;
  createdAt: string;
}

/**
 * Inscription d'un bénéficiaire à un cours collectif. ressentiBorg/
 * ressentiBienetre reprennent l'échelle de retours_seance (1-10 / 1-5) mais
 * sont saisis par le praticien pendant la prise de présence, pas par le
 * bénéficiaire — retours_seance est verrouillée à l'écriture patient.
 */
export interface ParticipationCoursCollectif {
  id: string;
  coursId: string;
  participantId: string;
  statutPresence: StatutPresenceCours;
  /** Présent en base pour v1, aucune UI ne le renseigne encore. */
  programmeIndividuelId?: string;
  ressentiBorg?: number;
  ressentiBienetre?: number;
  /**
   * Note libre du praticien sur ce participant pour ce cours. INTERNE au
   * praticien : ne jamais l'envoyer au bénéficiaire ni au portail structure
   * (même défaut que seances.notes, corrigé par la PR #68).
   */
  notes?: string;
  /**
   * Ce que le BÉNÉFICIAIRE a annoncé avant le cours (« Je viens » / « Je ne viens pas »).
   * undefined = pas de réponse. Distinct de `statutPresence` (constatée par le praticien).
   * Écrit uniquement par la route patient : le praticien ne le saisit pas à sa place.
   */
  presenceAnnoncee?: PresenceAnnoncee;
  /** Quand le bénéficiaire a donné (ou changé) sa réponse. */
  presenceAnnonceeLe?: string;
  createdAt: string;
}

export type PresenceAnnoncee = 'vient' | 'ne_vient_pas';

export interface Seance {
  id: string;
  participantId: string;
  contratId?: string;
  date: string;
  heureDebut: string;
  heureFin: string;
  dureeMinutes: number;
  type: TypeSeance;
  statut: StatutSeance;
  notes?: string;
  adresse: string;
  coordonnees?: { lat: number; lng: number };
  /** Renseigné uniquement quand statut === 'annulee'. Interne au praticien. */
  motifAnnulation?: RaisonAnnulation;
  /** Texte libre, utilisé seulement quand motifAnnulation === 'autre'. */
  motifAnnulationDetail?: string;
  /**
   * Le bénéficiaire a signalé (depuis son espace) qu'il ne serait pas
   * disponible pour cette séance — horodatage ISO, ou absent si rien
   * signalé. LECTURE SEULE côté praticien : n'écrit jamais `statut`, ne
   * doit jamais être modifié par du code praticien (seanceToDb ne le
   * sérialise pas exprès — voir src/lib/mappers.ts). Seule
   * /api/patient/activite (type "seance-absence") l'écrit.
   */
  absenceSignaleeLe?: string;
  /** Catégorie personnalisée du praticien (couleur de l'agenda) ; absente = couleur par défaut. */
  categorieId?: string;
  /** Objectif de la séance, saisi par le praticien (les notes libres sont dans `notes`). */
  objectif?: string;
  /** Séance posée par la programmation automatique des bilans (bilans_auto), jamais à la main. */
  bilanAuto?: boolean;
}

/**
 * Catégorie de séance propre à un praticien (« Bilan trimestriel », « Séance APA »…).
 * Horizon n'en impose aucune. `estBilan` désigne celle que les bilans automatiques utilisent.
 */
export interface CategorieSeance {
  id: string;
  nom: string;
  couleur: string;
  estBilan: boolean;
}

/** Programmation automatique des bilans d'un bénéficiaire (absente = désactivée). */
/** Suivi des bilans d'un bénéficiaire (30/11/2026) : réguliers, un bilan ponctuel, ou aucun pour l'instant. */
export type SuiviBilans = 'regulier' | 'ponctuel' | 'aucun';

export interface BilansAuto {
  participantId: string;
  /** Pose automatique des bilans dans l'agenda (suivi régulier seulement). */
  actif: boolean;
  frequenceMois: number;
  suivi: SuiviBilans;
  /** AAAA-MM-JJ, en suivi ponctuel. */
  datePonctuel?: string;
}

// Événement d'agenda : distinct d'une séance patient. 'indisponibilite' ici
// désigne un blocage ponctuel à une date précise (ex: rendez-vous médical),
// différent de Indisponibilite qui est récurrent hebdomadaire et sans
// date. 'premier_contact_prospect' = bénéficiaire potentiel sans coordonnées
// complètes (pas encore un Participant).
// Les 3 premières valeurs sont historiques (migration 20260715) — conservées
// pour ne pas invalider les lignes déjà créées, mais plus proposées dans le
// formulaire de création (voir OPTIONS_TYPE_EVENEMENT, AgendaV2Page.tsx), qui
// n'offre désormais que les 5 catégories suivantes, ajoutées par la migration
// 20260810 en même temps que nom/prenom/adresse/telephone/couleur.
export type TypeEvenementAgenda =
  | 'indisponibilite' | 'reunion_professionnelle' | 'premier_contact_prospect'
  | 'bilan' | 'reunion' | 'prospect' | 'lieu_particulier' | 'autre';

export interface EvenementAgenda {
  id: string;
  type: TypeEvenementAgenda;
  titre: string;
  date: string;
  heureDebut: string;
  heureFin: string;
  notes?: string;
  // Identité de contact — tous optionnels, saisis librement (pas de lien
  // avec un Participant existant, contrairement à une séance).
  nom?: string;
  prenom?: string;
  adresse?: string;
  telephone?: string;
  // Couleur d'affichage choisie librement par Pierre (format '#rrggbb'),
  // pas imposée par le type — défaut '#6B7280' côté base (colonne NOT NULL).
  couleur: string;
}

// Coordonnées géographiques d'un participant
export interface Coordonnees {
  lat: number;
  lng: number;
  geocodeeAt: string;           // ISO date du dernier géocodage
  adresseNormalisee?: string;   // adresse retournée par l'API
}

// Participant étendu avec programmes
export interface Participant {
  id: string;
  nom: string;
  prenom: string;
  dateNaissance: string;
  dateCreation: string;
  email?: string;
  telephone?: string;
  pathologie?: string;
  profil?: ProfilPatient;       // legacy — conservé pour migration
  tags?: TagPatient[];           // nouveau système multi-tags
  testsActifs?: TestKey[];
  contexteClinic?: string;
  // Informations complémentaires
  taille?: number;
  poids?: number;
  nomNaissance?: string;
  villeNaissance?: string;
  codePostalNaissance?: string;
  medecinTraitant?: string;
  // Adresse domicile
  adresseRue?: string;
  adresseCodePostal?: string;
  adresseVille?: string;
  // Informations complémentaires (accès domicile)
  codePortail?: string;          // digicode / code portail — distinct de codeAcces (connexion /patient)
  personneContact?: string;      // "Personne à contacter" — texte libre, nom + téléphone
  // Géolocalisation
  coordonnees?: Coordonnees;
  geocodeFailed?: boolean;       // true si le dernier géocodage a échoué
  disponibilites?: DisponibilitesPatient;
  codeAcces?: string;            // code d'accès unique pour /patient (fix-code-acces)
  bilans: Bilan[];
  programmes?: Programme[];
  rgpd?: RgpdConsent;
  profilHandicap?: ProfilHandicap;
  // Profil de vie
  modeDeplacementHabituel?: 'voiture' | 'velo' | 'transports' | 'marche' | 'fauteuil' | 'autre';
  modeDeplacementDetail?: string;
  antecedentsMedicaux?: string;
  antecedentsChirurgicaux?: string;
  allergies?: string;
  traitements?: TraitementPatient[];
  antecedentsMedicauxStructures?: AntecedentMedical[];
  anamnese?: AnamneseData;
  structureId?: string;
  /** Archivage, distinct du statut des contrats : bascule manuelle
   * uniquement (jamais dérivée de l'absence de contrat actif — un
   * bénéficiaire sans contrat actif n'est pas forcément "fini"). Un
   * bénéficiaire archivé n'apparaît plus dans le tableau de bord des actifs :
   * il a sa propre page (/archives, ArchivesPage). Rien n'est supprimé — sa
   * fiche reste ouverte, et ses séances passées restent comptées dans les
   * stats/factures. Règle de séparation : lib/archivage.ts. */
  archive?: boolean;
  dateArchivage?: string;
  activitesSouhaitees?: string[];
  objectifsPatient?: string | string[];
  /** Bénéficiaire facturé en Service à la Personne (décision 3 du 2026-10-20) : exclu de la
   * génération automatique des factures (la base n'en crée aucun brouillon, migration
   * 20261021100000). Faux par défaut (« Hors SAP »). */
  beneficiaireSap?: boolean;
  // Coordonnées bancaires (SAP)
  iban?: string;
  bic?: string;
  droitImage?: boolean;
  // Contrôle de partage avec le bénéficiaire — voir VisibiliteBeneficiaire.
  // Optionnel au niveau du type (les payloads de création n'ont pas encore de
  // ligne DB) : dbToParticipant() garantit toujours une valeur par défaut une
  // fois relu depuis Supabase.
  visibiliteBeneficiaire?: VisibiliteBeneficiaire;
  messageBeneficiaire?: string;
}

// ── STRUCTURES ────────────────────────────────────────────────────────────────

export type TypeStructure = 'ehpad' | 'centre' | 'association' | 'entreprise' | 'autre';
export type FrequenceFacturation = 'mensuelle' | 'bimensuelle' | 'a_la_seance';

export interface Structure {
  id: string;
  praticienId: string;
  nom: string;
  type?: TypeStructure;
  adresse?: string;
  contactNom?: string;
  contactEmail: string;
  contactTelephone?: string;
  tokenAcces: string;
  expiresAt?: string | null;   // null = token émis avant [F-04], sans expiration
  tarifSeance: number;
  frequenceFacturation: FrequenceFacturation;
  actif: boolean;
  createdAt: string;
}

// ── TRAITEMENTS & ANTÉCÉDENTS STRUCTURÉS ─────────────────────────────────────

export type MomentPrise = 'matin' | 'midi' | 'soir' | 'nuit' | 'avant_repas' | 'apres_repas';

export const MOMENTS_PRISE_LABELS: Record<MomentPrise, string> = {
  matin: 'Matin',
  midi: 'Midi',
  soir: 'Soir',
  nuit: 'Nuit',
  avant_repas: 'Avant repas',
  apres_repas: 'Après repas',
};

export interface TraitementPatient {
  id: string;
  nom: string;
  dose?: string;
  frequence?: string; // '1x/jour' | '2x/jour' | '3x/jour' | 'À la demande' | 'Autre'
  moments?: MomentPrise[];
  effetSecondaire?: string;
  date_fin?: string; // null/undefined = en cours, ISO date = arrêté
}

export type TypeAntecedent =
  | 'pathologie_chronique'
  | 'chirurgie'
  | 'fracture'
  | 'prothese'
  | 'hospitalisation'
  | 'accident'
  | 'autre';

export const TYPES_ANTECEDENT_LABELS: Record<TypeAntecedent, string> = {
  pathologie_chronique: '💊 Pathologie chronique',
  chirurgie: '✂️ Chirurgie',
  fracture: '🦴 Fracture',
  prothese: '🦾 Prothèse',
  hospitalisation: '🏥 Hospitalisation',
  accident: '⚡ Accident',
  autre: '📋 Autre',
};

export interface AntecedentMedical {
  id: string;
  titre?: string;
  type: TypeAntecedent;
  /** Autres catégories du même événement (fracture opérée et hospitalisée…) ; `type` reste la principale. */
  typesAssocies?: TypeAntecedent[];
  date?: string;
  localisation?: string;
  consequence?: string;
  douleur?: 'oui' | 'non';
  notes?: string;
}

// ── ANAMNÈSE (état général, hygiène de vie, etc.) ────────────────────────────

export type TypeBlessureChute = 'Fracture' | 'Hématome' | 'Plaie' | 'Hospitalisation' | 'Autre';

export const TYPES_BLESSURE_CHUTE: TypeBlessureChute[] = ['Fracture', 'Hématome', 'Plaie', 'Hospitalisation', 'Autre'];

export interface ChuteDetail {
  id: string;
  dateApprox?: string;          // MM/AAAA
  circonstances?: string;
  blessure?: 'oui' | 'non' | null;
  typeBlessure?: TypeBlessureChute | null;
  detailBlessure?: string;
  confiance?: number | null;    // 1-5
}

export interface ChutesData {
  aChutes?: 'oui' | 'non' | null;
  chutesDetail?: ChuteDetail[];
}

// ── ÉVALUATION GIR (Grille AGGIR) ────────────────────────────────────────────

export interface GIRData {
  mode: 'direct' | 'calcule';
  niveau: number | null;
  methode: 'direct' | 'calcule';
  variables: Record<string, 'A' | 'B' | 'C'>;
}

// ── AUTONOMIE & MODE DE VIE ───────────────────────────────────────────────────

export interface AutonomieData {
  situationVie?: string | null;
  aideADomicile?: 'oui' | 'non' | null;
  aideADomicileTypes?: string[];
  aideADomicileFrequence?: string | null;
  aideADomicileHeures?: number | null;
  /** Ancien choix unique, toujours écrit (résumé texte de `aidesMobilite`) pour les lectures existantes. */
  aideMarche?: string | null;
  /** Aides à la mobilité classées de la plus utilisée à la moins utilisée (25/11/2026, jsonb, sans migration). */
  aidesMobilite?: string[];
  gir?: GIRData | null;
  contactsSante?: ContactSante[];
}

/** Professionnel de santé à contacter (médecin traitant, kiné...) — pour
 *  faciliter l'envoi de comptes-rendus, pas un dossier médical structuré.
 *  `prenom` et `notes` optionnels, ajoutés après coup (bug 06) : un contact
 *  déjà en base sans ces clés reste valide, `nom` seul continue de
 *  s'afficher normalement. */
export interface ContactSante {
  profession: string;
  nom: string;
  prenom?: string;
  telephone?: string;
  email?: string;
  notes?: string;
}

// ── HABITUDES DE VIE ──────────────────────────────────────────────────────────

export interface HabitudesVieData {
  nombreRepas?: string | null;
  hydratation?: string | null;
  qualiteSommeil?: number | null;
  heuresSommeil?: number | null;
  niveauAppetit?: number | null;
  variationPoids?: 'oui' | 'non' | null;
  variationPoidsKg?: number | null;
  tabagisme?: 'oui' | 'non' | null;
}

// ── ACTIVITÉ PHYSIQUE ─────────────────────────────────────────────────────────

export type NiveauActivite = 'Loisir' | 'Compétition' | 'Professionnel';

export interface ActivitePrecedente {
  nom: string;
  periode?: string;
  niveau?: NiveauActivite | null;
}

/** Appréciation d'une activité par le bénéficiaire ; absente = non renseignée (21/12/2026). */
export type AppreciationActivite = 'aime_beaucoup' | 'aime_bien' | 'neutre' | 'naime_pas' | 'naime_pas_du_tout';

/**
 * Une activité de l'historique sportif (21/12/2026, retour de Pierre) : remplace les deux rubriques
 * « pratiquées actuellement » et « pratiquées avant ». Les dates sont libres (« 2018 », « pendant
 * l'enfance », « depuis cinq ans »). Les anciennes saisies sont relues par historiqueActivites().
 */
export interface ActiviteHistorique {
  id: string;
  /** Grande catégorie (« Marche et randonnée ») ; vide pour une activité libre. */
  categorie?: string;
  /** Activité précise (« Marche nordique ») ou libre. */
  nom: string;
  debut?: string;
  fin?: string;
  enCours: boolean;
  niveau?: NiveauActivite | null;
  frequence?: string;
  observations?: string;
  appreciation?: AppreciationActivite;
}

export interface ActivitePhysiqueData {
  niveauActivite?: string | null;
  /** Lu par les écrans d'avant le 21/12/2026 ; réécrit depuis `historique` à chaque enregistrement. */
  activitesActuelles?: string[];
  /** Lu par les écrans d'avant le 21/12/2026 ; réécrit depuis `historique` à chaque enregistrement. */
  activitesPrecedentes?: ActivitePrecedente[];
  materielDisponible?: string[];
  historique?: ActiviteHistorique[];
  /** Activités préférées, la première d'abord (ids de `historique`). */
  classementPreferences?: string[];
}

// ── COGNITION & HUMEUR ────────────────────────────────────────────────────────

export interface CognitionData {
  plaintesMemoire?: 'oui' | 'non' | null;
  plaintesMemoireDepuisQuand?: string;
  plaintesMemoireContexte?: string;
  plaintesMemoireSignalePar?: string | null;
  suiviPsy?: 'oui' | 'non' | null;
  suiviPsyQui?: string | null;
  suiviPsyOu?: string;
  suiviPsyPourquoi?: string;
  suiviPsyDepuisQuand?: string;
  suiviPsyFrequence?: string | null;
  origineDemarche?: string | null;
  /** Précision quand origineDemarche vaut « Autre » (25/11/2026). */
  origineDemarcheDetail?: string;
}

// ── ORGANISATION DES SÉANCES ──────────────────────────────────────────────────

export interface CreneauHoraire {
  debut: string;
  fin: string;
}

export interface OrganisationData {
  joursDisponibles?: string[];
  creneau?: string | null;
  creneauxParJour?: Record<string, CreneauHoraire[]>;
  heureSouhaitee?: string;
  dureeSeance?: string | null;
  contraintes?: string;
  nbSeancesSemaine?: number | null;
  dureesSeances?: number[];
  /** Préférence saisie sur la fiche patient — préremplit periodicite au moment de créer un contrat. */
  periodicite?: PeriodiciteContrat;
}

// ── TESTS RICCI & GAGNON (sédentarité) / FSS (fatigue) ───────────────────────

export type SedentariteReponses = {
  a_sedentarite: number | null;
  b_pratique: 'oui' | 'non' | null;
  b_freq: number | null;
  b_duree: number | null;
  b_effort: number | null;
  c_intensite: number | null;
  c_travaux: number | null;
  c_marche: number | null;
  c_etages: number | null;
};

/** Pathologie avec laquelle le bénéficiaire vit aujourd'hui (21/12/2026) ; tout est facultatif sauf le nom. */
export interface PathologieActuelle {
  id: string;
  nom: string;
  categorie?: string;
  /** Date ou année du diagnostic, si connue. */
  diagnostic?: string;
  /** Ancienneté approximative quand la date est inconnue (« depuis 10 ans »). */
  anciennete?: string;
  severite?: string;
  retentissement?: string;
  limitations?: string;
  precautions?: string;
  observations?: string;
  /** Antécédent « pathologie chronique » d'où elle a été reprise, pour ne pas le reproposer. */
  antecedentOrigine?: string;
}

export interface AntecedentFamilial {
  id: string;
  pathologie: string;
  lien: string;
  precisions?: string;
}

export interface AnamneseData {
  pathologiesActuelles?: PathologieActuelle[];
  antecedentsFamiliaux?: AntecedentFamilial[];
  douleurQuotidienne?: number | null;
  fatigueQuotidienne?: number | null;
  chutes?: ChutesData;
  contreIndications?: 'oui' | 'non' | null;
  contreIndicationsDetail?: string;
  autonomie?: AutonomieData;
  habitudesVie?: HabitudesVieData;
  activitePhysique?: ActivitePhysiqueData;
  sedentariteReponses?: SedentariteReponses;
  sedentariteScore?: number | null;
  sedentariteProfil?: 'inactif' | 'actif' | 'tres_actif' | null;
  fatigueReponses?: (number | null)[];
  fatigueScore?: number | null;
  fatigueProfil?: 'pas_de_fatigue' | 'fatigue_probable' | null;
  cognition?: CognitionData;
  organisation?: OrganisationData;
  // Contrôle de partage — absent/false = caché par défaut, comme
  // Bilan.visibleBeneficiaire (même principe, mais ces deux profils vivent
  // sur l'anamnèse du participant, pas sur un bilan précis : getTestsAutonomie()
  // les lit en priorité depuis participant.anamnese).
  sedentariteVisibleBeneficiaire?: boolean;
  fatigueVisibleBeneficiaire?: boolean;
}

// ── ESPACE PATIENT ────────────────────────────────────────────────────────────

/** Quelles sections de l'espace bénéficiaire sont visibles — stocké en base
 *  (participants.visibilite_beneficiaire), appliqué côté serveur dans
 *  api/patient/me.ts. Anciennement en localStorage (AccesPatient) : ce
 *  stockage était local à l'appareil qui l'écrivait (celui de Pierre), donc
 *  jamais vu par le bénéficiaire sur son propre appareil — corrigé ici. */
export interface VisibiliteBeneficiaire {
  bilans: boolean;
  rdv: boolean;
  programme: boolean;
  /** Message laisse par le praticien au beneficiaire. */
  messagePraticien: boolean;
  /** @deprecated Ancien nom de `messagePraticien`. CONSERVE le temps de la
   *  transition : des lignes en base le portent encore, et tout code deja
   *  deploye le lit. Les deux cles sont maintenues a la meme valeur par
   *  `normaliserVisibilite` (src/lib/mappers.ts). Retire par la migration
   *  de phase 2. */
  messagePierre?: boolean;
  carteSante: boolean;
}

// ── PROGRAMME V2 (structure relationnelle) ────────────────────────────────────

export type TypeProgramme = 'seance' | 'domicile' | 'quotidien' | 'recuperation';
export type JourProgramme = 'lundi' | 'mardi' | 'mercredi' | 'jeudi' | 'vendredi' | 'samedi' | 'dimanche';

export const JOURS_PROGRAMME: JourProgramme[] = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

export const TYPE_PROGRAMME_LABELS: Record<TypeProgramme, string> = {
  domicile:   'Domicile',
  seance:     'Séance avec praticien',
  quotidien:  'Quotidien',
  recuperation: 'Récupération',
};

export const CATEGORIE_EXERCICE_LABELS: string[] = [
  'Équilibre', 'Force', 'Endurance', 'Souplesse', 'Coordination', 'Respiration',
];

export interface ProgrammeExerciceV2 {
  id: string;
  seanceId: string;
  nom: string;
  categorie?: string;
  description?: string;
  conseilSecurite?: string;
  series?: number;
  repetitions?: number;
  dureeSecondes?: number;
  ordre: number;
  exerciceId?: string;
  niveau?: '1' | '2' | '3';
}

export interface ProgrammeSeanceV2 {
  id: string;
  programmeId: string;
  nom: string;
  description?: string;
  ordre: number;
  exercices: ProgrammeExerciceV2[];
}

export interface ProgrammePlanningV2 {
  id: string;
  programmeId: string;
  seanceId: string;
  jour: JourProgramme;
}

export interface ProgrammeV2 {
  id: string;
  participantId: string;
  nom: string;
  objectif?: string;
  messageMotivation?: string;
  type: TypeProgramme;
  actif: boolean;
  createdAt: string;
  seances: ProgrammeSeanceV2[];
  planning: ProgrammePlanningV2[];
  /** Objectif de séances AUTONOMES (réalisées par le patient seul) fixé par le praticien. Distinct du champ texte `objectif` et des séances ENCADRÉES (contrats). */
  objectifSeancesAutonomes?: number;
}

// ── PROGRAMMES MODÈLES (contenu personnel du praticien, sans bénéficiaire) ────
// Structure miroir de ProgrammeSeanceV2/ProgrammeExerciceV2/ProgrammePlanningV2,
// sans participantId. Voir supabase/migrations/20260717_programmes_modeles.sql.

export interface ModeleExercice {
  id: string;
  seanceId: string;
  nom: string;
  categorie?: string;
  description?: string;
  conseilSecurite?: string;
  series?: number;
  repetitions?: number;
  dureeSecondes?: number;
  ordre: number;
}

export interface ModeleSeance {
  id: string;
  modeleId: string;
  nom: string;
  description?: string;
  ordre: number;
  exercices: ModeleExercice[];
}

export interface ModelePlanning {
  id: string;
  modeleId: string;
  seanceId: string;
  jour: JourProgramme;
}

export interface ProgrammeModele {
  id: string;
  nom: string;
  objectif?: string;
  messageMotivation?: string;
  type: TypeProgramme;
  createdAt: string;
  seances: ModeleSeance[];
  planning: ModelePlanning[];
  objectifSeancesAutonomes?: number;
}

export interface Tm6Variante {
  id: string;
  nom: string;
  distanceRef?: number | null;
  typeMesure: 'distance' | 'pas' | 'tours';
  intervalles?: unknown;
  createdAt?: string;
}

