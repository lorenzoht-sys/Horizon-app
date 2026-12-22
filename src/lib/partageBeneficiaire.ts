// Ce qu'un bénéficiaire voit réellement d'un bilan.
//
// ── Pourquoi ce module existe ─────────────────────────────────────────────
//
// Le partage est CACHÉ PAR DÉFAUT (`bilans.visible_beneficiaire`, défaut
// `'{}'::jsonb`) : le praticien partage consciemment plutôt que de devoir
// penser à cacher. C'est le bon défaut pour de la donnée de santé, et il ne
// change pas.
//
// Mais il ne se disait nulle part. Le 2026-09-14, la page « Progrès » de
// l'espace bénéficiaire apparaissait vide quelles que soient les données
// saisies : les bilans étaient bien récupérés, puis chaque résultat mis à
// `null` par `filtrerBilan` (api/patient/me.ts) faute d'avoir été coché. Rien,
// ni côté praticien ni côté bénéficiaire, ne distinguait « aucune donnée » de
// « données présentes, non partagées ».
//
// S'y ajoutait un piège : `participants.visibilite_beneficiaire.progression`,
// activé par défaut et libellé « Graphiques de progression », ne pilotait que
// l'AFFICHAGE DE L'ONGLET, aucune donnée. Le praticien lisait « partagé » sur
// le seul réglage qui ne partageait rien. Ce réglage a été supprimé : l'onglet
// est toujours visible, et ce module dit ce qui s'y trouve.

import type { Bilan } from '../types';
import { resultatTm6 } from './tm6';
import { computeBergScore } from '../data/berg';
import { computeTinettiScores } from '../data/tinetti';
import { apleyRenseigne } from './apley';
import { CLES_PARTAGE, type ClePartage } from './colonnesPartage';



/**
 * Nom du test tel que le praticien le connaît (« Test de marche de 6 minutes »), et non plus la
 * catégorie (« Endurance ») : retour de Pierre du 20/12/2026, « retrouver directement les noms des
 * tests réellement effectués ». Les clés restent celles déjà enregistrées.
 */
export const NOMS_TESTS_PARTAGE: Record<ClePartage, string> = {
  equilibre: 'Équilibre unipodal',
  force: 'Lever de chaise 30 s',
  handGrip: 'Force de préhension',
  mobilite: 'Lever et marcher 3 m (TUG)',
  endurance: 'Marche 6 minutes (TM6)',
  souplesse: 'Distance doigts-sol',
  marche10m: 'Marche 10 m',
  berg: 'Échelle de Berg',
  tinetti: 'Tinetti (POMA)',
  apley: 'Souplesse des épaules (Apley)',
  adl: 'ADL / IADL',
  memoire: 'Mémoire (Dubois)',
  moca: 'MoCA',
  eva: 'Douleur (EVA)',
};

type EtatResultat = {
  cle: ClePartage;
  label: string;
  /** Le test a une valeur dans ce bilan. Sinon il n'y a rien à partager. */
  renseigne: boolean;
  /** La case est cochée : le bénéficiaire voit ce résultat. */
  partage: boolean;
};

function nombre(v: number | null | undefined): boolean {
  return typeof v === 'number' && Number.isFinite(v);
}

/** Vrai si le bilan a un résultat pour ce test (côté modèle React ; un objet vide ne compte pas). */
function testRenseigne(bilan: Bilan, cle: ClePartage): boolean {
  switch (cle) {
    case 'equilibre': return nombre(bilan.equilibre?.droite) || nombre(bilan.equilibre?.gauche);
    case 'force': return nombre(bilan.chairStand30);
    case 'handGrip': return nombre(bilan.handGrip?.droite) || nombre(bilan.handGrip?.gauche);
    case 'mobilite': return nombre(bilan.tug3m);
    case 'endurance': return bilan.tm6 != null && resultatTm6(bilan.tm6).valeur != null;
    case 'souplesse': return nombre(bilan.souplesse?.valeur);
    case 'marche10m': return nombre(bilan.marche10m?.habituel) || nombre(bilan.marche10m?.max);
    case 'berg': return computeBergScore(bilan.berg) !== null;
    case 'tinetti': return computeTinettiScores(bilan.tinetti) !== null;
    case 'apley': return apleyRenseigne(bilan.apley);
    case 'adl': return bilan.adl != null || bilan.iadl != null;
    case 'memoire': return nombre(bilan.memoire?.dubois?.scoreMIS) || nombre(bilan.memoire?.scoreImmediat) || nombre(bilan.memoire?.scoreDiffere);
    case 'moca': return nombre(bilan.mocaScore);
    case 'eva': return nombre(bilan.douleurEva);
  }
}

