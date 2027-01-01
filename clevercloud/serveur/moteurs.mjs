// Connexion des praticiens et accès aux données, lancés DANS l'application (2027-01-01, migration HDS).
//
// Supabase assemble des logiciels libres. Deux d'entre eux font tourner Horizon aujourd'hui, et se lancent tels quels :
//   - Supabase Auth (« GoTrue », licence MIT) : comptes, mots de passe, invitations, « mot de passe oublié » ;
//   - PostgREST (licence MIT) : lecture et écriture des tables, règles d'accès comprises.
// Les deux programmes sont dans l'image (Dockerfile.app), n'écoutent que sur 127.0.0.1 et ne sont joignables que par le
// relais de serveur.mjs (/auth/v1 et /rest/v1, les chemins de supabase-js). Conséquences :
//   - le front, api/admin.ts et les six vérifications de jeton gardent leur code : c'est le MÊME service qu'aujourd'hui ;
//   - les mots de passe actuels restent valables (même table, mêmes empreintes) ;
//   - une seule application à héberger, tout en zone HDS : ni Keycloak, ni seconde application pour PostgREST.
//
// Éteint par défaut : MOTEURS_INTERNES=1 l'active. Un seul secret, SECRET_JETONS, signe les jetons des praticiens et
// celui du serveur ; ce module en déduit tout le reste, pour qu'il n'y ait rien à recopier d'un service à l'autre.

import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import readline from 'node:readline';

const PORT_CONNEXION = 9999;
const PORT_DONNEES = 3000;
const PORT_DONNEES_SANTE = 3001;
const DELAI_DEMARRAGE_MS = 60_000;
// Un moteur qui s'arrête est relancé. Au-delà de tant d'arrêts en dix minutes, l'application s'arrête aussi : la
// plateforme redémarre une instance neuve, et la panne se voit au lieu de tourner en rond.
const ARRETS_MAX = 5;
const FENETRE_ARRETS_MS = 10 * 60_000;

export const moteursActifs = (env = process.env) => env.MOTEURS_INTERNES === '1';

/** Jeton signé HS256, comme ceux qu'émettent Supabase et Supabase Auth. */
export function creerJeton(role, secret, dureeSecondes, maintenant = Date.now()) {
  const code = objet => Buffer.from(JSON.stringify(objet)).toString('base64url');
  const iat = Math.floor(maintenant / 1000);
  const corps = `${code({ alg: 'HS256', typ: 'JWT' })}.${code({ role, iss: 'horizon', iat, exp: iat + dureeSecondes })}`;
  return `${corps}.${crypto.createHmac('sha256', secret).update(corps).digest('base64url')}`;
}

/** Réglages lus et vérifiés d'un coup : toutes les erreurs ensemble, sans jamais citer une valeur. */
export function lireReglages(env = process.env) {
  const erreurs = [];
  const exiger = (nom, valide, attendu) => {
    const v = (env[nom] ?? '').trim();
    if (!valide(v)) erreurs.push(`${nom} : ${attendu}`);
    return v;
  };
  const base = exiger('POSTGRESQL_ADDON_URI', v => /^postgres(ql)?:\/\/.+/.test(v), "adresse de la base, fournie par l'add-on PostgreSQL");
  const secret = exiger('SECRET_JETONS', v => v.length >= 32, '32 caractères au minimum');
  const adresse = exiger('APP_URL', v => /^https:\/\/[^/]+$/.test(v) || (env.APP_ENV !== 'production' && /^http:\/\/[^/]+$/.test(v)), "adresse publique de l'application, en https, sans barre finale");
  const resend = exiger('RESEND_API_KEY', v => v !== '', "clé d'envoi des e-mails (invitation, mot de passe oublié)");
  if (erreurs.length) throw new Error(`Réglages à corriger :\n  - ${erreurs.join('\n  - ')}`);
  return { base, secret, adresse, resend };
}

function adresseBase(base, env, parametres = {}) {
  const url = new URL(base);
  url.searchParams.set('sslmode', env.PG_SSLMODE || 'require');
  for (const [nom, valeur] of Object.entries(parametres)) url.searchParams.set(nom, valeur);
  return url.toString();
}

