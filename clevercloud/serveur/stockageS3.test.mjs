// `node --test clevercloud/` : signature V4 contrôlée par l'exemple publié
// dans la documentation AWS (« Signature Calculations for the Authorization
// Header »), puis les trois opérations contre un faux S3 en mémoire.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { signerRequete, creerStockageS3, configurationS3 } from './stockageS3.mjs';

const CLE = Buffer.alloc(32, 7);

const AWS = {
  hote: 'examplebucket.s3.amazonaws.com', region: 'us-east-1',
  cleId: 'AKIAIOSFODNN7EXAMPLE', secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
  date: new Date('2013-05-24T00:00:00Z'),
};

test('signature V4 : exemple AWS « GET Object » (en-tête Authorization)', () => {
  const e = signerRequete({ ...AWS, methode: 'GET', chemin: '/test.txt', entetes: { range: 'bytes=0-9' } });
  assert.match(e.authorization, /Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41$/);
  assert.match(e.authorization, /SignedHeaders=host;range;x-amz-content-sha256;x-amz-date,/);
});

test('configuration : absente sans CELLAR_ADDON_HOST, stricte sinon', () => {
  assert.equal(configurationS3({}), null);
  assert.throws(() => configurationS3({ CELLAR_ADDON_HOST: 'h' }));
  const complet = { CELLAR_ADDON_HOST: 'h', CELLAR_ADDON_KEY_ID: 'a', CELLAR_ADDON_KEY_SECRET: 'b' };
  assert.throws(() => configurationS3(complet), /STOCKAGE_CLES est obligatoire/);
  const conf = configurationS3({ ...complet, STOCKAGE_CLES: CLE.toString('base64'), SUPABASE_URL: 'https://app.exemple.fr/' });
  assert.equal(conf.region, 'us-east-1');
  assert.deepEqual(conf.cles, [CLE]);
  assert.equal(conf.adressePublique, 'https://app.exemple.fr');
});

test('upload, download et URL signée contre un faux S3', async () => {
  const objets = new Map();
  const vus = [];
  const faux = http.createServer(async (req, res) => {
    vus.push({ methode: req.method, url: req.url, auth: req.headers.authorization });
    const morceaux = [];
    for await (const m of req) morceaux.push(m);
    if (req.method === 'PUT') { objets.set(req.url, { octets: Buffer.concat(morceaux), type: req.headers['content-type'] }); return res.end(); }
    const o = objets.get(req.url.split('?')[0]);
    if (!o) { res.statusCode = 404; return res.end(); }
    res.setHeader('content-type', o.type);
    res.end(req.method === 'HEAD' ? undefined : o.octets);
  });
  await new Promise(r => faux.listen(0, '127.0.0.1', r));
  try {
    const hote = `127.0.0.1:${faux.address().port}`;
    const stockage = creerStockageS3({ hote, region: 'us-east-1', cleId: 'cle', secret: 'secret', schema: 'http', cles: [CLE], adressePublique: 'https://app.exemple.fr' });
    const factures = stockage.from('factures');
    const octets = new Uint8Array([37, 80, 68, 70]);

    const ecrit = await factures.upload('p1/F-2026-0001.pdf', octets, { contentType: 'application/pdf', upsert: false });
    assert.deepEqual(ecrit, { data: { path: 'p1/F-2026-0001.pdf' }, error: null });
    // L'hébergeur ne reçoit jamais le PDF lisible, ni son type.
    const depose = objets.get('/factures/p1/F-2026-0001.pdf');
    assert.equal(depose.type, 'application/octet-stream');
    assert.equal(depose.octets.includes(Buffer.from(octets)), false);
    assert.ok(vus.every(v => /^AWS4-HMAC-SHA256 Credential=cle\//.test(v.auth)));

    // upsert: false n'écrase jamais un fichier existant.
    const double = await factures.upload('p1/F-2026-0001.pdf', new Uint8Array([0]), { upsert: false });
    assert.equal(double.error.statusCode, '409');
    assert.equal(objets.get('/factures/p1/F-2026-0001.pdf').octets, depose.octets);

    const lu = await factures.download('p1/F-2026-0001.pdf');
    assert.deepEqual(new Uint8Array(await lu.data.arrayBuffer()), octets);
    assert.equal((await factures.download('absent.pdf')).error.message, 'Object not found');

    const { data } = await factures.createSignedUrl('p1/F-2026-0001.pdf', 300, { download: 'Facture-F-2026-0001.pdf' });
    assert.match(data.signedUrl, /^https:\/\/app\.exemple\.fr\/storage\/v1\/signe\/factures\/p1\/F-2026-0001\.pdf\?fin=\d+&nom=Facture-F-2026-0001\.pdf&s=/);

    // Fichier déplacé d'un praticien à un autre dans le stockage, ou déposé en clair : refusé.
    objets.set('/factures/p2/F-2026-0001.pdf', depose);
    assert.match((await factures.download('p2/F-2026-0001.pdf')).error.message, /altéré/);
    objets.set('/factures/p1/clair.pdf', { octets: Buffer.from('%PDF-1.7 en clair, déposé hors de l\'application'), type: 'application/pdf' });
    assert.match((await factures.download('p1/clair.pdf')).error.message, /non chiffré/);
  } finally {
    faux.close();
  }
});
