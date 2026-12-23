// ── Logique pure du déplacement/édition/suppression manuelle d'une séance ────
// Extrait de PlanningGrilleView.tsx pour être testable sans rendu React : ces
// fonctions ne font AUCUN appel réseau, elles calculent seulement un plan
// d'opérations (update/delete) à exécuter. Par construction du type
// OperationSeance, une création (insert) est structurellement impossible à
// produire depuis ce module — la garantie « jamais d'INSERT » est donc
// vérifiable à la lecture du type, pas seulement par test.
import type { Seance } from '../types';
import { addMinutes, dateDansMemeSemaine, trouveChevauchement, trouverSerieRecurrente } from '../utils/horaires';

export interface MiseAJourSeance {
  date: string;
  heureDebut: string;
  heureFin: string;
  dureeMinutes: number;
  statut: Seance['statut'];
  // Raison d'annulation (facultative) — n'a de sens que si statut === 'annulee'.
  // Absents (undefined) sinon, pour ne jamais laisser traîner une ancienne
  // raison quand une séance repasse à un autre statut.
  motifAnnulation?: Seance['motifAnnulation'];
  motifAnnulationDetail?: string;
  // Catégorie (couleur) : clé ABSENTE = ne pas y toucher (restauration, report…) ; clé présente
  // mais undefined = retirer la catégorie. D'où le `in` aux endroits qui recopient ces champs.
  categorieId?: string;
  // Notes et objectif : propres à UNE séance, jamais recopiés sur la série (planActionSurSelection
  // ne les reprend pas). Pour la séance de référence d'une édition de série, voir
  // avecInfosDeLaReference.
  notes?: string;
  objectif?: string;
  // Rattachement d'une séance restée sans contrat (ModalEditSeance, 14/11/2026). Clé ABSENTE = ne pas
  // toucher au contrat. Propre à LA séance éditée : jamais recopié sur une série (planActionSurSelection
  // ne le reprend pas), seule la séance de référence le reçoit (avecInfosDeLaReference).
  contratId?: string;
}

export type OperationSeance =
  | { type: 'update'; id: string; updates: Partial<Seance> }
  | { type: 'delete'; id: string };

interface ConflitPlan {
  date: string;
  occupePar: string; // participantId de la séance déjà en place
}

export type PlanSerie =
  | { ok: true; operations: OperationSeance[] }
  | { ok: false; conflits: ConflitPlan[] };

// Toutes les occurrences futures (celle-ci incluse) du même créneau récurrent
// que `reference` — jamais l'historique (date < reference.date).
export function calculerFutures(seances: Seance[], reference: Seance): Seance[] {
  return trouverSerieRecurrente(seances, reference).filter(m => m.date >= reference.date);
}

export function estDeplacementNoop(seance: Seance, nouvelleDate: string, heureDebut: string, heureFin: string): boolean {
  return nouvelleDate === seance.date && heureDebut === seance.heureDebut && heureFin === seance.heureFin;
}

// ── Déplacement ───────────────────────────────────────────────────────────────

export function planDeplacerUnique(seance: Seance, nouvelleDate: string, heureDebut: string, heureFin: string): OperationSeance {
  return { type: 'update', id: seance.id, updates: { date: nouvelleDate, heureDebut, heureFin } };
}

// Déplace toutes les `futures` vers le jour de la semaine `dowCible`, chacune
// dans SA PROPRE semaine d'origine (jamais la même date pour toutes — voir
// dateDansMemeSemaine). heureFin recalculée sur la durée propre de chaque
// occurrence (pas celle de l'occurrence glissée), au cas où elles diffèrent
// déjà. Vérifie tous les conflits AVANT de renvoyer la moindre opération :
// si une seule semaine bloque, aucune opération n'est renvoyée (tout ou rien).
export function planDeplacerSerie(
  seances: Seance[],
  futures: Seance[],
  dowCible: number,
  heureDebut: string,
  accepterConflits = false,
): PlanSerie {
  return planActionSurSelection(seances, futures.map(f => f.id), { type: 'deplacer', dowCible, heureDebut }, accepterConflits);
}

// ── Édition ───────────────────────────────────────────────────────────────────

