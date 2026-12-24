import { v4 as uuidv4 } from 'uuid';
import type { TypeProgramme, Participant, Bilan, Exercice, NiveauConfig, CategorieExercice, ProgrammeModele } from '../types';
import { JOURS_PROGRAMME as JP } from '../types';
import { planningDepuisLignes, refsDuJour, transformerPlanning, type PlanningSemaine } from './planningSemaine';
import { reglagesExercice } from './reglagesExercice';

// Logique pure du wizard de programme (ProgrammeWizard.tsx), sortie du
// composant en décembre 2026 (lots Q-11/Q-71) pour être testée : copie exacte
// des calculs, aucun changement de comportement.

export interface FormExercice {
  tempId: string;
  nom: string;
  categorie: string;
  description: string;
  conseilSecurite: string;
  mode: 'reps' | 'duree' | 'total';
  series: number;
  repetitions: number;
  dureeSecondes: number;
  charge?: string;
  recuperationSecondes?: number;
  exerciceId?: string;
  niveau?: '1' | '2' | '3';
}

export interface FormSeance {
  tempId: string;
  nom: string;
  exercices: FormExercice[];
}

export interface WizardData {
  nom: string;
  type: TypeProgramme;
  objectif: string;
  objectifSeancesAutonomes: string;
  messageMotivation: string;
  seances: FormSeance[];
  planning: PlanningSemaine;
}

export const EMPTY_WIZARD: WizardData = {
  nom: '',
  type: 'domicile',
  objectif: '',
  objectifSeancesAutonomes: '',
  messageMotivation: '',
  seances: [],
  planning: {},
};

export function newExercice(): FormExercice {
  return {
    tempId: uuidv4(),
    nom: '',
    categorie: 'Équilibre',
    description: '',
    conseilSecurite: '',
    mode: 'reps',
    series: 3,
    repetitions: 10,
    dureeSecondes: 30,
  };
}

function newSeance(label: string): FormSeance {
  return { tempId: uuidv4(), nom: label, exercices: [] };
}

// ── Bibliothèque ──────────────────────────────────────────────────────────────

export const CAT_DB_TO_LABEL: Record<string, string> = {
  equilibre: 'Équilibre', force: 'Force', mobilite: 'Souplesse',
  souplesse: 'Souplesse', endurance: 'Endurance', memoire: 'Coordination',
};

const CAT_TO_DB: Record<string, string[]> = {
  'Équilibre':    ['equilibre'],
  'Force':        ['force'],
  'Endurance':    ['endurance'],
  'Souplesse':    ['souplesse', 'mobilite'],
  'Coordination': ['memoire'],
};

/** Mode de quantité déduit de la configuration d'un niveau de la bibliothèque. */
export function modeDepuisNiveau(cfg: Pick<NiveauConfig, 'series' | 'repetitions'>): 'reps' | 'duree' | 'total' {
  return cfg.repetitions != null ? 'reps' :
    cfg.series > 1 ? 'duree' : 'total';
}

export function defaultsFromLibrary(ex: Exercice, niveau: '1' | '2' | '3' = '2'): Omit<FormExercice, 'tempId'> {
  const c = ex.categorie;
  const cfg = ex.niveau_config?.[niveau];
  if (cfg) {
    const mode = modeDepuisNiveau(cfg);
    return {
      nom: ex.nom,
      categorie: CAT_DB_TO_LABEL[c] ?? 'Équilibre',
      description: ex.description ?? '',
      conseilSecurite: ex.consigneSecurite ?? '',
      mode,
      series: cfg.series,
      repetitions: cfg.repetitions ?? 10,
      dureeSecondes: cfg.duree_secondes ?? 30,
      exerciceId: ex.id,
      niveau,
    };
  }
  const isTotal = c === 'endurance' || c === 'memoire';
  const isDuree = c === 'equilibre' || c === 'souplesse' || c === 'mobilite';
  return {
    nom: ex.nom,
    categorie: CAT_DB_TO_LABEL[c] ?? 'Équilibre',
    description: ex.description ?? '',
    conseilSecurite: ex.consigneSecurite ?? '',
    mode: isTotal ? 'total' : isDuree ? 'duree' : 'reps',
    series: isTotal ? 1 : 3,
    repetitions: 10,
    dureeSecondes: isDuree ? 30 : 60,
    exerciceId: ex.id,
    niveau,
  };
}