/** Variables de Supabase Auth. Rien d'autre ne lui est transmis : il ne voit ni les clés des factures, ni celles de Cellar. */
export function variablesConnexion(reglages, env, port) {
  const { base, secret, adresse, resend } = reglages;
  const courriel = nom => `http://127.0.0.1:${port}/__courriels/${nom}.html`;
  return {
    GOTRUE_DB_DRIVER: 'postgres',
    DATABASE_URL: adresseBase(base, env, { search_path: 'auth' }),
    DB_NAMESPACE: 'auth',
    GOTRUE_DB_MAX_POOL_SIZE: '5',
    GOTRUE_API_HOST: '127.0.0.1',
    PORT: String(PORT_CONNEXION),
    API_EXTERNAL_URL: `${adresse}/auth/v1`,
    GOTRUE_SITE_URL: adresse,
    GOTRUE_URI_ALLOW_LIST: `${adresse}/**`,
    GOTRUE_JWT_SECRET: secret,
    GOTRUE_JWT_EXP: '3600',
    GOTRUE_JWT_AUD: 'authenticated',
    GOTRUE_JWT_DEFAULT_GROUP_NAME: 'authenticated',
    GOTRUE_JWT_ADMIN_ROLES: 'service_role',
    // Un compte ne naît que d'une invitation (api/admin.ts).
    GOTRUE_DISABLE_SIGNUP: 'true',
    GOTRUE_EXTERNAL_EMAIL_ENABLED: 'true',
    GOTRUE_EXTERNAL_PHONE_ENABLED: 'false',
    GOTRUE_EXTERNAL_ANONYMOUS_USERS_ENABLED: 'false',
    GOTRUE_MAILER_AUTOCONFIRM: 'false',
    GOTRUE_PASSWORD_MIN_LENGTH: '10', // même minimum que l'écran (ResetPasswordPage.tsx)
    GOTRUE_MFA_TOTP_ENROLL_ENABLED: 'true',
    GOTRUE_MFA_TOTP_VERIFY_ENABLED: 'true',
    GOTRUE_SECURITY_REFRESH_TOKEN_ROTATION_ENABLED: 'true',
    GOTRUE_SECURITY_REFRESH_TOKEN_REUSE_INTERVAL: '10',
    // Essais par adresse IP, mot de passe compris : 30 par 5 minutes. Le serveur ne laisse passer qu'UNE adresse dans cet
    // en-tête (normaliserIp) ; sans lui, Supabase Auth n'applique aucune limite.
    GOTRUE_RATE_LIMIT_HEADER: 'X-Forwarded-For',
    GOTRUE_RATE_LIMIT_TOKEN_REFRESH: '30',
    GOTRUE_SMTP_HOST: env.SMTP_HOTE || 'smtp.resend.com',
    GOTRUE_SMTP_PORT: env.SMTP_PORT || '465',
    GOTRUE_SMTP_USER: 'resend',
    GOTRUE_SMTP_PASS: resend,
    GOTRUE_SMTP_ADMIN_EMAIL: env.CONNEXION_EXPEDITEUR || 'connexion@horizon-suivi.fr',
    GOTRUE_SMTP_SENDER_NAME: 'Horizon',
    GOTRUE_MAILER_URLPATHS_INVITE: '/auth/v1/verify',
    GOTRUE_MAILER_URLPATHS_RECOVERY: '/auth/v1/verify',
    GOTRUE_MAILER_URLPATHS_CONFIRMATION: '/auth/v1/verify',
    GOTRUE_MAILER_URLPATHS_EMAIL_CHANGE: '/auth/v1/verify',
    GOTRUE_MAILER_SUBJECTS_INVITE: 'Votre accès à Horizon',
    GOTRUE_MAILER_SUBJECTS_RECOVERY: 'Votre nouveau mot de passe Horizon',
    GOTRUE_MAILER_TEMPLATES_INVITE: courriel('invitation'),
    GOTRUE_MAILER_TEMPLATES_RECOVERY: courriel('mot-de-passe'),
    GOTRUE_LOG_LEVEL: 'warn',
  };
}

/** Variables de PostgREST : celles de clevercloud/postgrest/variables.env.example, en écoute locale. */
export function variablesDonnees(reglages, env) {
  return {
    PGRST_DB_URI: adresseBase(reglages.base, env),
    PGRST_DB_SCHEMAS: 'public',
    PGRST_DB_EXTRA_SEARCH_PATH: 'public,extensions',
    PGRST_DB_ANON_ROLE: 'anon',
    PGRST_DB_POOL: env.PGRST_DB_POOL || '10',
    PGRST_DB_MAX_ROWS: '1000',
    PGRST_OPENAPI_MODE: 'disabled',
    PGRST_JWT_SECRET: reglages.secret,
    PGRST_SERVER_HOST: '127.0.0.1',
    PGRST_SERVER_PORT: String(PORT_DONNEES),
    PGRST_ADMIN_SERVER_PORT: String(PORT_DONNEES_SANTE),
    // « crit » : dès « error », PostgREST recopie l'adresse des requêtes ratées, filtres compris (noms, identifiants).
    PGRST_LOG_LEVEL: 'crit',
    // Double authentification, contrôlée avant chaque requête (supabase/migrations/20270104100000_second_facteur.sql).
    PGRST_DB_PRE_REQUEST: 'public.exiger_second_facteur',
  };
}

/**
 * Ce que lisent les routes api/, les fonctions et le relais. Le serveur s'appelle lui-même en local : aucune requête ne
 * ressort par internet. Le jeton du serveur est refait à chaque démarrage, il n'est écrit nulle part.
 */
export function variablesApplication(reglages, port) {
  const local = `http://127.0.0.1:${port}`;
  return {
    SUPABASE_URL: local,
    VITE_SUPABASE_URL: local,
    SUPABASE_SERVICE_ROLE_KEY: creerJeton('service_role', reglages.secret, 365 * 86_400),
    POSTGREST_URL: `http://127.0.0.1:${PORT_DONNEES}`,
    CONNEXION_URL: `http://127.0.0.1:${PORT_CONNEXION}`,
  };
}

