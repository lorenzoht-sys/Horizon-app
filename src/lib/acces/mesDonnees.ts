// Les listes du praticien connecté : bénéficiaires, séances, contrats, cours collectifs, suivi des bilans.
//
// Pourquoi ce module (2026-12-22) : ces listes étaient lues sans dire à QUI elles appartiennent, et seules
// les règles d'accès de la base (RLS) les limitaient. « Ce que j'ai le droit de voir » valait donc « ce qui
// est à moi ». C'est vrai tant qu'un dossier n'a qu'un praticien ; le jour où une équipe partage des
// dossiers, l'agenda, l'accueil et les statistiques de chacun mélangeraient ceux des collègues. La demande
// porte maintenant son périmètre ; la RLS reste la seule garantie de sécurité.
//
// Règle, vérifiée par perimetre.test.ts : une lecture en liste d'une table du dossier passe par ici. Une
// lecture qui vise un bénéficiaire, un contrat ou une séance précis n'est pas concernée : elle dépend du
// droit d'accès au dossier, pas de son propriétaire.
//
// Lectures paginées (2026-12-18, Q-61) : PostgREST plafonne à 1000 lignes et tait le reste. Chaque tri se
// termine par `id` : ordre total, donc pages stables. `created_at` est nullable, d'où `nullsFirst: false`.
import { supabase } from '../supabase';
import { utilisateurCourant } from '../session';
import { lecturePartagee } from '../lecturePartagee';
import { avecSignalement } from '../lectureRatee';
import { lireToutesLesPages } from './pagination';

type Lecture<T> = { data: T[]; error: null } | { data: null; error: { message: string } };

/**
 * Lignes du praticien dans une table où `praticien_id` peut manquer. Les lignes sans praticien (anciennes, ou
 * créées par le serveur) sont gardées : elles sont visibles aujourd'hui parce que leur bénéficiaire est au
 * praticien. Les écarter les ferait disparaître de l'écran.
 */
export const lignesDe = (praticienId: string) => `praticien_id.eq.${praticienId},praticien_id.is.null`;

/**
 * Lance la lecture avec l'identité du praticien. Un échec est signalé à l'écran (src/lib/lectureRatee.ts). L'espace
 * praticien n'est ouvert que connecté : une identité illisible (jeton expiré, réseau coupé) est donc un échec aussi.
 */
async function pourMoi<T>(lire: (moi: string) => PromiseLike<Lecture<T>>): Promise<Lecture<T>> {
  const moi = await utilisateurCourant();
  return avecSignalement<Lecture<T>>(moi ? await lire(moi.id) : { data: null, error: { message: 'Session illisible' } });
}

/**
 * Même chose, partagée entre composants : l'accueil monte plusieurs fois le même hook (page, agenda, contrats)
 * au même instant. Réservé aux listes lues UNE fois, à l'ouverture d'un écran : une liste relue juste après
 * une écriture pourrait sinon rejoindre une lecture partie avant elle.
 */
const pourMoiPartagee = <T>(liste: string, lire: (moi: string) => PromiseLike<Lecture<T>>) =>
  pourMoi(moi => lecturePartagee(`${liste}:${moi}`, async () => lire(moi)));

/** Bénéficiaires, avec leurs bilans et leurs programmes, du plus récent au plus ancien. */
export const listerMesBeneficiaires = () => pourMoiPartagee('beneficiaires', moi => lireToutesLesPages((de, a) => supabase
  .from('participants')
  .select('*, bilans(*), programmes(*)')
  .eq('praticien_id', moi)
  .order('created_at', { ascending: false })
  .order('id', { ascending: true })
  .range(de, a)));

/** Identifiant, nom et prénom des bénéficiaires, par ordre alphabétique. */
export const listerNomsDeMesBeneficiaires = () => pourMoi(moi => lireToutesLesPages((de, a) => supabase
  .from('participants')
  .select('id, nom, prenom')
  .eq('praticien_id', moi)
  .order('nom')
  .order('id', { ascending: true })
  .range(de, a)));