type ParticipantPourNiveau = Pick<Participant, 'profilHandicap'> & { bilans?: Pick<Bilan, 'date' | 'tug3m'>[] };

export function defaultNiveauForPatient(participant?: ParticipantPourNiveau): '1' | '2' | '3' {
  if (!participant) return '2';
  const bilansSorted = [...(participant.bilans ?? [])].sort((a, b) => b.date.localeCompare(a.date));
  const latestTug = bilansSorted.find(b => b.tug3m != null)?.tug3m;
  if (latestTug != null && latestTug > 20) return '1';
  if (participant.profilHandicap === 'fauteuil_roulant' || participant.profilHandicap === 'avc_hemiplegie') return '1';
  return '2';
}

export function filtrerExercices(exercices: Exercice[], search: string, catFilter: string, profileFilter: string): Exercice[] {
  return exercices.filter(ex => {
    if (search) {
      const q = search.toLowerCase();
      if (!ex.nom.toLowerCase().includes(q) && !(ex.description ?? '').toLowerCase().includes(q)) return false;
    }
    if (catFilter !== 'Tous') {
      const allowed = CAT_TO_DB[catFilter] ?? [];
      if (!allowed.includes(ex.categorie)) return false;
    }
    if (profileFilter !== 'tous') {
      if (ex.profilsCompatibles && ex.profilsCompatibles.length > 0) {
        if (!ex.profilsCompatibles.includes(profileFilter as 'fauteuil_roulant' | 'avc_hemiplegie' | 'parkinson' | 'sep')) return false;
      }
    }
    return true;
  });
}

/** Catégorie de la base à partir du libellé du formulaire ('equilibre' à défaut). */
export function categorieDbDepuisLibelle(libelle: string): CategorieExercice {
  return (Object.keys(CAT_DB_TO_LABEL).find(k => CAT_DB_TO_LABEL[k] === libelle) ?? 'equilibre') as CategorieExercice;
}

// ── Étape 2 : blocs de séance et exercices ────────────────────────────────────
// Chaque fonction renvoie le patch transmis à onChange, comme le faisait Step2.

export function patchMajSeance(data: WizardData, idx: number, patch: Partial<FormSeance>): Partial<WizardData> {
  const seances = data.seances.map((s, i) => i === idx ? { ...s, ...patch } : s);
  return { seances };
}

export function patchAjouterSeance(data: WizardData): Partial<WizardData> {
  const label = `Séance ${String.fromCharCode(65 + data.seances.length)}`;
  return { seances: [...data.seances, newSeance(label)] };
}

// Un jour planifié sur le bloc supprimé repasse en repos.
export function patchSupprimerSeance(data: WizardData, idx: number): Partial<WizardData> {
  const seances = data.seances.filter((_, i) => i !== idx);
  const removedTempId = data.seances[idx].tempId;
  const planning = transformerPlanning(data.planning, refs => refs.filter(r => r !== removedTempId));
  return { seances, planning };
}

export function patchAjouterExercice(data: WizardData, seanceIdx: number, ex: FormExercice): Partial<WizardData> {
  const seances = data.seances.map((s, i) =>
    i === seanceIdx ? { ...s, exercices: [...s.exercices, ex] } : s
  );
  return { seances };
}

export function patchMajExercice(data: WizardData, seanceIdx: number, exIdx: number, patch: Partial<FormExercice>): Partial<WizardData> {
  const seances = data.seances.map((s, i) => {
    if (i !== seanceIdx) return s;
    return { ...s, exercices: s.exercices.map((e, j) => j === exIdx ? { ...e, ...patch } : e) };
  });
  return { seances };
}

