// Profil de santé et historique sportif du bénéficiaire (21/12/2026, retour de Pierre du 20/12).
//
// Tout vit dans le jsonb `participants.anamnese` déjà existant : aucune migration, rien de plus à
// reprendre pour la bascule HDS. Les anciennes saisies (activités « actuelles » et « d'avant »)
// sont relues sans perte, et réécrites à chaque enregistrement pour les écrans qui les lisent.

import type {
  ActiviteHistorique, ActivitePhysiqueData, ActivitePrecedente, AntecedentMedical, AppreciationActivite, PathologieActuelle,
} from '../types';
import { sansEmoji } from './formulaireBeneficiaire';

export const CATEGORIES_PATHOLOGIE = [
  'Cardiovasculaire', 'Respiratoire', 'Métabolique ou endocrinienne', 'Neurologique',
  'Ostéo-articulaire ou rhumatologique', 'Cancer', 'Santé mentale', 'Rénale', 'Autre',
] as const;

/** Grandes catégories et activités précises proposées ; une activité libre reste toujours possible. */
export const CATEGORIES_ACTIVITES: { categorie: string; activites: string[] }[] = [
  { categorie: 'Marche et randonnée', activites: ['Marche', 'Marche nordique', 'Randonnée', 'Marche aquatique'] },
  { categorie: 'Vélo', activites: ['Vélo', 'Vélo électrique', 'Vélo d\'appartement', 'VTT'] },
  { categorie: 'Activités aquatiques', activites: ['Natation', 'Aquagym', 'Aquabike'] },
  { categorie: 'Sports de raquette', activites: ['Tennis', 'Tennis de table', 'Badminton', 'Padel'] },
  { categorie: 'Sports collectifs', activites: ['Football', 'Basket-ball', 'Handball', 'Volley-ball', 'Rugby'] },
  { categorie: 'Sports de précision', activites: ['Pétanque', 'Golf', 'Tir à l\'arc', 'Fléchettes', 'Sarbacane'] },
  { categorie: 'Gymnastique douce', activites: ['Pilates', 'Yoga', 'Stretching', 'Tai-chi', 'Qi gong', 'Gym douce'] },
  { categorie: 'Danse et activités rythmiques', activites: ['Danse de salon', 'Zumba', 'Danse en ligne'] },
  { categorie: 'Renforcement musculaire', activites: ['Musculation en salle', 'Renforcement à domicile', 'Cross-training'] },
  { categorie: 'Course à pied', activites: ['Course à pied', 'Trail'] },
  { categorie: 'Activités cognitives', activites: ['Jeux de mémoire', 'Jeux de société'] },
];

export const APPRECIATIONS: { valeur: AppreciationActivite; libelle: string }[] = [
  { valeur: 'aime_beaucoup', libelle: 'Aime beaucoup' },
  { valeur: 'aime_bien', libelle: 'Aime bien' },
  { valeur: 'neutre', libelle: 'Sans préférence' },
  { valeur: 'naime_pas', libelle: 'N\'aime pas' },
  { valeur: 'naime_pas_du_tout', libelle: 'N\'aime pas du tout' },
];

const OBLIGATOIRES = new Set(['id', 'nom', 'pathologie', 'lien']);

/** Champ facultatif vidé → retiré, pour ne pas enregistrer de chaînes vides dans le jsonb. */
export function nettoyer<T extends object>(objet: T, patch: Partial<T>): T {
  const r: Record<string, unknown> = { ...objet, ...patch };
  for (const [k, v] of Object.entries(patch)) if (v === '' && !OBLIGATOIRES.has(k)) delete r[k];
  return r as T;
}

export function nouvelId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Ancienne option d'activité → catégorie actuelle (les anciennes options étaient des catégories). */
const ANCIENNES_OPTIONS: Record<string, string> = {
  'Marche / Randonnée': 'Marche et randonnée',
  'Cyclisme (vélo, vélo électrique)': 'Vélo',
  'Natation / Aquagym': 'Activités aquatiques',
  'Raquettes (tennis, badminton, ping-pong)': 'Sports de raquette',
  'Jeux de ballon (basket, foot, volley)': 'Sports collectifs',
  'Précision (pétanque, golf, sarbacane, tir à l\'arc, fléchettes)': 'Sports de précision',
  'Gym douce / Stretching / Yoga': 'Gymnastique douce',
  'Danse / Activités rythmiques': 'Danse et activités rythmiques',
  'Renforcement musculaire': 'Renforcement musculaire',
  'Activités cognitives (mémoire, jeux de société)': 'Activités cognitives',
};

function depuisAncienne(nomBrut: string): { categorie?: string; nom: string } {
  const nom = sansEmoji(nomBrut);
  const categorie = ANCIENNES_OPTIONS[nom];
  return categorie ? { categorie, nom: categorie } : { nom };
}

/**
 * Historique sportif : celui enregistré, ou à défaut construit depuis les deux anciennes rubriques
 * (« pratiquées actuellement » → en cours ; « pratiquées avant » → terminées, période et niveau
 * repris). Les identifiants des activités reprises sont stables, pour que le classement tienne.
 */
export function historiqueActivites(ap: ActivitePhysiqueData | undefined): ActiviteHistorique[] {
  if (ap?.historique) return ap.historique;
  const actuelles = (ap?.activitesActuelles ?? []).filter(a => typeof a === 'string' && a.trim() !== '').map((a, i): ActiviteHistorique => ({
    id: `ancienne-actuelle-${i}`, ...depuisAncienne(a), enCours: true,
  }));
  const precedentes = (ap?.activitesPrecedentes ?? []).filter(a => typeof a?.nom === 'string' && a.nom.trim() !== '').map((a, i): ActiviteHistorique => ({
    id: `ancienne-precedente-${i}`, ...depuisAncienne(a.nom), enCours: false,
    ...(a.periode ? { debut: a.periode } : {}), ...(a.niveau ? { niveau: a.niveau } : {}),
  }));
  return [...actuelles, ...precedentes];
}

