// GET /api/structure/data
// Renvoie toutes les données du portail structure (participants, bilans,
// programmes, séances, cours collectifs et présences, suivi des bilans,
// documents partagés, infos de contact du praticien) pour la structure
// correspondant au token transmis dans l'en-tête "x-structure-token". Le token est validé côté serveur
// (clé service_role) et chaque accès est journalisé
// (audit_logs, api/_lib/structureAuth.ts).

import { getServiceClient, getClientIp } from '../_lib/patientAuth.js';
import { validateStructureToken, logStructureAccess, getStructureToken, checkStructureRateLimit } from '../_lib/structureAuth.js';
import { withSentry } from '../_lib/sentry.js';
import type { RequeteApi, ReponseApi } from '../_lib/http.js';
import { COLONNES_SEANCE_PORTAIL } from '../_lib/colonnesSeancesExposees.js';
import { COLONNES_BILAN_PROFIL, bilanPourPortail, type BilanBrut } from '../../src/lib/profilPortail.js';
import { resumeErreur } from '../_lib/journal.js';
import { lireToutesLesPages } from '../../src/lib/acces/pagination.js';

export default withSentry(async function handler(req: RequeteApi, res: ReponseApi) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const token = getStructureToken(req);
  if (!token) return res.status(401).json({ error: 'Token manquant' });

  let supabase;
  try {
    supabase = getServiceClient();
  } catch (err) {
    // Le détail (noms des variables manquantes) reste dans les journaux serveur.
    console.error(`[structure/data] client service indisponible : ${resumeErreur(err)}`);
    return res.status(500).json({ error: 'Erreur serveur' });
  }

  const structure = await validateStructureToken(supabase, token);
  if (!structure) return res.status(401).json({ error: 'Lien invalide ou structure inactive' });

  // Avant la journalisation : une requête refusée n'est pas comptée, sinon un
  // client en boucle prolongerait indéfiniment son propre blocage.
  if (!(await checkStructureRateLimit(supabase, structure.id))) {
    return res.status(429).json({ error: 'Trop de requêtes, réessayez dans une minute' });
  }

  await logStructureAccess(supabase, structure.id, getClientIp(req));

  // Rattachement au praticien du lien (2026-12-18, lot Q-72). Les lectures se
  // font en service_role, sans RLS : en plus du filtre par structure ou par
  // bénéficiaire, on écarte toute ligne rattachée à un AUTRE praticien. Les
  // lignes sans praticien_id (anciennes, ou insérées par une route serveur)
  // restent visibles comme avant : les exclure masquerait des séances réelles.
  const memePraticien = `praticien_id.eq.${structure.praticienId},praticien_id.is.null`;

  // Une lecture en échec n'est plus maquillée en liste vide (2026-12-18) : la
  // structure voyait « aucun bénéficiaire » ou « aucune séance » au lieu d'un
  // message d'erreur. Seul le code Postgres/PostgREST est journalisé, jamais
  // le message (il peut citer des valeurs).
  const echec = (table: string, error: { code?: string } | null) => {
    console.error(`[structure/data] lecture ${table} en échec (code ${error?.code ?? 'inconnu'})`);
    return res.status(500).json({ error: 'Erreur serveur' });
  };

  const [praticienRes, participantsRes] = await Promise.all([
    // maybeSingle : un praticien sans fiche renvoie `praticien: null`, comme avant (single en faisait
    // une erreur, avalée jusqu'au 2026-12-18).
    supabase.from('praticiens').select('prenom, nom, titre, email, telephone').eq('id', structure.praticienId).maybeSingle(),
    // Colonnes explicites (pas select('*')) — même principe que pour
    // `seances` plus bas, appliqué ici à ce qui compte le plus.
    //
    // `select('*')` renvoyait `code_acces` au portail structure. Ce n'est pas
    // une donnée mais un JUSTIFICATIF D'IDENTITÉ : le code ouvre l'espace
    // personnel du bénéficiaire, en ÉCRITURE (valider une séance, soumettre
    // un ressenti), alors que ce portail est en lecture seule. Et il
    // n'expire pas, contrairement au token structure (`expires_at`, [F-04]) :
    // révoquer le lien d'un EHPAD ne révoquait donc pas les accès déjà
    // récupérés. Un lien qui a circulé une fois valait accès permanent à
    // l'espace de chaque bénéficiaire de la structure.
    //
    // Étaient aussi exposés sans usage : `iban`/`bic` (coordonnées bancaires),
    // et tout le dossier médical (`anamnese`, `antecedents_medicaux`,
    // `allergies`, `traitements`, `medecin_traitant`, `pathologie`).
    // Vérifié le 2026-08-27 : `src/pages/PortailStructure.tsx` n'en lit
    // AUCUN — il n'affiche que prénom/nom/date de naissance/date de création,
    // et les bilans/programmes imbriqués. Le suivi que ce portail rend n'a
    // pas besoin du dossier médical.
    //
    // Toute colonne ajoutée ici doit l'être délibérément : ce que voit une
    // structure est ce que voit quiconque détient son lien.
    // Les bilans sont restreints pour la même raison, un cran plus loin :
    // `bilans(*)` embarquait `notes_professionnelles`, `points_vigilance`,
    // `notes_bilan` et `interpretation_ia` — les notes INTERNES du praticien,
    // écrites pour lui, pas pour la structure. Même famille que
    // `motif_annulation` exclu plus bas, en plus sensible : ce sont des
    // observations cliniques libres sur une personne.
    //
    // Depuis le 02/12/2026, les mesures du bilan (liste COLONNES_BILAN_PROFIL) ne servent qu'au
    // calcul d'un niveau par repère, plus bas, et ne sortent pas : la structure reçoit
    // { id, date, profil }. Tout le reste du bilan (mémoire, sédentarité, fatigue, douleur, Tinetti,
    // Berg, MoCA, ADL/IADL, détail du test de marche) n'est même pas lu. Toute colonne ajoutée à
    // COLONNES_BILAN_PROFIL doit servir au profil ; le test e2e 08 vérifie les clés envoyées.
    //
    // Programmes (audit du 23/11/2026) : `programmes(*)` envoyait aussi les exercices, le
    // message de motivation et `suivi_semaines`, le suivi déclaré par le bénéficiaire. Le portail
    // n'affiche que le titre (ou le nom), l'objectif, la date et le statut actif.
    //
    // Bénéficiaires archivés (retour de Pierre du 23/11/2026) : ils restent visibles de la
    // structure, dans une rubrique « Accompagnements terminés », avec exactement les mêmes
    // colonnes qu'un bénéficiaire suivi. Seul le drapeau `archive` est ajouté, pour les classer :
    // l'archivage ne donne accès à rien de plus, et le portail reste en lecture seule (la
    // structure ne peut ni réactiver ni modifier le statut).
    supabase.from('participants')
      .select(
        'id, prenom, nom, date_naissance, date_creation, structure_id, archive, ' +
        `bilans(${COLONNES_BILAN_PROFIL}), ` +
        'programmes(id, titre, nom, objectif, actif, date_creation)'
      )
      .eq('structure_id', structure.id)
      .or(memePraticien),
  ]);
  if (praticienRes.error) return echec('praticiens', praticienRes.error);
  if (participantsRes.error) return echec('participants', participantsRes.error);

  // Bilans (02/12/2026) : les mesures sont lues ici pour calculer un niveau par repère
  // (src/lib/profilPortail.ts, mêmes repères que le profil fonctionnel de la fiche), puis RETIRÉES :
  // seuls l'identifiant, la date et ces niveaux partent vers la structure. Auparavant, cinq mesures
  // brutes partaient sur le fil pour un « score sur 100 » aux plafonds arbitraires.
  // Sélection construite (COLONNES_BILAN_PROFIL) : le client Supabase n'en déduit plus le type.
  type LigneParticipant = { id: string; bilans?: BilanBrut[] | null } & Record<string, unknown>;
  const participants = ((participantsRes.data ?? []) as unknown as LigneParticipant[]).map(p => ({
    ...p,
    bilans: (p.bilans ?? []).map(bilanPourPortail),
  }));
  const ids = participants.map(p => p.id);

  let seances: unknown[] = [];
  let documents: unknown[] = [];
  let cours: { id: string }[] = [];
  let presences: unknown[] = [];
  let suiviBilans: unknown[] = [];
  let bilansPlanifies: { participant_id: string; date: string }[] = [];

  if (ids.length > 0) {
    // Cours collectifs (audit du 02/12/2026) : le portail ne lisait que `seances`, alors qu'un cours
    // collectif vit dans `cours_collectifs` et ses présences dans `participations_cours_collectifs`.
    // Une structure suivie en collectif voyait donc « 0 séance réalisée » et une présence fausse.
    // Listes FERMÉES, comme partout ici :
    //   - cours : la date, l'heure, la durée, le statut et le titre (« Gym douce », affiché depuis le
    //     02/12/2026 pour les séances à venir). Pas le programme commun.
    //   - présences : le cours, le bénéficiaire et son statut (présent, absent, excusé). Jamais
    //     `notes` (observations du praticien) ni les ressentis (effort, bien-être), qui sont des
    //     données de suivi individuel.
    // Seuls les cours rattachés à CETTE structure sont lus : un bénéficiaire peut suivre ailleurs
    // un autre cours, qui ne regarde pas cette structure.
    //
    // Lectures par pages (2027-01-01) : au-delà de 1000 lignes, la base coupait sans erreur. Un établissement de
    // trente personnes suivies deux fois par semaine dépasse ce nombre en quatre mois : ses chiffres devenaient faux.
    // L'ordre se termine par une colonne unique, sinon une ligne peut manquer ou revenir d'une page à l'autre.
    const coursRes = await lireToutesLesPages((de, a) => supabase.from('cours_collectifs')
      .select('id, date, heure_debut, duree_minutes, statut, titre')
      // praticien_id est NOT NULL sur cette table : le filtre « même praticien » s'applique sans exception.
      .eq('structure_id', structure.id).eq('praticien_id', structure.praticienId)
      .order('date', { ascending: false }).order('id').range(de, a));
    if (coursRes.error) return echec('cours_collectifs', coursRes.error);
    cours = coursRes.data ?? [];
    const coursIds = cours.map(c => c.id);
    // Par lots : des centaines d'identifiants dans une seule adresse la rendraient trop longue, donc refusée.
    const lotsDeCours = Array.from({ length: Math.ceil(coursIds.length / 100) }, (_, i) => coursIds.slice(i * 100, (i + 1) * 100));

    // Bilans planifiés : la « catégorie Bilan » du praticien (categories_seance.est_bilan) marque aussi
    // un bilan, comme dans tout Horizon (estSeanceBilan, src/lib/tableauDeBord.ts). On ne renvoie que
    // le bénéficiaire et la date : ni la catégorie ni son identifiant ne partent vers la structure.
    const aujourdhui = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

    const [seancesRes, documentsRes, presencesRes, suiviRes, planifiesRes, categorieRes] = await Promise.all([
      // Liste FERMÉE propre au portail (pas select('*')) : ni `notes` ni
      // motif_annulation*, internes au praticien, ni l'adresse, les
      // coordonnées ou le contrat — voir api/_lib/colonnesSeancesExposees.ts.
      lireToutesLesPages((de, a) => supabase.from('seances')
        .select(COLONNES_SEANCE_PORTAIL)
        .in('participant_id', ids).or(memePraticien)
        .order('date', { ascending: false }).order('id').range(de, a)),
      // Liste fermée depuis le 2026-12-18 (select('*') jusque-là) : une colonne ajoutée plus tard à la
      // table ne partira vers la structure que par une décision explicite, ici. Ce sont les champs
      // que lit PortailStructure.tsx (structure_id est le filtre, inutile de le renvoyer).
      supabase.from('documents_partages')
        .select('id, participant_id, type_document, contenu, date_document, partage_le')
        .eq('structure_id', structure.id).order('partage_le', { ascending: false }),
      Promise.all(lotsDeCours.map(lot => lireToutesLesPages((de, a) => supabase.from('participations_cours_collectifs')
        .select('cours_id, participant_id, statut_presence')
        .in('cours_id', lot).in('participant_id', ids).order('id').range(de, a)))),
      // Suivi des bilans réglé sur la fiche (réguliers et leur fréquence, ponctuel et sa date, aucun) :
      // c'est ce qui fixe l'échéance du prochain bilan. Le portail appliquait 90 jours à tout le monde.
      supabase.from('bilans_auto').select('participant_id, suivi, frequence_mois, date_ponctuel').in('participant_id', ids),
      lireToutesLesPages((de, a) => supabase.from('seances').select('participant_id, date, type, categorie_id')
        .in('participant_id', ids).or(memePraticien).eq('statut', 'planifiee').gte('date', aujourdhui)
        .order('date').order('id').range(de, a)),
      supabase.from('categories_seance').select('id').eq('praticien_id', structure.praticienId).eq('est_bilan', true).maybeSingle(),
    ]);
    const lectures = { seances: seancesRes, documents_partages: documentsRes, participations_cours_collectifs: presencesRes.find(r => r.error) ?? { error: null }, bilans_auto: suiviRes, 'seances planifiées': planifiesRes };
    for (const [table, r] of Object.entries(lectures)) {
      if (r.error) return echec(table, r.error);
    }
    // La catégorie Bilan reste tolérante : maybeSingle échoue si le praticien en a plusieurs, et le
    // portail ne doit pas tomber pour ça. Sans elle, seuls les types bilan/bilan_initial comptent.
    if (categorieRes.error) console.error(`[structure/data] catégorie Bilan illisible (code ${categorieRes.error.code ?? 'inconnu'})`);
    seances = seancesRes.data ?? [];
    // Document d'une personne qui a quitté la structure : il ne part plus avec les autres (2027-01-01). Le filtre de la
    // requête ne portait que sur la structure, et l'écran le recevait sans pouvoir le rattacher à quelqu'un.
    const suivis = new Set(ids);
    documents = (documentsRes.data ?? []).filter(d => d.participant_id === null || suivis.has(d.participant_id));
    presences = presencesRes.flatMap(r => r.data ?? []);
    suiviBilans = suiviRes.data ?? [];
    const categorieBilanId = (categorieRes.data as { id: string } | null)?.id ?? null;
    bilansPlanifies = ((planifiesRes.data ?? []) as { participant_id: string; date: string; type: string; categorie_id: string | null }[])
      .filter(s => s.type === 'bilan' || s.type === 'bilan_initial' || (categorieBilanId != null && s.categorie_id === categorieBilanId))
      .map(s => ({ participant_id: s.participant_id, date: s.date }));
  }

  return res.status(200).json({
    // Ni `factures` ni le tarif de la structure depuis le 02/12/2026 : l'onglet Facturation du portail
    // lisait `factures_suivi`, ébauche masquée côté praticien (voir PortailStructure.tsx).
    structure: { id: structure.id, nom: structure.nom, actif: structure.actif },
    praticien: praticienRes.data ?? null,
    participants,
    seances,
    documents,
    cours,
    presences,
    suiviBilans,
    bilansPlanifies,
  });
});