export function patchSupprimerExercice(data: WizardData, seanceIdx: number, exIdx: number): Partial<WizardData> {
  const seances = data.seances.map((s, i) => {
    if (i !== seanceIdx) return s;
    return { ...s, exercices: s.exercices.filter((_, j) => j !== exIdx) };
  });
  return { seances };
}

/**
 * Monte (-1) ou descend (+1) un exercice. Au bord de son bloc, il passe dans le bloc voisin : les mêmes flèches
 * suffisent pour changer de bloc (Pierre, 24/12/2026). Sans effet tout en haut et tout en bas.
 */
export function patchDeplacerExercice(data: WizardData, seanceIdx: number, exIdx: number, sens: -1 | 1): Partial<WizardData> {
  const seances = data.seances.map(s => ({ ...s, exercices: [...s.exercices] }));
  const bloc = seances[seanceIdx].exercices;
  const cible = exIdx + sens;
  if (cible >= 0 && cible < bloc.length) {
    [bloc[exIdx], bloc[cible]] = [bloc[cible], bloc[exIdx]];
    return { seances };
  }
  const voisin = seances[seanceIdx + sens]?.exercices;
  if (!voisin) return {};
  const [ex] = bloc.splice(exIdx, 1);
  if (sens === 1) voisin.unshift(ex); else voisin.push(ex);
  return { seances };
}

/** Copie un exercice juste après lui, réglages compris. */
export function patchDupliquerExercice(data: WizardData, seanceIdx: number, exIdx: number): Partial<WizardData> {
  return {
    seances: data.seances.map((s, i) => i !== seanceIdx ? s : {
      ...s, exercices: s.exercices.flatMap((e, j) => j === exIdx ? [e, { ...e, tempId: uuidv4() }] : [e]),
    }),
  };
}

/** Met un autre exercice à la même place. Nouvel identifiant : l'historique de l'ancien ne passe pas au nouveau. */
export function patchRemplacerExercice(data: WizardData, seanceIdx: number, exIdx: number, ex: FormExercice): Partial<WizardData> {
  return {
    seances: data.seances.map((s, i) => i !== seanceIdx ? s : { ...s, exercices: s.exercices.map((e, j) => j === exIdx ? ex : e) }),
  };
}

/** Monte (-1) ou descend (+1) un bloc entier. Les jours prévus le suivent. */
export function patchDeplacerSeance(data: WizardData, idx: number, sens: -1 | 1): Partial<WizardData> {
  const cible = idx + sens;
  if (cible < 0 || cible >= data.seances.length) return {};
  const seances = [...data.seances];
  [seances[idx], seances[cible]] = [seances[cible], seances[idx]];
  return { seances };
}

/** Copie un bloc et ses exercices juste après lui. Ses jours restent à choisir. */
export function patchDupliquerSeance(data: WizardData, idx: number): Partial<WizardData> {
  const s = data.seances[idx];
  const copie: FormSeance = { tempId: uuidv4(), nom: `${s.nom} (copie)`, exercices: s.exercices.map(e => ({ ...e, tempId: uuidv4() })) };
  return { seances: [...data.seances.slice(0, idx + 1), copie, ...data.seances.slice(idx + 1)] };
}

// ── Séances reprises d'un modèle ──────────────────────────────────────────────

/** Quantités d'un exercice enregistré → mode du formulaire. */
export function modeDepuisQuantites(ex: { series?: number | null; dureeSecondes?: number | null }): FormExercice['mode'] {
  if (ex.dureeSecondes == null) return 'reps';
  return ex.series == null ? 'total' : 'duree';
}

/** Forme commune à « Mes modèles » (versSeancesModele) et aux modèles Horizon (versDonneesModele). */
export interface SeancesModele {
  seances: { tempId: string; nom: string; exercices: { nom: string; categorie?: string; description?: string; conseilSecurite?: string; series?: number; repetitions?: number; dureeSecondes?: number; charge?: string; recuperationSecondes?: number; exerciceId?: string; niveau?: '1' | '2' | '3' }[] }[];
  planning: PlanningSemaine;
}