/** Les deux anciennes rubriques, réécrites depuis l'historique pour les écrans qui les lisent encore. */
export function rubriquesHeritees(historique: ActiviteHistorique[]): { activitesActuelles: string[]; activitesPrecedentes: ActivitePrecedente[] } {
  return {
    activitesActuelles: historique.filter(a => a.enCours && libelle(a)).map(libelle),
    activitesPrecedentes: historique.filter(a => !a.enCours && libelle(a)).map(a => ({
      nom: libelle(a),
      ...(a.debut || a.fin ? { periode: [a.debut, a.fin].filter(Boolean).join(' – ') } : {}),
      ...(a.niveau ? { niveau: a.niveau } : {}),
    })),
  };
}

/** Nom affiché d'une activité ; tolère une ancienne valeur sans nom. */
function libelle(a: ActiviteHistorique): string {
  return (a.nom ?? '').trim() || a.categorie || '';
}

const AIMEES: AppreciationActivite[] = ['aime_beaucoup', 'aime_bien'];
const NON_AIMEES: AppreciationActivite[] = ['naime_pas', 'naime_pas_du_tout'];

/**
 * Activités appréciées, dans l'ordre du classement du praticien : d'abord celles classées (si elles
 * sont toujours appréciées), puis les autres appréciées, « aime beaucoup » avant « aime bien ».
 */
export function activitesPreferees(historique: ActiviteHistorique[], classement: string[] | undefined): ActiviteHistorique[] {
  const aimees = historique.filter(a => a.appreciation && AIMEES.includes(a.appreciation) && libelle(a));
  const parId = new Map(aimees.map(a => [a.id, a]));
  const classees = [...new Set(classement ?? [])].map(id => parId.get(id)).filter((a): a is ActiviteHistorique => a != null);
  const restantes = aimees
    .filter(a => !classees.includes(a))
    .sort((x, y) => AIMEES.indexOf(x.appreciation!) - AIMEES.indexOf(y.appreciation!));
  return [...classees, ...restantes];
}

/** Classement réduit aux activités encore présentes, pour ne pas garder d'identifiants morts. */
export function classementNettoye(classement: string[] | undefined, historique: ActiviteHistorique[]): string[] | undefined {
  if (!classement) return undefined;
  const ids = new Set(historique.map(a => a.id));
  return [...new Set(classement)].filter(id => ids.has(id));
}

/** Activités que le bénéficiaire n'aime pas (à distinguer des précautions de santé). */
export function activitesNonAimees(historique: ActiviteHistorique[]): ActiviteHistorique[] {
  return historique.filter(a => a.appreciation && NON_AIMEES.includes(a.appreciation));
}

/**
 * Antécédents « pathologie chronique » sans pathologie actuelle du même nom : proposés au praticien
 * pour les reprendre en un clic, jamais copiés en silence (éviter le doublon, retour de Pierre).
 */
export function pathologiesChroniquesAReprendre(antecedents: AntecedentMedical[], pathologies: PathologieActuelle[]): AntecedentMedical[] {
  const noms = new Set(pathologies.map(p => (p.nom ?? '').trim().toLowerCase()).filter(Boolean));
  const reprises = new Set(pathologies.map(p => p.antecedentOrigine).filter(Boolean));
  return antecedents.filter(a =>
    (a.type === 'pathologie_chronique' || a.typesAssocies?.includes('pathologie_chronique'))
    && !reprises.has(a.id)
    && !noms.has((a.titre ?? '').trim().toLowerCase()));
}

/** Pathologie actuelle reprise d'un antécédent « pathologie chronique ». */
export function pathologieDepuisAntecedent(a: AntecedentMedical): PathologieActuelle {
  return {
    id: nouvelId(),
    nom: a.titre?.trim() || 'Pathologie chronique',
    antecedentOrigine: a.id,
    ...(a.date ? { diagnostic: a.date } : {}),
    ...(a.consequence ? { retentissement: a.consequence } : {}),
    ...(a.notes ? { observations: a.notes } : {}),
  };
}

// ─── Affichage dans la fiche ──────────────────────────────────────────────────

/** Sous-ligne d'une pathologie actuelle : « Cardiovasculaire · modérée · depuis 2015 ». */
export function sousLignePathologie(p: PathologieActuelle): string {
  const depuis = p.diagnostic?.trim() ? `diagnostic ${p.diagnostic.trim()}` : p.anciennete?.trim();
  return [p.categorie, p.severite?.toLowerCase(), depuis].filter(Boolean).join(' · ');
}

/** Ce que la fiche montre des activités ; listes vides quand rien n'est renseigné. */
export function resumeActivites(ap: ActivitePhysiqueData | undefined, aDecouvrir: string[] | undefined): {
  enCours: string[]; preferees: string[]; nonAimees: string[]; aDecouvrir: string[];
} {
  const historique = historiqueActivites(ap);
  return {
    enCours: historique.filter(a => a.enCours).map(libelle).filter(Boolean),
    preferees: activitesPreferees(historique, ap?.classementPreferences).map(libelle),
    nonAimees: activitesNonAimees(historique).map(libelle).filter(Boolean),
    aDecouvrir: (aDecouvrir ?? []).map(sansEmoji).filter(s => s.trim() !== ''),
  };
}
