// Connexion des praticiens sur la cible, contre l'image réelle et les vrais moteurs (job `connexion-cible` de la CI,
// 2027-01-01) : comptes transférés avec leur mot de passe, invitation, mot de passe oublié, désactivation, panne.
// Même bibliothèque que le front (supabase-js). Comptes et personnes fictifs, e-mails reçus par un faux serveur SMTP.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';
import { chromium } from '@playwright/test';
import { creerJeton } from '../serveur/moteurs.mjs';

const { APP_URL, SECRET_JETONS, MOT_DE_PASSE, PORT_SMTP = '2525', CONTENEUR = 'horizon' } = process.env;
const A = { id: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'praticien-a@example.com' }; // administrateur
const B = { id: 'bbbbbbbb-0000-4000-8000-000000000002', email: 'praticien-b@example.com' };
const NOUVEAU = 'nouveau-praticien@example.com';
const anon = creerJeton('anon', SECRET_JETONS, 3600);

const client = () => createClient(APP_URL, anon, { auth: { persistSession: false, autoRefreshToken: false } });
const attendre = ms => new Promise(r => { setTimeout(r, ms); });
async function connecter(email, password = MOT_DE_PASSE) {
  const c = client();
  const { data, error } = await c.auth.signInWithPassword({ email, password });
  return { c, session: data.session, error };
}
const administrer = async (session, corps) => {
  const r = await fetch(`${APP_URL}/api/admin`, { method: 'POST', headers: { authorization: `Bearer ${session.access_token}`, 'content-type': 'application/json' }, body: JSON.stringify(corps) });
  return { statut: r.status, corps: await r.json() };
};

// ── Faux serveur SMTP : garde chaque message reçu ───────────────────────────
const recus = [];
const smtp = net.createServer(s => {
  let corps = null;
  let tampon = '';
  s.on('error', () => {});
  s.write('220 essai\r\n');
  s.on('data', d => {
    tampon += d.toString('utf8');
    let i;
    while ((i = tampon.indexOf('\r\n')) >= 0) {
      const l = tampon.slice(0, i);
      tampon = tampon.slice(i + 2);
      if (corps !== null) {
        if (l === '.') { recus.push(corps); corps = null; s.write('250 reçu\r\n'.replace('ç', 'c')); } else corps += `${l}\n`;
      } else if (/^DATA/i.test(l)) { corps = ''; s.write('354 allez-y\r\n'); } else if (/^QUIT/i.test(l)) { s.end('221 fin\r\n'); } else s.write('250 ok\r\n');
    }
  });
});
/** Lien du dernier e-mail envoyé à cette adresse (corps « quoted-printable »). */
async function lienRecu(email, motif) {
  for (let i = 0; i < 40; i++) {
    const m = recus.findLast(t => t.includes(email) && motif.test(t));
    if (m) {
      const clair = m.replace(/=\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/&amp;/g, '&');
      return { lien: /href="([^"]+)"/.exec(clair)[1], texte: clair };
    }
    await attendre(250);
  }
  throw new Error(`aucun e-mail reçu (${recus.length} au total)`);
}
async function suivre(lien) {
  assert.ok(lien.startsWith(`${APP_URL}/auth/v1/verify?`), `le lien vise l'application : ${lien.split('?')[0]}`);
  const r = await fetch(lien, { redirect: 'manual' });
  const arrivee = new URL(r.headers.get('location'));
  return { page: arrivee.origin + arrivee.pathname, jetons: new URLSearchParams(arrivee.hash.slice(1)) };
}

before(() => new Promise(r => { smtp.listen(Number(PORT_SMTP), '127.0.0.1', r); }));
after(() => smtp.close());

test('un praticien se connecte avec son mot de passe actuel et garde son identifiant', async () => {
  const { session, error } = await connecter(A.email);
  assert.equal(error, null);
  assert.equal(session.user.id, A.id);
});

test('mauvais mot de passe, inscription libre, jeton forgé : refusés', async () => {
  assert.ok((await connecter(A.email, 'pas-le-bon-mot')).error);
  assert.ok((await client().auth.signUp({ email: 'intrus@example.com', password: 'Un-mot-de-passe-1' })).error);
  const r = await fetch(`${APP_URL}/rest/v1/participants?select=id`, { headers: { authorization: `Bearer ${creerJeton('service_role', 'x'.repeat(64), 60)}` } });
  assert.equal(r.status, 401);
});

test('chacun ne lit que ses bénéficiaires ; sans connexion, rien', async () => {
  for (const [p, prenom] of [[A, 'Alix'], [B, 'Benoît']]) {
    const { c } = await connecter(p.email);
    const { data, error } = await c.from('participants').select('prenom');
    assert.equal(error, null);
    assert.deepEqual(data.map(x => x.prenom), [prenom]);
  }
  assert.ok((await client().from('participants').select('prenom')).error);
});