// Supabase Auth écrit l'e-mail de la personne à chaque connexion, quel que soit le niveau demandé (constaté en CI le
// 2027-01-01). Le journal complet reste en base (auth.audit_log_entries) ; celui de la plateforme n'en garde aucun.
const ADRESSE = /[^\s"'<>:,;=\\]+(?:@|%40)[^\s"'<>:,;=\\&]+\.[a-z]{2,}/gi;
export const masquerAdresses = ligne => ligne.replace(ADRESSE, '[e-mail]');

function recopierJournal(processus) {
  for (const flux of [processus.stdout, processus.stderr]) {
    if (flux) readline.createInterface({ input: flux }).on('line', l => console.log(masquerAdresses(l)));
  }
}

const attendre = ms => new Promise(r => { setTimeout(r, ms); });

async function attendrePret(nom, url, processus, requeter, delai) {
  const fin = Date.now() + delai;
  while (Date.now() < fin) {
    if (processus.exitCode !== null) throw new Error(`${nom} s'est arrêté au démarrage (code ${processus.exitCode})`);
    try {
      if ((await requeter(url)).ok) return;
    } catch { /* pas encore à l'écoute */ }
    await attendre(250);
  }
  throw new Error(`${nom} ne répond pas après ${Math.round(delai / 1000)} s`);
}

/** Lance une commande et attend sa fin. */
function executer(commande, args, variables, lancer) {
  return new Promise((resolve, reject) => {
    const p = lancer(commande, args, { env: variables, stdio: ['ignore', 'pipe', 'pipe'] });
    recopierJournal(p);
    p.on('error', e => reject(new Error(`${commande} introuvable ou non exécutable (${e.code ?? 'erreur'})`)));
    p.on('exit', code => (code === 0 ? resolve() : reject(new Error(`${commande} ${args.join(' ')} a échoué (code ${code})`))));
  });
}

/**
 * Prépare les tables de connexion, lance les deux moteurs et attend qu'ils répondent. `abandonner` est appelé quand un
 * moteur s'arrête trop souvent. Rend `arreter`, à appeler quand l'application s'arrête.
 */
export async function demarrerMoteurs({
  env = process.env, port, lancer = spawn, requeter = fetch, delai = DELAI_DEMARRAGE_MS,
  abandonner = () => process.exit(1),
  commandes = { connexion: env.BIN_CONNEXION || 'auth', donnees: env.BIN_DONNEES || 'postgrest' },
}) {
  const reglages = lireReglages(env);
  const commun = { PATH: env.PATH ?? '' };
  const moteurs = [
    { nom: 'connexion', commande: commandes.connexion, args: ['serve'], env: { ...commun, ...variablesConnexion(reglages, env, port) }, sante: `http://127.0.0.1:${PORT_CONNEXION}/health` },
    { nom: 'données', commande: commandes.donnees, args: [], env: { ...commun, ...variablesDonnees(reglages, env) }, sante: `http://127.0.0.1:${PORT_DONNEES_SANTE}/ready` },
  ];

  let arrete = false;
  const enCours = new Map();
  function demarrer(m) {
    const p = lancer(m.commande, m.args, { env: m.env, stdio: ['ignore', 'pipe', 'pipe'] });
    recopierJournal(p);
    enCours.set(m.nom, p);
    // Sans écouteur, un programme introuvable arrêterait le serveur sur une erreur illisible.
    p.on('error', e => { console.error(`[moteurs] ${m.nom} : lancement impossible (${e.code ?? 'erreur'})`); surArret(m); });
    p.on('exit', code => { if (enCours.get(m.nom) === p) surArret(m, code); });
    return p;
  }
  function surArret(m, code) {
    if (arrete) return;
    const t = Date.now();
    m.arrets = [...(m.arrets ?? []).filter(a => t - a < FENETRE_ARRETS_MS), t];
    console.error(`[moteurs] ${m.nom} arrêté (code ${code ?? 'inconnu'}), ${m.arrets.length} fois en 10 minutes.`);
    if (m.arrets.length >= ARRETS_MAX) { arreter(); abandonner(); return; }
    setTimeout(() => { if (!arrete) demarrer(m); }, 500 * m.arrets.length).unref();
  }
  function arreter() {
    arrete = true;
    for (const p of enCours.values()) p.kill('SIGTERM');
  }

  await executer(commandes.connexion, ['migrate'], moteurs[0].env, lancer);
  try {
    await Promise.all(moteurs.map(m => attendrePret(m.nom, m.sante, demarrer(m), requeter, delai)));
  } catch (e) {
    arreter();
    throw e;
  }
  console.log('[moteurs] connexion et données prêtes.');
  return { arreter, sante: () => Promise.all(moteurs.map(async m => { try { return (await requeter(m.sante)).ok; } catch { return false; } })).then(r => r.every(Boolean)) };
}