/** Tests remplis dans ce bilan, dans l'ordre du catalogue : la liste des cases à proposer. */
export function testsRealises(bilan: Bilan): ClePartage[] {
  return CLES_PARTAGE.filter(cle => testRenseigne(bilan, cle));
}

/** Nouvelle valeur de `visibleBeneficiaire` avec ces tests cochés (true) ou décochés (false). */
export function avecPartage(
  visible: Bilan['visibleBeneficiaire'], cles: readonly ClePartage[], partage: boolean,
): NonNullable<Bilan['visibleBeneficiaire']> {
  const suite = { ...(visible ?? {}) };
  for (const cle of cles) suite[cle] = partage;
  return suite;
}

/**
 * État de partage des résultats d'un bilan, un par test du catalogue.
 *
 * `renseigne` et `partage` sont distincts à dessein : un résultat non saisi et
 * un résultat saisi mais non coché se ressemblent côté bénéficiaire (rien ne
 * s'affiche) alors qu'ils appellent des actions opposées du praticien —
 * mesurer, ou cocher.
 */
export function etatPartageBilan(bilan: Bilan): EtatResultat[] {
  const visible = bilan.visibleBeneficiaire ?? {};
  return CLES_PARTAGE.map(cle => ({
    cle,
    label: NOMS_TESTS_PARTAGE[cle],
    renseigne: testRenseigne(bilan, cle),
    partage: visible[cle] === true,
  }));
}

type ResumePartage = {
  /** Résultats saisis ET partagés. */
  partages: number;
  /** Résultats saisis mais non partagés — ceux que le praticien peut cocher. */
  masques: number;
  /** Résultats jamais saisis : rien à partager, aucune action de partage. */
  absents: number;
};

export function resumePartageBilan(bilan: Bilan): ResumePartage {
  const etats = etatPartageBilan(bilan);
  return {
    partages: etats.filter(e => e.renseigne && e.partage).length,
    masques: etats.filter(e => e.renseigne && !e.partage).length,
    absents: etats.filter(e => !e.renseigne).length,
  };
}

/**
 * Un bilan laisse-t-il voir quoi que ce soit au bénéficiaire ?
 *
 * Sert côté bénéficiaire à distinguer « aucun bilan » de « des bilans existent,
 * en attente de partage ». Ne regarde que la PRÉSENCE d'une valeur, jamais sa
 * teneur : le message affiché ne doit rien révéler du contenu.
 */
export function bilanADuContenuVisible(bilan: Bilan): boolean {
  return etatPartageBilan(bilan).some(e => e.renseigne && e.partage);
}

/** Vrai si au moins un bilan de la liste laisse voir un résultat. */
export function auMoinsUnResultatPartage(bilans: Bilan[]): boolean {
  return bilans.some(bilanADuContenuVisible);
}

type EtatProgres =
  /** Aucun bilan : il n'y a rien, et il n'y a rien à attendre. */
  | { etat: 'aucun_bilan' }
  /** Des bilans existent, aucun résultat n'est partagé. */
  | { etat: 'en_attente_partage' }
  /** Un seul bilan partagé : pas encore de quoi comparer. */
  | { etat: 'un_seul_bilan' }
  /** Des résultats sont partagés, mais aucun test n'est partagé sur DEUX
   *  bilans : impossible de tracer une progression. */
  | { etat: 'partage_non_comparable' }
  | { etat: 'progressions' };

/**
 * Pourquoi la page « Progrès » est vide, quand elle l'est.
 *
 * Les quatre causes demandent des messages différents, et surtout des actions
 * différentes du praticien — mesurer un premier bilan, cocher un partage, ou
 * cocher le MÊME test sur le bilan initial en plus du dernier.
 *
 * `partage_non_comparable` est le cas que le relevé du 2026-09-14 a rendu
 * probable : 14 bilans sur 26 portent au moins un résultat partagé, pour 12
 * bénéficiaires — le mécanisme a donc servi. Or une carte de progression exige
 * le même test partagé sur le bilan initial ET sur le dernier
 * (`calculerProgressions`, EspacePatient.tsx). Cocher les résultats du bilan
 * du jour sans revenir sur le bilan initial ne produit aucune carte.
 */
export function etatProgresBeneficiaire(bilans: Bilan[], nbProgressions: number): EtatProgres {
  if (bilans.length === 0) return { etat: 'aucun_bilan' };
  if (nbProgressions > 0) return { etat: 'progressions' };
  if (!auMoinsUnResultatPartage(bilans)) return { etat: 'en_attente_partage' };
  if (bilans.length < 2) return { etat: 'un_seul_bilan' };
  return { etat: 'partage_non_comparable' };
}