/** Un modèle enregistré, séances et exercices dans l'ordre. */
export function versSeancesModele(modele: ProgrammeModele): SeancesModele {
  const ordonner = <T extends { ordre: number }>(l: readonly T[]) => [...l].sort((a, b) => a.ordre - b.ordre);
  return {
    seances: ordonner(modele.seances).map(s => ({ tempId: s.id, nom: s.nom, exercices: ordonner(s.exercices) })),
    planning: planningDepuisLignes(modele.planning),
  };
}

const versFormExercice = (ex: SeancesModele['seances'][number]['exercices'][number]): FormExercice => ({
  ...newExercice(),
  nom: ex.nom,
  categorie: ex.categorie ?? 'Équilibre',
  description: ex.description ?? '',
  conseilSecurite: ex.conseilSecurite ?? '',
  mode: modeDepuisQuantites(ex),
  series: ex.series ?? 3,
  repetitions: ex.repetitions ?? 10,
  dureeSecondes: ex.dureeSecondes ?? 30,
  charge: ex.charge,
  recuperationSecondes: ex.recuperationSecondes,
  exerciceId: ex.exerciceId,
  niveau: ex.niveau,
});

/**
 * Ajoute les séances d'un modèle à la suite (Pierre, 21/12/2026 : « ajouter un bloc »). Rien de ce qui est déjà saisi
 * ne change : le modèle ne prend que ses jours encore libres. Copies indépendantes, avec de nouveaux identifiants.
 */
export function patchAjouterModele(data: WizardData, modele: SeancesModele): Partial<WizardData> {
  const nouvelles = new Map(modele.seances.map(s => [s.tempId, { tempId: uuidv4(), nom: s.nom, exercices: s.exercices.map(versFormExercice) }]));
  const planning = transformerPlanning(data.planning, (refs, jour) => refs.length > 0 ? refs
    : refsDuJour(modele.planning, jour).flatMap(r => nouvelles.get(r)?.tempId ?? []));
  return { seances: [...data.seances, ...nouvelles.values()], planning };
}

/** Séances placées sur aucun jour : le bénéficiaire ne les voit jamais dans « Aujourd'hui ». */
export const seancesSansJour = (data: Pick<WizardData, 'seances' | 'planning'>): FormSeance[] =>
  data.seances.filter(s => !JP.some(j => refsDuJour(data.planning, j).includes(s.tempId)));

// ── Navigation et récapitulatif ───────────────────────────────────────────────

/** Message bloquant le passage à l'étape suivante, ou null. */
export function erreurEtape(step: number, data: WizardData, estModele?: boolean): string | null {
  if (step === 1 && !data.nom.trim()) {
    return estModele ? 'Donnez un nom au modèle' : 'Donnez un nom au programme';
  }
  if (step === 2 && data.seances.some(s => !s.nom.trim())) {
    return 'Donnez un nom à chaque bloc de séance';
  }
  return null;
}

/** Première étape à corriger avant d'enregistrer, ou null. On peut enregistrer depuis n'importe quelle étape. */
export function premiereErreur(data: WizardData, estModele?: boolean): { step: number; message: string } | null {
  for (const step of [1, 2, 3]) {
    const message = erreurEtape(step, data, estModele);
    if (message) return { step, message };
  }
  return null;
}

export function libelleQuantite(ex: Pick<FormExercice, 'mode' | 'series' | 'repetitions' | 'dureeSecondes' | 'charge' | 'recuperationSecondes'>): string {
  const quantite = ex.mode === 'reps' ? `${ex.series} × ${ex.repetitions} rép.` :
    ex.mode === 'duree' ? `${ex.series} × ${ex.dureeSecondes}s` :
    `${ex.dureeSecondes}s`;
  return [quantite, ...reglagesExercice(ex)].join(' · ');
}
