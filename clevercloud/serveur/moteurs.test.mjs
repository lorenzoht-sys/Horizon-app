// Moteurs internes : réglages, jetons, relance. Les vrais programmes sont essayés par la CI (job `connexion-cible`) ;
// ici, de faux processus.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { configurationJeton, creerVerificateurJeton } from './jetonPraticien.mjs';
import { creerJeton, demarrerMoteurs, lireReglages, masquerAdresses, variablesApplication, variablesConnexion, variablesDonnees } from './moteurs.mjs';

const secret = crypto.randomBytes(32).toString('hex');
const env = {
  APP_ENV: 'staging', PATH: '/usr/bin', POSTGRESQL_ADDON_URI: 'postgresql://u:p%40s@base.exemple:5432/horizon', SECRET_JETONS: secret,
  APP_URL: 'https://app.exemple.test', RESEND_API_KEY: 'cle-resend', STOCKAGE_CLES: 'cle-des-factures', PATIENT_SESSION_SECRET: 'secret-patient',
};

test('réglages manquants : tous cités ensemble, aucune valeur', () => {
  assert.throws(() => lireReglages({ SECRET_JETONS: 'court-et-secret', APP_URL: 'http://app.exemple.test', APP_ENV: 'production' }), e => {
    for (const nom of ['POSTGRESQL_ADDON_URI', 'SECRET_JETONS', 'APP_URL', 'RESEND_API_KEY']) assert.match(e.message, new RegExp(nom));
    assert.doesNotMatch(e.message, /court-et-secret/);
    return true;
  });
  assert.equal(lireReglages(env).adresse, 'https://app.exemple.test');
});

test('chaque moteur ne reçoit que ses propres secrets', () => {
  const r = lireReglages(env);
  for (const v of [variablesConnexion(r, env, 8080), variablesDonnees(r, env)]) {
    assert.doesNotMatch(JSON.stringify(v), /cle-des-factures|secret-patient/);
  }
  assert.doesNotMatch(JSON.stringify(variablesDonnees(r, env)), /cle-resend/);
});

test('base en TLS, connexion rangée dans son schéma, écoute locale, inscription fermée', () => {
  const r = lireReglages(env);
  const c = variablesConnexion(r, env, 8080);
  const d = variablesDonnees(r, env);
  assert.equal(c.DATABASE_URL, 'postgresql://u:p%40s@base.exemple:5432/horizon?sslmode=require&search_path=auth');
  assert.equal(d.PGRST_DB_URI, 'postgresql://u:p%40s@base.exemple:5432/horizon?sslmode=require');
  assert.deepEqual([c.GOTRUE_API_HOST, d.PGRST_SERVER_HOST, c.GOTRUE_DISABLE_SIGNUP, c.GOTRUE_RATE_LIMIT_HEADER], ['127.0.0.1', '127.0.0.1', 'true', 'X-Forwarded-For']);
  assert.equal(c.GOTRUE_JWT_SECRET, d.PGRST_JWT_SECRET);
});

test('journaux : ni e-mail ni filtre de requête', () => {
  assert.equal(masquerAdresses('{"actor_username":"jean.test+a@exemple.co.fr","id":"1"}'), '{"actor_username":"[e-mail]","id":"1"}');
  assert.equal(masquerAdresses('GET /x?email=a%40b.fr&y=1'), 'GET /x?email=[e-mail]&y=1');
  assert.equal(masquerAdresses('{"level":"warning","msg":"ok"}'), '{"level":"warning","msg":"ok"}');
  const r = lireReglages(env);
  assert.equal(variablesConnexion(r, env, 8080).GOTRUE_LOG_LEVEL, 'warn');
  assert.equal(variablesDonnees(r, env).PGRST_LOG_LEVEL, 'crit');
});

test('jeton du serveur : signature valide, rôle service_role, jamais pris pour un praticien', async () => {
  const jeton = variablesApplication(lireReglages(env), 8080).SUPABASE_SERVICE_ROLE_KEY;
  const [h, c, s] = jeton.split('.');
  assert.equal(crypto.createHmac('sha256', secret).update(`${h}.${c}`).digest('base64url'), s);
  assert.equal(JSON.parse(Buffer.from(c, 'base64url')).role, 'service_role');
  const { getUser } = creerVerificateurJeton(configurationJeton({ AUTH_JWT_SECRET: secret }));
  assert.equal((await getUser(jeton)).data.user, null);
  assert.equal(JSON.parse(Buffer.from(creerJeton('anon', secret, 60, 1_000_000).split('.')[1], 'base64url')).exp, 1060);
});

/** Faux lanceur : `migrate` réussit aussitôt, les moteurs tournent jusqu'à ce qu'on les arrête. */
function fauxLanceur({ codeMigration = 0 } = {}) {
  const lances = [];
  const lancer = (commande, args) => {
    const p = new EventEmitter();
    p.exitCode = null;
    p.commande = commande;
    p.kill = () => { p.tue = true; };
    p.finir = code => { p.exitCode = code; p.emit('exit', code); };
    lances.push(p);
    if (args[0] === 'migrate') setImmediate(() => p.finir(codeMigration));
    return p;
  };
  return { lances, lancer };
}
const commandes = { connexion: 'auth', donnees: 'postgrest' };

test('démarrage, relance après un arrêt, abandon après cinq', async t => {
  t.mock.method(console, 'error', () => {});
  t.mock.method(console, 'log', () => {});
  const { lances, lancer } = fauxLanceur();
  let abandons = 0;
  const m = await demarrerMoteurs({ env, port: 8080, lancer, requeter: async () => ({ ok: true }), commandes, abandonner: () => { abandons++; } });
  assert.deepEqual(lances.map(p => p.commande), ['auth', 'auth', 'postgrest']);
  assert.equal(await m.sante(), true);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (let i = 1; i <= 5; i++) {
    lances.filter(p => p.commande === 'postgrest').at(-1).finir(1);
    t.mock.timers.tick(500 * i);
  }
  assert.equal(lances.filter(p => p.commande === 'postgrest').length, 5);
  assert.equal(abandons, 1);
  assert.equal(lances[1].tue, true); // l'autre moteur est arrêté avec lui
});

test('arrêt demandé : aucun moteur relancé', async t => {
  t.mock.method(console, 'log', () => {});
  const { lances, lancer } = fauxLanceur();
  const m = await demarrerMoteurs({ env, port: 8080, lancer, requeter: async () => ({ ok: true }), commandes });
  m.arreter();
  lances.slice(1).forEach(p => p.finir(0));
  await new Promise(r => { setTimeout(r, 600); });
  assert.equal(lances.length, 3);
});

test('tables de connexion impossibles à préparer : rien ne démarre', async () => {
  const { lances, lancer } = fauxLanceur({ codeMigration: 1 });
  await assert.rejects(demarrerMoteurs({ env, port: 8080, lancer, requeter: async () => ({ ok: true }), commandes }), /migrate a échoué/);
  assert.equal(lances.length, 1);
});

test('moteur muet : démarrage refusé, les deux sont arrêtés', async () => {
  const { lances, lancer } = fauxLanceur();
  await assert.rejects(demarrerMoteurs({ env, port: 8080, lancer, requeter: async () => { throw new Error('refusé'); }, delai: 300, commandes }), /ne répond pas/);
  assert.ok(lances.slice(1).every(p => p.tue));
});
