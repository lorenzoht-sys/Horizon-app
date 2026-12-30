// `node --test clevercloud/` : chiffrement des fichiers déposés dans Cellar et liens de téléchargement.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { chiffrer, dechiffrer, lienSigne, lireCles, verifierLien } from './chiffrementFichiers.mjs';
import { creerServeur } from './serveur.mjs';
import { creerStockageS3 } from './stockageS3.mjs';

const A = crypto.randomBytes(32);
const B = crypto.randomBytes(32);
const PDF = Buffer.from('%PDF-1.7 facture fictive de Camille Exemple');
const OU = 'factures/p1/F-1.pdf';

test('aller-retour, et deux dépôts du même fichier ne se ressemblent pas', () => {
  const x = chiffrer(PDF, OU, [A]);
  assert.deepEqual(dechiffrer(x, OU, [A]), PDF);
  assert.equal(x.includes('Camille'), false);
  assert.notDeepEqual(chiffrer(PDF, OU, [A]), x);
  assert.deepEqual(dechiffrer(chiffrer(Buffer.alloc(0), OU, [A]), OU, [A]), Buffer.alloc(0));
});

test('refusé : un seul octet changé n\'importe où, fichier tronqué, autre chemin, fichier en clair', () => {
  const x = chiffrer(PDF, OU, [A]);
  for (let i = 0; i < x.length; i++) {
    const y = Buffer.from(x);
    y[i] ^= 1;
    assert.throws(() => dechiffrer(y, OU, [A]), `octet ${i}`);
  }
  for (const n of [0, 3, 39, x.length - 1]) assert.throws(() => dechiffrer(x.subarray(0, n), OU, [A]));
  assert.throws(() => dechiffrer(x, 'factures/p2/F-1.pdf', [A]), /altéré/);
  assert.throws(() => dechiffrer(PDF, OU, [A]), /non chiffré/);
});

test('changement de clé : les anciens fichiers restent lisibles tant que l\'ancienne clé est gardée', () => {
  const ancien = chiffrer(PDF, OU, [A]);
  assert.deepEqual(dechiffrer(ancien, OU, [B, A]), PDF);
  assert.deepEqual(dechiffrer(chiffrer(PDF, OU, [B, A]), OU, [B]), PDF);
  assert.throws(() => dechiffrer(ancien, OU, [B]), /Clé de déchiffrement inconnue/);
});

test('clés : absentes, trop courtes ou mal copiées, le démarrage échoue sans les montrer', () => {
  assert.throws(() => lireCles({}), /obligatoire/);
  assert.throws(() => lireCles({ STOCKAGE_CLES: ' , ' }), /obligatoire/);
  const courte = crypto.randomBytes(16).toString('base64');
  for (const texte of [courte, `${A.toString('base64')},${courte}`, `${A.toString('base64').slice(0, -1)}`, `?${A.toString('base64')}`]) {
    assert.throws(() => lireCles({ STOCKAGE_CLES: texte }), e => /clé n° \d/.test(e.message) && !e.message.includes(courte));
  }
  assert.deepEqual(lireCles({ STOCKAGE_CLES: `${B.toString('base64')}, ${A.toString('base64')}` }), [B, A]);
});

test('lien : valable jusqu\'à sa fin, faux dès qu\'un élément change', () => {
  const t0 = new Date('2026-12-30T10:00:00Z');
  const apres = s => new Date(t0.getTime() + s * 1000);
  const url = new URL(lienSigne(OU, 60, 'Facture-F-1.pdf', [A], t0), 'https://app.exemple.fr');
  assert.deepEqual(verifierLien(url, [A], apres(59)), { fichier: OU, nom: 'Facture-F-1.pdf' });
  assert.deepEqual(verifierLien(url, [B, A], apres(0)), { fichier: OU, nom: 'Facture-F-1.pdf' });
  assert.equal(verifierLien(url, [A], apres(60)), null);
  assert.equal(verifierLien(url, [B], apres(0)), null);
  for (const change of [u => { u.pathname = u.pathname.replace('p1', 'p2'); }, u => u.searchParams.set('fin', '9999999999'),
    u => u.searchParams.set('nom', 'autre.pdf'), u => u.searchParams.delete('s'), u => u.searchParams.set('s', 'AAAA')]) {
    const u = new URL(url);
    change(u);
    assert.equal(verifierLien(u, [A], apres(0)), null, u.search);
  }
});

test('bout en bout : dépôt chiffré, lien ouvert par le serveur, PDF lisible à l\'arrivée', async () => {
  const objets = new Map();
  const s3 = http.createServer(async (req, res) => {
    const m = [];
    for await (const x of req) m.push(x);
    if (req.method === 'PUT') { objets.set(req.url, Buffer.concat(m)); return res.end(); }
    const o = objets.get(req.url);
    if (!o) { res.statusCode = 404; return res.end(); }
    res.end(req.method === 'HEAD' ? undefined : o);
  });
  await new Promise(r => s3.listen(0, '127.0.0.1', r));
  const conf = { hote: `127.0.0.1:${s3.address().port}`, region: 'us-east-1', cleId: 'c', secret: 's', schema: 'http', cles: [A], adressePublique: '' };
  const serveur = creerServeur({ dossierApi: '/inexistant', dossierStatique: '/inexistant', dossierFonctions: '/inexistant', servirFront: false, regles: [], postgrest: undefined, confStockage: conf });
  await new Promise(r => serveur.listen(0, '127.0.0.1', r));
  try {
    const factures = creerStockageS3({ ...conf, adressePublique: `http://127.0.0.1:${serveur.address().port}` }).from('factures');
    assert.equal((await factures.upload('p1/F-1.pdf', PDF)).error, null);
    assert.equal(objets.get('/factures/p1/F-1.pdf').includes('Camille'), false);

    const { data } = await factures.createSignedUrl('p1/F-1.pdf', 60, { download: 'Facture n° "1".pdf' });
    const rep = await fetch(data.signedUrl);
    assert.equal(rep.status, 200);
    assert.deepEqual(Buffer.from(await rep.arrayBuffer()), PDF);
    assert.equal(rep.headers.get('content-type'), 'application/pdf');
    assert.equal(rep.headers.get('cache-control'), 'no-store');
    assert.equal(rep.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(rep.headers.get('content-disposition'), 'attachment; filename="Facture_n___1_.pdf"; filename*=UTF-8\'\'Facture%20n%C2%B0%20%221%22.pdf');

    assert.equal((await fetch(data.signedUrl.replace('F-1', 'F-2'))).status, 404);
    assert.equal((await fetch(data.signedUrl, { method: 'POST' })).status, 405);
    const absent = await factures.createSignedUrl('p1/absent.pdf', 60);
    assert.equal((await fetch(absent.data.signedUrl)).status, 404);
  } finally { serveur.close(); s3.close(); }
});