test("les tables de connexion ne sont pas lisibles par l'API de données", async () => {
  const { session } = await connecter(A.email);
  for (const entetes of [{}, { 'accept-profile': 'auth' }]) {
    const r = await fetch(`${APP_URL}/rest/v1/users?select=encrypted_password`, { headers: { authorization: `Bearer ${session.access_token}`, ...entetes } });
    assert.ok(r.status >= 400, `statut ${r.status}`);
  }
});

test("l'écran de connexion de l'application fonctionne sur la cible", async () => {
  const navigateur = await chromium.launch({ channel: 'chrome' }) /* celui de la machine de CI */;
  try {
    const page = await navigateur.newPage();
    const refus = [];
    page.on('console', m => { if (/Content Security Policy/i.test(m.text())) refus.push(m.text()); });
    await page.goto(`${APP_URL}/login`);
    await page.fill('#login-email', B.email);
    await page.fill('#login-password', MOT_DE_PASSE);
    await page.click('button[type=submit]');
    await page.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 20_000 });
    assert.deepEqual(refus, []);
  } finally {
    await navigateur.close();
  }
});

test('administration : liste des comptes réservée à un administrateur', async () => {
  const admin = (await connecter(A.email)).session;
  const r = await administrer(admin, { action: 'admin.comptes' });
  assert.equal(r.statut, 200);
  assert.deepEqual(r.corps.comptes.map(c => c.id).sort(), [A.id, B.id]);
  assert.equal((await administrer((await connecter(B.email)).session, { action: 'admin.comptes' })).statut, 403);
});

test('invitation : e-mail en français, lien à usage unique, premier mot de passe, rôle praticien', async () => {
  const admin = (await connecter(A.email)).session;
  const envoi = await administrer(admin, { action: 'admin.inviter', email: NOUVEAU });
  assert.equal(envoi.statut, 200, JSON.stringify(envoi.corps));
  const { lien, texte } = await lienRecu(NOUVEAU, /invite/);
  assert.match(texte, /Choisir mon mot de passe/);
  const { page, jetons } = await suivre(lien);
  assert.equal(page, `${APP_URL}/reset-password`);
  assert.equal(jetons.get('type'), 'invite');

  const c = client();
  await c.auth.setSession({ access_token: jetons.get('access_token'), refresh_token: jetons.get('refresh_token') });
  assert.ok((await c.auth.updateUser({ password: 'court' })).error, 'dix caractères au minimum');
  assert.equal((await c.auth.updateUser({ password: 'Premier-mot-de-passe-1' })).error, null);
  assert.equal((await connecter(NOUVEAU, 'Premier-mot-de-passe-1')).error, null);
  assert.equal((await suivre(lien)).jetons.get('access_token'), null, 'le lien a déjà servi');

  const compte = (await administrer(admin, { action: 'admin.comptes' })).corps.comptes.find(x => x.email === NOUVEAU);
  assert.equal(compte.appRole, 'praticien');
});

test('mot de passe oublié', async () => {
  assert.equal((await client().auth.resetPasswordForEmail(NOUVEAU, { redirectTo: `${APP_URL}/reset-password` })).error, null);
  const { jetons, page } = await suivre((await lienRecu(NOUVEAU, /recovery/)).lien);
  assert.equal(page, `${APP_URL}/reset-password`);
  assert.equal(jetons.get('type'), 'recovery');
});

test('compte désactivé : connexion refusée, session non renouvelée ; réactivé, il revient', async () => {
  const admin = (await connecter(A.email)).session;
  const { c, session } = await connecter(B.email);
  assert.equal((await administrer(admin, { action: 'admin.desactiver', praticienId: B.id })).statut, 200);
  assert.ok((await connecter(B.email)).error);
  assert.ok((await c.auth.refreshSession({ refresh_token: session.refresh_token })).error);
  assert.equal((await administrer(admin, { action: 'admin.reactiver', praticienId: B.id })).statut, 200);
  assert.equal((await connecter(B.email)).error, null);
});

