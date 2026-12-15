// Logique pure du formulaire bénéficiaire, partagée par le formulaire, la
// fiche et le PDF Dossier. Compte rendu de Pierre du 25/11/2026 : réorganiser
// sans migration, donc toutes les nouveautés vivent dans les jsonb existants
// (`anamnese`, `objectifs_patient`, `antecedents_structures`).

import type { AnamneseData, AntecedentMedical, AutonomieData, Participant, RgpdConsent, TraitementPatient } from '../types';

// ─── IMC ──────────────────────────────────────────────────────────────────────

interface CategorieIMC {
  label: string;
  couleur: string;
}

/**
 * Seuils OMS. Avant le 25/11/2026, le formulaire et le PDF Dossier avaient
 * chacun leurs seuils (le PDF classait ≥ 40 en « Obésité sévère », le
 * formulaire en « Obésité morbide »). Les libellés « classe I/II/III »
 * remplacent « modérée / sévère / morbide » : même information clinique,
 * moins stigmatisante quand l'écran est tourné vers le bénéficiaire.
 */
export function categorieIMC(imc: number): CategorieIMC {
  if (imc < 18.5) return { label: 'Insuffisance pondérale', couleur: '#B45309' };
  if (imc < 25)   return { label: 'Corpulence normale',     couleur: '#3B6D11' };
  if (imc < 30)   return { label: 'Surpoids',               couleur: '#B45309' };
  if (imc < 35)   return { label: 'Obésité de classe I',    couleur: '#C2410C' };
  if (imc < 40)   return { label: 'Obésité de classe II',   couleur: '#B91C1C' };
  return           { label: 'Obésité de classe III',        couleur: '#991B1B' };
}

/** IMC arrondi au dixième, ou null si taille (cm) ou poids (kg) manquent. */
export function calculerIMC(tailleCm: number | null | undefined, poidsKg: number | null | undefined): number | null {
  const t = Number(tailleCm), p = Number(poidsKg);
  if (!(t > 0) || !(p > 0)) return null;
  return Math.round((p / ((t / 100) ** 2)) * 10) / 10;
}

// ─── Aides à la mobilité ──────────────────────────────────────────────────────

export const OPTIONS_AIDES_MOBILITE = [
  'Canne simple',
  'Canne tripode / quadripode',
  'Béquilles',
  'Déambulateur',
  'Rollator',
  'Fauteuil roulant manuel',
  'Fauteuil roulant électrique',
];

/** Anciennes valeurs du choix unique (`aideMarche`) → libellés actuels. */
const ANCIENNES_AIDES: Record<string, string> = { Canne: 'Canne simple' };

/**
 * Aides à la mobilité, classées de la plus utilisée à la moins utilisée.
 * Nouvelle clé `aidesMobilite` (liste) ; repli sur l'ancien choix unique
 * `aideMarche` pour les fiches saisies avant le 25/11/2026. « Aucune » et
 * « Autre » (ancien choix sans précision) ne sont pas des aides.
 */
export function aidesMobiliteDepuis(autonomie?: AutonomieData | null): string[] {
  if (Array.isArray(autonomie?.aidesMobilite)) return autonomie.aidesMobilite.filter(a => a.trim() !== '');
  const ancienne = autonomie?.aideMarche?.trim();
  if (!ancienne || ancienne === 'Aucune' || ancienne === 'Autre') return [];
  return [ANCIENNES_AIDES[ancienne] ?? ancienne];
}

/**
 * Valeur écrite dans `aideMarche` à côté de la liste : le PDF Dossier, les
 * anciennes versions de l'application encore ouvertes et toute lecture
 * existante continuent de lire un texte. « Aucune » quand le praticien a
 * explicitement indiqué l'absence d'aide.
 */
export function resumeAidesMobilite(aides: string[], aucune: boolean): string | null {
  if (aides.length > 0) return aides.join(', ');
  return aucune ? 'Aucune' : null;
}

// ─── Listes ordonnées ─────────────────────────────────────────────────────────

/** Déplace l'élément d'index `i` d'un cran vers le haut (-1) ou le bas (+1). */
export function deplacer<T>(liste: T[], i: number, sens: -1 | 1): T[] {
  const j = i + sens;
  if (i < 0 || i >= liste.length || j < 0 || j >= liste.length) return liste;
  const copie = [...liste];
  [copie[i], copie[j]] = [copie[j], copie[i]];
  return copie;
}

/** Retire l'émoji de tête d'un libellé d'option (« 💪 Renforcement » → « Renforcement »). */
export function sansEmoji(libelle: string): string {
  return libelle.replace(/^[^\p{L}\p{N}]+/u, '').trim() || libelle;
}

// ─── IBAN ─────────────────────────────────────────────────────────────────────

/**
 * Longueur totale de l'IBAN par code pays, pour les pays de la zone SEPA
 * (UE, EEE, Suisse, Royaume-Uni, Monaco, Saint-Marin, Vatican, Andorre,
 * Gibraltar). Source : registre IBAN de SWIFT (norme ISO 13616), colonne
 * « IBAN length » ; chaque valeur est recoupée par l'IBAN d'exemple du
 * registre dans formulaireBeneficiaire.test.ts.
 *
 * Lot Q-25 (décembre 2026) : avant, seules les bornes 14-34 étaient
 * contrôlées, si bien qu'un IBAN « FR » de 15 caractères à clé juste
 * s'affichait « IBAN valide ».
 */
