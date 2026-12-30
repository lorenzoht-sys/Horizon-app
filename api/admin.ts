// POST /api/admin
//
// Administration des comptes praticiens (Authorization: Bearer <JWT> d'un admin) :
//   { action: 'admin.comptes' }                  lister les comptes et leur statut ;
//   { action: 'admin.desactiver', praticienId }  désactiver (bannissement réversible) ;
//   { action: 'admin.reactiver', praticienId }   réactiver ;
//   { action: 'admin.inviter', email }           créer un compte et envoyer le lien d'invitation.
//
// Ex-api/organisation.ts, renommée le 2026-12-01 avec le retrait du mode organisation
// (20261201150000) : ses actions publiques 'demande' (création d'une organisation, non
// authentifiée) et 'rejoindre' (jamais écrite) ont disparu ; il ne restait que l'administration.
// Le nombre de fonctions serverless ne change pas (12, plafond du plan Vercel Hobby).

import { getServiceClient, getClientIp, logAuditEvent } from './_lib/patientAuth.js';
import { exigerAdmin } from './_lib/adminAuth.js';
import { withSentry } from './_lib/sentry.js';
import { resumeErreur } from './_lib/journal.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default withSentry(async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  // Authentification AVANT toute lecture du corps (audit du 2026-12-09) :
  // depuis le retrait des actions publiques, aucun appel anonyme n'a de raison
  // d'être aiguillé, et un appelant non admin ne doit rien apprendre des
  // actions attendues.
  return handleAdmin(req, res);
});

// ── actions admin.* ─────────────────────────────────────────────────────────
//
// Administration des COMPTES praticiens (étape 4 des rôles) : lister,
// désactiver, réactiver. Jamais supprimer, jamais consulter de donnée
// clinique — voir les deux sections ci-dessous.
//
// ── AUCUNE SUPPRESSION, jamais ──────────────────────────────────────────
// Il n'existe volontairement aucune action `admin.supprimer`. Ce n'est pas
// un oubli ni une fonctionnalité repoussée : supprimer un compte praticien
// ORPHELINE le dossier patient. Les FK de participants, bilans,
// comptes_rendus_seances, contrats, programmes et seances
// vers auth.users sont en ON DELETE SET NULL — les lignes survivent avec
// `praticien_id` à NULL, et comme toutes les policies de ces tables filtrent
// sur `praticien_id = auth.uid()`, plus AUCUN compte authentifié ne peut
// jamais les relire. Donnée légalement conservée, pratiquement perdue, sans
// le moindre signal. Voir docs/archive/PLAN-BETA.md.
// La désactivation passe donc par un bannissement du compte auth, qui est
// réversible et ne touche à aucune donnée.
//
// ── AUCUN ACCÈS AUX DONNÉES CLINIQUES ───────────────────────────────────
// Le rôle admin gère des comptes, pas des dossiers. Aucune de ces actions ne
// lit bilans, comptes rendus ou documents patient, et
// aucune policy ne donne cet accès à un admin — vérifié par l'audit inverse
// du 2026-08-29 et verrouillé par le describe « [RÔLES] un compte admin ne
// lit aucune donnée clinique » de tests/security/rls.spec.ts.

async function handleAdmin(req: any, res: any) {
  let supabase;
  try {
    supabase = getServiceClient();
  } catch (err) {
    // Le détail (noms des variables manquantes) reste dans les journaux serveur.
    console.error(`[admin] client service indisponible : ${resumeErreur(err)}`);
    return res.status(500).json({ error: 'Erreur serveur' });
  }

  const auth = await exigerAdmin(req, supabase);
  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error });
  }

  const body = req.body ?? {};
  if (typeof body.action !== 'string' || !body.action.startsWith('admin.')) {
    return res.status(400).json({ error: "action requis ('admin.*')" });
  }

  const ip = getClientIp(req);

  switch (body.action) {
    case 'admin.comptes':
      return handleAdminComptes(res, supabase, auth, ip);
    case 'admin.desactiver':
      return handleAdminStatut(res, supabase, auth, ip, body, true);
    case 'admin.reactiver':
      return handleAdminStatut(res, supabase, auth, ip, body, false);
    case 'admin.inviter':
      return handleAdminInviter(req, res, supabase, auth, ip, body);
    default:
      return res.status(400).json({ error: `Action admin inconnue : ${body.action}` });
  }
}