// Code à six chiffres d'une application de codes (RFC 6238).
function codeTotp(cle, t = Date.now()) {
  let bits = '';
  for (const c of cle.replace(/=+$/, '')) bits += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0');
  const secret = Buffer.from(bits.match(/.{8}/g).map(o => parseInt(o, 2)));
  const compteur = Buffer.alloc(8);
  compteur.writeBigUInt64BE(BigInt(Math.floor(t / 30_000)));
  const h = crypto.createHmac('sha1', secret).update(compteur).digest();
  return String((h.readUInt32BE(h[19] & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

test('double authentification : le mot de passe seul ne lit plus rien, ni en base ni par les routes', async t => {
  const ancienne = (await connecter(A.email)).c;
  const { c, session } = await connecter(A.email);
  const lire = async cl => cl.from('participants').select('id');
  assert.ok((await lire(c)).data.length > 0, 'avant activation : rien ne change');
  const ajout = await c.auth.mfa.enroll({ factorType: 'totp', issuer: 'Horizon', friendlyName: 'Essai' });
  assert.equal(ajout.error, null);
  assert.ok((await lire(c)).data.length > 0, 'activation commencée mais non confirmée : rien ne change');
  assert.ok((await c.auth.mfa.challengeAndVerify({ factorId: ajout.data.id, code: '000000' })).error, 'mauvais code refusé');
  const cle = ajout.data.totp.secret;
  assert.equal((await c.auth.mfa.challengeAndVerify({ factorId: ajout.data.id, code: codeTotp(cle) })).error, null);
  t.after(async () => { assert.equal((await c.auth.mfa.unenroll({ factorId: ajout.data.id })).error, null); });
  assert.ok((await lire(c)).data.length > 0, 'avec le code : accès complet');

  const vole = await connecter(A.email);
  assert.equal(vole.error, null);
  for (const [nom, r] of [
    ['table', await lire(vole.c)],
    ['fonction', await vole.c.rpc('mes_participants')],
    ['écriture', await vole.c.from('categories_seance').insert({ praticien_id: A.id, nom: 'vol' })],
    ['session ouverte avant', await lire(ancienne)],
  ]) assert.equal(r.status, 403, `${nom} : refusé`);
  assert.equal((await administrer(vole.session, { action: 'admin.comptes' })).statut, 403);
  assert.notEqual((await administrer(session, { action: 'admin.comptes' })).statut, 200, "jeton d'avant l'activation");
  assert.ok((await vole.c.auth.updateUser({ password: 'mot-de-passe-vole' })).error, 'changement de mot de passe refusé');
  assert.ok((await vole.c.auth.mfa.unenroll({ factorId: ajout.data.id })).error, 'retrait refusé sans le code');
  const autre = (await connecter(B.email)).c;
  assert.equal((await lire(autre)).error, null, 'un praticien sans double authentification : rien ne change');

  // L'écran : mot de passe, puis code, puis application.
  const navigateur = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await navigateur.newPage();
    await page.goto(`${APP_URL}/login`);
    await page.getByLabel('Email professionnel', { exact: true }).fill(A.email);
    await page.getByLabel('Mot de passe', { exact: true }).fill(MOT_DE_PASSE);
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await page.getByRole('heading', { name: 'Votre code de connexion' }).waitFor();
    await page.reload();
    await page.getByRole('heading', { name: 'Votre code de connexion' }).waitFor();
    await page.getByLabel('Code à 6 chiffres').fill('000000');
    await page.getByRole('button', { name: 'Continuer' }).click();
    await page.getByRole('alert').waitFor();
    // Un code ne sert qu'une fois : attendre le suivant.
    await attendre(30_000 - (Date.now() % 30_000) + 500);
    await page.getByLabel('Code à 6 chiffres').fill(codeTotp(cle));
    await page.getByRole('button', { name: 'Continuer' }).click();
    await page.waitForURL(u => u.pathname !== '/login');
  } finally { await navigateur.close(); }
});

test("un moteur qui s'arrête est relancé", async () => {
  const { c } = await connecter(A.email);
  execFileSync('docker', ['exec', CONTENEUR, 'pkill', 'postgrest']);
  await attendre(500);
  for (let i = 0; i < 40; i++) {
    const { data } = await c.from('participants').select('prenom');
    if (data?.length === 1) return;
    await attendre(500);
  }
  assert.fail('PostgREST ne répond plus');
});

test("les essais de mot de passe sont limités par adresse, même si l'appelant en invente", async () => {
  const statuts = [];
  for (let i = 0; i < 45; i++) {
    const r = await fetch(`${APP_URL}/auth/v1/token?grant_type=password`, {
      method: 'POST', headers: { 'content-type': 'application/json', apikey: anon, 'x-forwarded-for': `10.0.0.${i}, 203.0.113.77` },
      body: JSON.stringify({ email: A.email, password: `essai-${i}` }),
    });
    statuts.push(r.status);
  }
  assert.ok(statuts.includes(429), `statuts : ${[...new Set(statuts)]}`);
});

test('journaux : ni e-mail, ni nom, ni mot de passe, ni jeton', () => {
  const journaux = execFileSync('sh', ['-c', `docker logs ${CONTENEUR} 2>&1`]).toString();
  for (const interdit of ['@example.com', 'Alix', 'Benoît', MOT_DE_PASSE, SECRET_JETONS, 'eyJ']) {
    const ligne = journaux.split('\n').find(l => l.includes(interdit));
    assert.equal(ligne, undefined, `« ${interdit.slice(0, 6)}… » trouvé dans les journaux`);
  }
});