export const LONGUEURS_IBAN: Readonly<Record<string, number>> = {
  AD: 24, AT: 20, BE: 16, BG: 22, CH: 21, CY: 28, CZ: 24, DE: 22, DK: 18,
  EE: 20, ES: 24, FI: 18, FR: 27, GB: 22, GI: 23, GR: 27, HR: 21, HU: 28,
  IE: 22, IS: 26, IT: 27, LI: 21, LT: 20, LU: 20, LV: 21, MC: 27, MT: 31,
  NL: 18, NO: 15, PL: 28, PT: 25, RO: 24, SE: 24, SI: 19, SK: 24, SM: 27,
  VA: 22,
};

export function validerIBAN(iban: string): boolean {
  const clean = iban.replace(/\s/g, '').toUpperCase();
  if (clean.length < 14 || clean.length > 34) return false;
  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]+$/.test(clean)) return false;
  // Pays hors table : on garde les seules bornes 14-34 de la norme plutôt que
  // de refuser, pour ne pas bloquer un IBAN étranger légitime (hors SEPA ou
  // territoire à code propre) faute d'entrée dans la table.
  const longueurAttendue = LONGUEURS_IBAN[clean.slice(0, 2)];
  if (longueurAttendue !== undefined && clean.length !== longueurAttendue) return false;
  const rearranged = clean.slice(4) + clean.slice(0, 4);
  const numeric = rearranged.split('').map(c =>
    isNaN(Number(c)) ? (c.charCodeAt(0) - 55).toString() : c
  ).join('');
  let rem = 0;
  for (const d of numeric) rem = (rem * 10 + parseInt(d)) % 97;
  return rem === 1;
}

export function formatIBAN(raw: string): string {
  return raw.replace(/\s/g, '').replace(/(.{4})/g, '$1 ').trim();
}

// ─── Indicateur de complétion ─────────────────────────────────────────────────

export function computeCompletion(
  form: Record<string, string>,
  anamnese: AnamneseData,
  traitements: TraitementPatient[],
  antecedents: AntecedentMedical[],
  rgpd: RgpdConsent,
  profilActivite: { modeDeplacementHabituel?: Participant['modeDeplacementHabituel']; objectifsPatient: string[]; activitesSouhaitees: string[] },
): { filled: number; total: number } {
  const champsTexte = [
    form.prenom, form.nom, form.dateNaissance, form.dateCreation,
    form.email, form.telephone,
    form.nomNaissance, form.villeNaissance, form.codePostalNaissance,
    form.adresseRue, form.adresseCodePostal, form.adresseVille,
    form.taille, form.poids,
    form.iban, form.bic, form.allergies,
  ];
  // Lot Q-25 (décembre 2026) : un champ fait d'espaces ne compte plus comme
  // rempli. String() plutôt que v.trim() : le formulaire est réamorcé depuis
  // un brouillon localStorage non typé, une valeur non textuelle ne doit pas
  // faire planter l'indicateur.
  let filled = champsTexte.filter(v => v != null && String(v).trim() !== '').length;
  let total = champsTexte.length;

  total += 6;
  if (anamnese.douleurQuotidienne != null) filled++;
  if (anamnese.fatigueQuotidienne != null) filled++;
  if (anamnese.contreIndications != null) filled++;
  if (anamnese.chutes?.aChutes != null) filled++;
  if (traitements.length > 0) filled++;
  if (antecedents.length > 0) filled++;

  total += 15;
  if (anamnese.autonomie?.situationVie != null) filled++;
  if (anamnese.autonomie?.aideADomicile != null) filled++;
  if (anamnese.autonomie?.aideMarche != null) filled++;
  if (anamnese.autonomie?.gir?.niveau != null) filled++;
  if (anamnese.habitudesVie?.nombreRepas != null) filled++;
  if (anamnese.habitudesVie?.hydratation != null) filled++;
  if (anamnese.habitudesVie?.qualiteSommeil != null) filled++;
  if (anamnese.habitudesVie?.heuresSommeil != null) filled++;
  if (anamnese.habitudesVie?.niveauAppetit != null) filled++;
  if (anamnese.habitudesVie?.variationPoids != null) filled++;
  if (anamnese.habitudesVie?.tabagisme != null) filled++;
  if ((anamnese.activitePhysique?.activitesActuelles?.length ?? 0) > 0) filled++;
  if ((anamnese.activitePhysique?.activitesPrecedentes?.length ?? 0) > 0) filled++;
  if (anamnese.sedentariteScore != null) filled++;
  if (anamnese.fatigueScore != null) filled++;

  total += 1;
  if (profilActivite.objectifsPatient.length > 0) filled++;

  total += 3;
  if (anamnese.cognition?.plaintesMemoire != null) filled++;
  if (anamnese.cognition?.suiviPsy != null) filled++;
  if (anamnese.cognition?.origineDemarche != null) filled++;

  total += 2;
  if ((anamnese.organisation?.joursDisponibles?.length ?? 0) > 0) filled++;
  if (Object.keys(anamnese.organisation?.creneauxParJour ?? {}).length > 0) filled++;

  total += 1;
  if (rgpd.consentementObtenu) filled++;

  return { filled, total };
}
