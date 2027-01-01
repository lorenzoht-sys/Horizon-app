// `node --test clevercloud/` : relais /rest/v1 et lecture des factures, contre
// un faux PostgREST qui applique une « RLS » élémentaire sur le jeton.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { creerServeur } from './serveur.mjs';

let base, serveur, fauxPostgrest;
const vus = [];

before(async () => {
  fauxPostgrest = http.createServer(async (req, res) => {
    const morceaux = [];
    for await (const m of req) morceaux.push(m);
    vus.push({ methode: req.method, url: req.url, auth: req.headers.authorization, prefer: req.headers.prefer, corps: Buffer.concat(morceaux).toString() });
    res.setHeader('content-type', 'application/json');
    if (req.headers.authorization === 'Bearer expire') { res.statusCode = 401; return res.end('{}'); }
    if (req.url.startsWith('/factures?')) {
      // « RLS » élémentaire : chaque jeton ne voit que ses propres factures. Le
      // praticien A voit sa facture p1/F-1.pdf ; le praticien C a réécrit le
      // pdf_path de SA facture pour viser ce même fichier (colonne modifiable).
      const lignes = [
        { id: 'f1', praticien_id: 'p1', pdf_path: 'p1/F-1.pdf', jeton: 'praticien-a' },
        { id: 'f9', praticien_id: 'p3', pdf_path: 'p1/F-1.pdf', jeton: 'praticien-c' },
      ];
      const q = new URL(req.url, 'http://local').searchParams;
      const visibles = lignes.filter(l => req.headers.authorization === `Bearer ${l.jeton}`
        && q.get('pdf_path') === `eq.${l.pdf_path}`
        && (!q.has('praticien_id') || q.get('praticien_id') === `eq.${l.praticien_id}`));
      return res.end(JSON.stringify(visibles.map(l => ({ id: l.id }))));
    }
    res.statusCode = 201;
    res.setHeader('content-range', '0-0/*');
    res.end(JSON.stringify({ recu: req.url }));
  });
  await new Promise(r => fauxPostgrest.listen(0, '127.0.0.1', r));
  const fichiers = new Map([['p1/F-1.pdf', '%PDF fictif'], ['p2/F-2.pdf', '%PDF autre']]);
  const stockage = { from: () => ({ download: async c => (fichiers.has(c) ? { data: new Blob([fichiers.get(c)]), error: null } : { data: null, error: { message: 'Object not found' } }) }) };
  serveur = creerServeur({
    dossierApi: '/inexistant', dossierStatique: '/inexistant', dossierFonctions: '/inexistant', servirFront: false, regles: [],
    postgrest: `http://127.0.0.1:${fauxPostgrest.address().port}`, stockage,
  });
  await new Promise(r => serveur.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${serveur.address().port}`;
});

after(() => { serveur?.close(); fauxPostgrest?.close(); });

test('/rest/v1 : préfixe retiré, méthode, requête, corps et en-têtes transmis', async () => {
  const rep = await fetch(`${base}/rest/v1/participants?select=id&nom=eq.Test`, {
    method: 'POST', headers: { authorization: 'Bearer praticien-a', prefer: 'return=representation', 'content-type': 'application/json' }, body: '{"nom":"Test"}',
  });
  assert.equal(rep.status, 201);
  assert.equal(rep.headers.get('content-range'), '0-0/*');
  assert.deepEqual(await rep.json(), { recu: '/participants?select=id&nom=eq.Test' });
  const v = vus.at(-1);
  assert.deepEqual([v.methode, v.auth, v.prefer, v.corps], ['POST', 'Bearer praticien-a', 'return=representation', '{"nom":"Test"}']);
});

test('/rest/v1 : jamais de cache navigateur pour les données relayées', async () => {
  const rep = await fetch(`${base}/rest/v1/participants?select=id`, { headers: { authorization: 'Bearer praticien-a' } });
  assert.equal(rep.headers.get('cache-control'), 'no-store');
});

test('/rest/v1 : PostgREST injoignable ou muet donne un 502 sans détail', async () => {
  const demarrer = async options => {
    const s = creerServeur({ dossierApi: '/inexistant', dossierStatique: '/inexistant', dossierFonctions: '/inexistant', servirFront: false, regles: [], stockage: null, ...options });
    await new Promise(r => s.listen(0, '127.0.0.1', r));
    return s;
  };
  // Injoignable : un port où rien n'écoute.
  const ferme = http.createServer();
  await new Promise(r => ferme.listen(0, '127.0.0.1', r));
  const portLibre = ferme.address().port;
  await new Promise(r => ferme.close(r));
  const s1 = await demarrer({ postgrest: `http://127.0.0.1:${portLibre}` });
  const r1 = await fetch(`http://127.0.0.1:${s1.address().port}/rest/v1/participants`);
  assert.equal(r1.status, 502);
  assert.deepEqual(await r1.json(), { message: 'Service de données indisponible' });
  s1.close();

  // Muet : accepte la connexion et ne répond jamais.
  const muet = http.createServer(() => {});
  await new Promise(r => muet.listen(0, '127.0.0.1', r));
  const s2 = await demarrer({ postgrest: `http://127.0.0.1:${muet.address().port}`, delaiPostgrest: 100 });
  const r2 = await fetch(`http://127.0.0.1:${s2.address().port}/rest/v1/participants`);
  assert.equal(r2.status, 502);
  s2.close();
  muet.closeAllConnections();
  muet.close();
});

test('/rest/v1 : réponse coupée en route, le navigateur est prévenu au lieu d\'attendre', async t => {
  const amont = http.createServer((req, res) => { res.write('[{"id":1},'); setTimeout(() => req.socket.destroy(), 20); });
  await new Promise(r => amont.listen(0, '127.0.0.1', r));
  const s2 = creerServeur({ dossierApi: '/inexistant', dossierStatique: '/inexistant', dossierFonctions: '/inexistant', servirFront: false, regles: [], postgrest: `http://127.0.0.1:${amont.address().port}` });
  await new Promise(r => s2.listen(0, '127.0.0.1', r));
  t.after(() => { s2.closeAllConnections(); s2.close(); amont.close(); });
  const lecture = fetch(`http://127.0.0.1:${s2.address().port}/rest/v1/participants`).then(r => r.text()).then(() => 'complète', () => 'coupée');
  assert.equal(await Promise.race([lecture, new Promise(r => { setTimeout(r, 3000, 'en attente'); })]), 'coupée');
});

test('/rest/v1/rpc : les appels de fonctions SQL passent aussi', async () => {
  await fetch(`${base}/rest/v1/rpc/valider_facture`, { method: 'POST', body: '{}' });
  assert.equal(vus.at(-1).url, '/rpc/valider_facture');
});

test('facture : servie au praticien qui la voit par la RLS', async () => {
  const rep = await fetch(`${base}/storage/v1/object/factures/p1/F-1.pdf`, { headers: { authorization: 'Bearer praticien-a' } });
  assert.equal(rep.status, 200);
  assert.equal(rep.headers.get('content-type'), 'application/pdf');
  assert.equal(rep.headers.get('cache-control'), 'no-store');
  assert.equal(await rep.text(), '%PDF fictif');
});

test('facture : 404 identique pour un autre praticien, un fichier absent ou hors bucket', async () => {
  const lire = (chemin, jeton) => fetch(`${base}/storage/v1/object/factures/${chemin}`, { headers: jeton ? { authorization: `Bearer ${jeton}` } : {} });
  assert.equal((await lire('p1/F-1.pdf', 'praticien-b')).status, 404);
  assert.equal((await lire('p2/F-2.pdf', 'praticien-a')).status, 404); // existe, mais aucune facture visible ne le référence
  assert.equal((await lire('absent.pdf', 'praticien-a')).status, 404);
  assert.equal((await lire('p1/F-1.pdf')).status, 401);
  assert.equal((await lire('p1/F-1.pdf', 'expire')).status, 401);
  assert.equal((await lire('p1/..%2F..%2Fsecret', 'praticien-a')).status, 400);
  assert.equal((await fetch(`${base}/storage/v1/object/factures/p1/F-1.pdf`, { method: 'DELETE', headers: { authorization: 'Bearer praticien-a' } })).status, 405);
});

test("facture : un pdf_path réécrit sur sa propre facture n'ouvre pas le dossier d'un autre praticien", async () => {
  const rep = await fetch(`${base}/storage/v1/object/factures/p1/F-1.pdf`, { headers: { authorization: 'Bearer praticien-c' } });
  assert.equal(rep.status, 404);
});

/** Requête écrite octet par octet : fetch corrigerait ces adresses avant de les envoyer. */
function requeteBrute(cible) {
  return new Promise((resolve, reject) => {
    const s = net.connect(serveur.address().port, '127.0.0.1', () => s.write(`GET ${cible} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`));
    let recu = '';
    s.on('data', d => { recu += d; }).on('end', () => resolve(recu)).on('error', reject);
  });
}

test("/rest/v1 : le visiteur ne choisit jamais l'hôte appelé par le serveur", async () => {
  let atteint = 0;
  const interne = http.createServer((_req, res) => { atteint++; res.end('interne'); });
  await new Promise(r => interne.listen(0, '127.0.0.1', r));
  const hote = `127.0.0.1:${interne.address().port}`;
  for (const cible of [`/rest/v1//${hote}/meta`, `/rest/v1/\\${hote}/meta`, `/rest/v1/\\\\${hote}/meta`, `/rest/v1//x@${hote}/`, `//${hote}/rest/v1/x`, `http://${hote}/rest/v1/x`]) {
    assert.doesNotMatch(await requeteBrute(cible), /interne/, cible);
  }
  interne.close();
  assert.equal(atteint, 0);
});

test("une adresse illisible reçoit 400 et n'arrête pas le serveur", async () => {
  for (const cible of ['//[', '//', '*', '//a:b:c']) assert.match(await requeteBrute(cible), /^HTTP\/1\.1 [45]/, cible);
  assert.equal((await fetch(`${base}/__sante`)).status, 200);
});

test("/auth/v1 : relayé au moteur de connexion, avec la seule adresse IP de l'infrastructure", async () => {
  let recu;
  const moteur = http.createServer((req, res) => { recu = { url: req.url, ip: req.headers['x-forwarded-for'] }; res.writeHead(303, { location: 'https://app.exemple.test/reset-password#x' }); res.end(); });
  await new Promise(r => moteur.listen(0, '127.0.0.1', r));
  const s = creerServeur({ dossierApi: '/inexistant', dossierStatique: '/inexistant', dossierFonctions: '/inexistant', servirFront: false, regles: [], connexion: `http://127.0.0.1:${moteur.address().port}` });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  const rep = await fetch(`http://127.0.0.1:${s.address().port}/auth/v1/verify?type=invite`, { redirect: 'manual', headers: { 'x-forwarded-for': '6.6.6.6, 203.0.113.9' } });
  assert.deepEqual(recu, { url: '/verify?type=invite', ip: '203.0.113.9' });
  assert.equal(rep.status, 303);
  assert.equal(rep.headers.get('location'), 'https://app.exemple.test/reset-password#x');
  assert.equal(rep.headers.get('cache-control'), 'no-store');
  const modele = await fetch(`http://127.0.0.1:${s.address().port}/__courriels/invitation.html`);
  assert.match(await modele.text(), /\{\{ \.ConfirmationURL \}\}/);
  s.close(); moteur.close();
});