// Construit UNE ligne de la liste des comptes.
//
// Exportée pour être testée (api/_admin-comptes.test.ts) : c'est le
// point où une donnée pourrait fuiter sur le fil. La fonction est une
// LISTE BLANCHE — elle nomme les champs qu'elle produit, elle n'étale
// jamais l'objet source. Un `...u` ici mettrait tout l'objet auth de
// Supabase dans la réponse (métadonnées, identités, jetons de récupération).
//
// `maintenant` est un paramètre plutôt qu'un `Date.now()` interne : sans
// ça, le comportement autour d'un bannissement expiré n'est pas testable.
export function construireCompte(
  u: Record<string, any>,
  praticien: Record<string, any> | undefined,
  appRole: string | null,
  maintenant: number,
) {
  // `banned_until` est une DATE, pas un booléen : un bannissement peut être
  // daté dans le passé, donc expiré. On compare, on ne se contente pas de
  // constater sa présence — sinon un compte redevenu utilisable serait
  // affiché « désactivé », et un admin le « réactiverait » sans effet.
  const banniJusqua = u.banned_until ? Date.parse(u.banned_until) : null;
  const banActif = banniJusqua !== null && !Number.isNaN(banniJusqua) && banniJusqua > maintenant;

  return {
    id: u.id,
    email: u.email ?? praticien?.email ?? null,
    prenom: praticien?.prenom ?? null,
    nom: praticien?.nom ?? null,
    appRole,
    actif: !banActif,
    creeLe: u.created_at ?? null,
    derniereConnexion: u.last_sign_in_at ?? null,
    emailConfirme: Boolean(u.email_confirmed_at),
    // Un compte auth sans ligne `praticiens` est une anomalie : mieux vaut
    // la voir dans la liste que la masquer.
    sansFichePraticien: !praticien,
  };
}

// admin.comptes — liste des comptes et de leur statut.
//
// Le statut vient d'auth.users (`banned_until`), pas d'une colonne
// applicative : aucune migration n'a été nécessaire, et l'état affiché est
// celui qui gouverne réellement la connexion, pas une copie qui pourrait en
// diverger.
async function handleAdminComptes(res: any, supabase: any, auth: any, ip: string) {
  // PAGINATION : 1000 comptes suffisent très largement à l'échelle visée.
  // Au-delà, cette liste serait silencieusement tronquée — d'où le
  // `tronquee` renvoyé au client, pour que la limite soit visible plutôt
  // que devinée.
  const PAR_PAGE = 1000;
  const { data: usersData, error: usersErr } = await supabase.auth.admin.listUsers({ perPage: PAR_PAGE });
  if (usersErr) {
    console.error('[admin.comptes] listUsers:', resumeErreur(usersErr));
    return res.status(500).json({ error: 'Erreur lors de la lecture des comptes' });
  }
  const users = usersData?.users ?? [];

  const { data: praticiens } = await supabase.from('praticiens').select('id, prenom, nom, email');
  const { data: roles } = await supabase.from('user_roles').select('user_id, app_role');

  const parId = new Map<string, Record<string, any>>(
    (praticiens ?? []).map((p: any) => [p.id as string, p as Record<string, any>]),
  );
  const roleParId = new Map<string, string>(
    (roles ?? []).map((r: any) => [r.user_id as string, r.app_role as string]),
  );

  const maintenant = Date.now();
  const comptes = users.map((u: any) =>
    construireCompte(u, parId.get(u.id), roleParId.get(u.id) ?? null, maintenant),
  );

  await logAuditEvent(supabase, 'admin_comptes_consultes', null, ip, true, {
    acteur: auth.userId,
    acteurEmail: auth.email,
    nombreComptes: comptes.length,
  });

  return res.status(200).json({
    ok: true,
    comptes,
    tronquee: users.length >= PAR_PAGE,
  });
}

// admin.desactiver / admin.reactiver — bannissement réversible du compte auth.
async function handleAdminStatut(
  res: any, supabase: any, auth: any, ip: string, body: any, desactiver: boolean,
) {
  const cibleId = typeof body.praticienId === 'string' ? body.praticienId.trim() : '';
  if (!cibleId) {
    return res.status(400).json({ error: 'praticienId requis' });
  }

  // Un admin ne peut pas se désactiver lui-même : il se verrouillerait
  // dehors, et plus personne ne pourrait le réactiver depuis l'application.
  // La réactivation ne passe pas par ce garde-fou (se réactiver soi-même est
  // impossible de toute façon : on ne peut pas se connecter pour le faire).
  if (desactiver && cibleId === auth.userId) {
    return res.status(400).json({ error: 'Vous ne pouvez pas désactiver votre propre compte.' });
  }

  const { data: cible, error: cibleErr } = await supabase.auth.admin.getUserById(cibleId);
  if (cibleErr || !cible?.user) {
    return res.status(404).json({ error: 'Compte introuvable' });
  }

  // ban_duration : 100 ans pour une désactivation (Supabase n'expose pas de
  // bannissement sans terme), 'none' pour la levée. Aucune donnée touchée.
  const { error: majErr } = await supabase.auth.admin.updateUserById(cibleId, {
    ban_duration: desactiver ? '876000h' : 'none',
  });

  if (majErr) {
    console.error('[admin.statut] updateUserById:', resumeErreur(majErr));
    await logAuditEvent(
      supabase,
      desactiver ? 'admin_praticien_desactive' : 'admin_praticien_reactive',
      null, ip, false,
      { acteur: auth.userId, acteurEmail: auth.email, cible: cibleId, erreur: majErr.message },
    );
    return res.status(500).json({ error: 'Erreur lors de la mise à jour du compte' });
  }

  await logAuditEvent(
    supabase,
    desactiver ? 'admin_praticien_desactive' : 'admin_praticien_reactive',
    null, ip, true,
    {
      acteur: auth.userId,
      acteurEmail: auth.email,
      cible: cibleId,
      cibleEmail: cible.user.email ?? null,
    },
  );

  return res.status(200).json({ ok: true, actif: !desactiver });
}