export function planEditerUnique(seance: Seance, updates: MiseAJourSeance): OperationSeance {
  return { type: 'update', id: seance.id, updates };
}

// Comme planDeplacerSerie, mais applique aussi durée/statut uniformément (une
// édition manuelle porte explicitement sur ces champs, contrairement à un
// simple déplacement qui ne doit toucher que jour/heure).
export function planEditerSerie(
  seances: Seance[],
  futures: Seance[],
  dowCible: number,
  updates: MiseAJourSeance,
  accepterConflits = false,
): PlanSerie {
  return planActionSurSelection(seances, futures.map(f => f.id), { type: 'editer', dowCible, updates }, accepterConflits);
}

// Une édition portée sur une série ne recopie ni les notes ni l'objectif sur les autres séances, mais
// la séance sur laquelle le praticien a cliqué doit les garder. On les ajoute à SON opération plutôt
// que de relancer un second modifierSeance : deux écritures successives sur la même séance partiraient
// de la même copie locale et la seconde annulerait la première.
export function avecInfosDeLaReference(operations: OperationSeance[], seanceRefId: string, updates: MiseAJourSeance): OperationSeance[] {
  return operations.map(op => op.type === 'update' && op.id === seanceRefId
    ? { ...op, updates: { ...op.updates, notes: updates.notes, objectif: updates.objectif, ...('contratId' in updates ? { contratId: updates.contratId } : {}) } }
    : op);
}

// ── Suppression ────────────────────────────────────────────────────────────────

export function planSupprimerUnique(seance: Seance): OperationSeance {
  return { type: 'delete', id: seance.id };
}

export function planSupprimerSerie(futures: Seance[]): OperationSeance[] {
  return futures.map(f => ({ type: 'delete', id: f.id }));
}

// ── Sélection explicite ────────────────────────────────────────────────────────
// Généralisation de planDeplacerSerie/planEditerSerie/planSupprimerSerie : au
// lieu d'un critère "toutes les futures", prend une liste d'ids choisis à la
// main (case à cocher par occurrence dans ModalChoixSerie, option
// "Sélectionner les séances concernées"). planDeplacerSerie/planEditerSerie
// sont maintenant de simples appels à cette fonction avec
// futures.map(f => f.id) comme sélection — même comportement qu'avant,
// logique de conflit non dupliquée.
//
// Suite à l'incident du 07/07/2026 (14 séances d'un bénéficiaire annulées d'un coup via
// "et les suivantes" alors que 2 seulement étaient voulues) : cette option
// intermédiaire permet de cocher précisément un sous-ensemble non contigu
// (ex : la 1ère et la 3ème occurrence, pas la 2ème) plutôt que tout ou rien.
type ActionSeance =
  | { type: 'deplacer'; dowCible: number; heureDebut: string }
  | { type: 'editer'; dowCible: number; updates: MiseAJourSeance }
  | { type: 'supprimer' };