/** Séances et bilans de l'agenda, dans l'ordre des dates. */
export const listerMesSeances = () => pourMoiPartagee('seances', moi => lireToutesLesPages((de, a) => supabase
  .from('seances')
  .select('*')
  .or(lignesDe(moi))
  .order('date', { ascending: true })
  .order('created_at', { ascending: true, nullsFirst: false })
  .order('id', { ascending: true })
  .range(de, a)));

/** Séances passées restées « planifiées » sur [debut, avant) : à confirmer avant de facturer. Sans contrat comprises depuis le
 * 23/12/2026 (l'accueil les montrait déjà), sauf le bilan initial d'un prospect, qui ne se facture pas. */
export const listerMesSeancesAConfirmer = (debut: string, avant: string) =>
  pourMoi(moi => lireToutesLesPages((de, a) => supabase
    .from('seances')
    .select('id, date, heure_debut, participant_id, contrat_id, type')
    .or(lignesDe(moi))
    .eq('statut', 'planifiee').gte('date', debut).lt('date', avant)
    .or('contrat_id.not.is.null,type.neq.bilan_initial')
    .order('date').order('heure_debut').order('id', { ascending: true })
    .range(de, a)));

/** Contrats, du plus récent au plus ancien. */
export const listerMesContrats = () => pourMoiPartagee('contrats', moi => lireToutesLesPages((de, a) => supabase
  .from('contrats')
  .select('*')
  .or(lignesDe(moi))
  .order('date_creation', { ascending: false })
  .order('created_at', { ascending: false, nullsFirst: false })
  .order('id', { ascending: true })
  .range(de, a)));

/** Cours collectifs, du plus récent au plus ancien. */
export const listerMesCours = () => pourMoi(moi => lireToutesLesPages((de, a) => supabase
  .from('cours_collectifs')
  .select('*')
  .eq('praticien_id', moi)
  .order('date', { ascending: false })
  .order('created_at', { ascending: false })
  .order('id', { ascending: true })
  .range(de, a)));

/** Cours collectifs sur [debut, finExclue), avec leurs inscrits et le nom de la structure : pour « Mon mois ». */
export const listerMesCoursDuMois = (debut: string, finExclue: string) => pourMoi(moi => lireToutesLesPages((de, a) => supabase
  .from('cours_collectifs')
  .select('id, titre, date, heure_debut, duree_minutes, statut, mode_facturation, structure_id, structures(nom), participations_cours_collectifs(participant_id, statut_presence)')
  .eq('praticien_id', moi).gte('date', debut).lt('date', finExclue)
  .order('date', { ascending: true })
  .order('id', { ascending: true })
  .range(de, a)));

/**
 * Présences à ces cours, dans l'ordre d'inscription : la fenêtre de présence et la liste « à relancer » les
 * affichent telles quelles. La table n'a pas de praticien : c'est celui du cours qui compte.
 */
export const listerPresencesDeMesCours = () => pourMoi(moi => lireToutesLesPages((de, a) => supabase
  .from('participations_cours_collectifs')
  .select('*, cours_collectifs!inner(praticien_id)')
  .eq('cours_collectifs.praticien_id', moi)
  .order('created_at', { ascending: true })
  .order('id', { ascending: true })
  .range(de, a)));

/**
 * Suivi des bilans réglé sur chaque fiche. En select('*') : les colonnes suivi et date_ponctuel (migration
 * 20261130100000) peuvent manquer, et nommer une colonne absente ferait échouer toute la lecture.
 */
export const listerSuiviDeMesBilans = () => pourMoi(moi => lireToutesLesPages((de, a) => supabase
  .from('bilans_auto')
  .select('*')
  .eq('praticien_id', moi)
  .order('participant_id', { ascending: true })
  .range(de, a)));