// admin.inviter — cree un compte praticien et lui envoie un lien pour
// definir son mot de passe.
//
// ── C'est le MEME mecanisme que la recuperation, volontairement ────────
// `inviteUserByEmail` insere dans auth.users — donc le trigger
// trg_auth_users_role_par_defaut donne 'praticien', et ce chemin ne peut
// PAS produire un admin (valeur en dur dans la fonction, voir
// 20260829_roles_02_trigger_role_par_defaut.sql).
//
// Le lien envoye porte `type=invite` et ouvre une session valide alors que
// l'invite n'a jamais prouve qu'il connaissait un mot de passe. C'est
// exactement la situation que ResetPasswordPage et le verrou d'App.tsx
// traitent deja : d'ou `redirectTo` vers /reset-password, et rien de
// nouveau a ecrire cote front.
//
// ── Pas de suppression en cas d'erreur d'envoi ────────────────────────
// Si le compte est cree mais que l'email echoue, on NE supprime pas le
// compte : supprimer un compte auth est precisement ce que ce fichier
// s'interdit (voir « AUCUNE SUPPRESSION » plus haut). L'admin voit
// l'echec, et le compte apparait dans la liste avec emailConfirme a faux —
// visible, rattrapable par une seconde invitation.
async function handleAdminInviter(
  req: any, res: any, supabase: any, auth: any, ip: string, body: any,
) {
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!email || !EMAIL_REGEX.test(email)) {
    return res.status(400).json({ error: 'Adresse email invalide.' });
  }

  const origine = resoudreOrigineApp(req);
  if (!origine) {
    return res.status(500).json({ error: "Impossible de determiner l'adresse de l'application." });
  }

  const { data, error } = await supabase.auth.admin.inviteUserByEmail(email, {
    redirectTo: `${origine}/reset-password`,
  });

  if (error) {
    console.error('[admin.inviter] inviteUserByEmail:', resumeErreur(error));
    await logAuditEvent(supabase, 'admin_praticien_invite', null, ip, false, {
      acteur: auth.userId, acteurEmail: auth.email, cibleEmail: email, erreur: error.message,
    });

    // Deux cas mis a part : ce sont les seuls ou l'admin peut AGIR. Le
    // reste reste opaque cote client, et detaille dans les logs.
    const dejaInscrit = /already (been )?registered|already exists|email_exists|User already/i.test(error.message);
    if (dejaInscrit) {
      return res.status(409).json({ error: 'Un compte existe deja pour cette adresse.' });
    }
    const tropDeMails = /rate limit|too many requests|over_email_send/i.test(error.message);
    if (tropDeMails) {
      return res.status(429).json({
        error: "Trop d'invitations envoyees recemment. Reessayez dans quelques minutes.",
      });
    }
    return res.status(500).json({ error: "L'invitation n'a pas pu etre envoyee." });
  }

  await logAuditEvent(supabase, 'admin_praticien_invite', null, ip, true, {
    acteur: auth.userId, acteurEmail: auth.email,
    cible: data?.user?.id ?? null, cibleEmail: email,
  });

  return res.status(200).json({ ok: true, email });
}

// Origine publique de l'application, pour construire le lien d'invitation.
//
// APP_URL si elle est configuree ; sinon l'origine de la requete. Le second
// chemin fait confiance a un en-tete, mais la frontiere reelle n'est pas ici :
// Supabase REFUSE de rediriger vers une URL absente de sa liste
// d'autorisation (Authentication -> URL Configuration). C'est cette liste qui
// borne le risque — et une raison de plus d'y retirer le motif generique
// `*.vercel.app` en production, qui laisserait un lien d'invitation atterrir
// sur n'importe quel deploiement Vercel.
export function resoudreOrigineApp(req: {
  headers: Record<string, string | string[] | undefined>;
}): string | null {
  const configuree = process.env.APP_URL?.trim();
  if (configuree) return configuree.replace(/\/+$/, '');

  const premier = (v: string | string[] | undefined) =>
    (Array.isArray(v) ? v[0] : v)?.split(',')[0]?.trim() || null;

  const hote = premier(req.headers['x-forwarded-host']) ?? premier(req.headers.host);
  if (!hote) return null;
  const proto = premier(req.headers['x-forwarded-proto']) ?? 'https';
  return `${proto}://${hote}`;
}