export function planActionSurSelection(
  seances: Seance[],
  idsSelectionnes: string[],
  action: ActionSeance,
  /** Le praticien a vu les conflits et confirme (23/12/2026) : comme à la création, Horizon avertit, il décide. */
  accepterConflits = false,
): PlanSerie {
  if (action.type === 'supprimer') {
    return { ok: true, operations: idsSelectionnes.map(id => ({ type: 'delete', id })) };
  }

  const idsSet = new Set(idsSelectionnes);
  const seanceParId = new Map(seances.map(s => [s.id, s]));
  // Ordre de idsSelectionnes préservé (celui dans lequel l'appelant a coché
  // les cases), pas l'ordre de `seances`.
  const selection = idsSelectionnes.map(id => seanceParId.get(id)).filter((s): s is Seance => !!s);
  const autresSeances = seances.filter(s => !idsSet.has(s.id));

  if (action.type === 'deplacer') {
    const cibles = selection.map(f => {
      const date = dateDansMemeSemaine(f.date, action.dowCible);
      const heureFin = addMinutes(action.heureDebut, f.dureeMinutes);
      return { id: f.id, date, heureDebut: action.heureDebut, heureFin };
    });

    const conflits = cibles
      .map(c => ({ c, conflit: trouveChevauchement(autresSeances, { date: c.date, heureDebut: c.heureDebut, heureFin: c.heureFin }) }))
      .filter((x): x is { c: typeof cibles[number]; conflit: Seance } => !!x.conflit);

    if (conflits.length > 0 && !accepterConflits) {
      return { ok: false, conflits: conflits.map(({ c, conflit }) => ({ date: c.date, occupePar: conflit.participantId })) };
    }

    return {
      ok: true,
      operations: cibles.map(c => ({ type: 'update', id: c.id, updates: { date: c.date, heureDebut: c.heureDebut, heureFin: c.heureFin } })),
    };
  }

  // action.type === 'editer'
  const { updates } = action;
  const cibles = selection.map(f => {
    const date = dateDansMemeSemaine(f.date, action.dowCible);
    // Créneau inchangé (statut, catégorie…) : un chevauchement déjà accepté ne doit pas redemander.
    return { id: f.id, date, deplacee: date !== f.date || updates.heureDebut !== f.heureDebut || updates.heureFin !== f.heureFin };
  });

  const conflits = cibles
    .filter(c => c.deplacee)
    .map(c => ({ c, conflit: trouveChevauchement(autresSeances, { date: c.date, heureDebut: updates.heureDebut, heureFin: updates.heureFin }) }))
    .filter((x): x is { c: typeof cibles[number]; conflit: Seance } => !!x.conflit);

  if (conflits.length > 0 && !accepterConflits) {
    return { ok: false, conflits: conflits.map(({ c, conflit }) => ({ date: c.date, occupePar: conflit.participantId })) };
  }

  return {
    ok: true,
    operations: cibles.map(c => ({
      type: 'update',
      id: c.id,
      updates: {
        date: c.date, heureDebut: updates.heureDebut, heureFin: updates.heureFin,
        dureeMinutes: updates.dureeMinutes, statut: updates.statut,
        motifAnnulation: updates.motifAnnulation, motifAnnulationDetail: updates.motifAnnulationDetail,
        ...('categorieId' in updates ? { categorieId: updates.categorieId } : {}),
      },
    })),
  };
}

// ── Options de portée proposées dans la boîte de choix (ModalChoixSerie) ───────
// Toutes les actions proposent les 3 options (unique / série / sélection),
// SAUF l'annulation (action 'editer' avec statut cible 'annulee') qui retire
// 'serie' : "annuler cette séance et toutes les suivantes" a causé
// l'incident du 07/07/2026 (14 séances d'un bénéficiaire annulées d'un coup pour 2
// voulues). planEditerSerie reste utilisable pour les autres statuts
// (édition normale) — seul ce cas précis n'y est plus jamais appelé depuis
// l'UI (voir AgendaV2Page.tsx, handleEnregistrerSeance).
export type OptionPortee = 'unique' | 'serie' | 'selection';

const TOUTES_OPTIONS_PORTEE: OptionPortee[] = ['unique', 'serie', 'selection'];

export function optionsPorteePourAction(action: ActionSeance): OptionPortee[] {
  if (action.type === 'editer' && action.updates.statut === 'annulee') {
    return ['unique', 'selection'];
  }
  return TOUTES_OPTIONS_PORTEE;
}

// ── Exécution ──────────────────────────────────────────────────────────────────
// Seul point d'écriture : boucle sur des opérations déjà décidées. Ne peut
// structurellement pas créer de ligne (le type OperationSeance n'a pas de
// variante 'create', et cette fonction ne reçoit même pas de fonction de
// création en paramètre).
//
// Rend le nombre d'écritures RÉUSSIES (22/12/2026). Il rendait le nombre demandé : après un échec, l'agenda
// affichait l'erreur puis « Séance modifiée », et le praticien pouvait croire sa note enregistrée.
export async function executerOperations(
  operations: OperationSeance[],
  modifierSeance: (id: string, updates: Partial<Seance>) => Promise<boolean>,
  supprimerSeance: (id: string) => Promise<boolean>,
): Promise<number> {
  const resultats = await Promise.all(operations.map(op =>
    op.type === 'update' ? modifierSeance(op.id, op.updates) : supprimerSeance(op.id)
  ));
  return resultats.filter(Boolean).length;
}
