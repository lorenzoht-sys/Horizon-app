import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decouper, FREQUENCE } from './decoupage.mjs';
import { sansRecitation, silencieux, SonIllisible } from './moteur.mjs';
import { creerServeurDictee } from './serveur.mjs';

const SECRET = 's'.repeat(40);

test('découpage : rien n\'est perdu, 28 s au plus, coupure dans le silence', () => {
  const son = new Float32Array(70 * FREQUENCE).fill(0.5);
  son.fill(0, 20 * FREQUENCE, 21 * FREQUENCE);
  const morceaux = decouper(son);
  assert.equal(morceaux.reduce((n, m) => n + m.length, 0), son.length);
  assert.ok(morceaux.every(m => m.length <= 28 * FREQUENCE));
  assert.ok(morceaux[0].length > 20 * FREQUENCE && morceaux[0].length < 21 * FREQUENCE);
  assert.equal(decouper(new Float32Array(0)).length, 0);
});

test('silence écarté, phrases récitées retirées, le reste intact', () => {
  assert.equal(silencieux(new Float32Array(FREQUENCE)), true);
  assert.equal(silencieux(new Float32Array(FREQUENCE).fill(0.05)), false);
  assert.equal(sansRecitation('Douleur au genou. Sous-titres réalisés par la communauté.'), 'Douleur au genou.');
  assert.equal(sansRecitation('Merci de prévoir les élastiques.'), 'Merci de prévoir les élastiques.');
});

test('serveur : secret exigé, corps vérifié, erreurs sans détail', async () => {
  assert.throws(() => creerServeurDictee({ transcrire: async () => ({}), secret: 'court' }));
  let recu;
  const serveur = creerServeurDictee({
    secret: SECRET,
    transcrire: async son => {
      recu = son;
      if (son.toString() === 'illisible') throw new SonIllisible();
      if (son.toString() === 'panne') throw new Error('détail interne');
      return { texte: 'Séance fictive.', secondes: 2 };
    },
  });
  await new Promise(r => serveur.listen(0, '127.0.0.1', r));
  const envoyer = (corps, secret = SECRET, chemin = '/transcrire') => fetch(`http://127.0.0.1:${serveur.address().port}${chemin}`, {
    method: 'POST', headers: { authorization: `Bearer ${secret}` }, body: typeof corps === 'string' ? corps : JSON.stringify(corps),
  });
  const b64 = t => Buffer.from(t).toString('base64');
  try {
    assert.equal((await envoyer({ audio: b64('x') }, 'mauvais')).status, 401);
    assert.equal(recu, undefined);
    assert.equal((await envoyer({ audio: b64('x') }, SECRET, '/autre')).status, 404);
    assert.equal((await envoyer('pas du json')).status, 400);
    assert.equal((await envoyer({ audio: 'A'.repeat(5_100_000) })).status, 413);
    assert.equal((await envoyer({ audio: b64('illisible') })).status, 422);
    const panne = await envoyer({ audio: b64('panne') });
    assert.equal(panne.status, 500);
    assert.doesNotMatch(await panne.text(), /détail/);
    const ok = await envoyer({ audio: b64('son') });
    assert.deepEqual(await ok.json(), { texte: 'Séance fictive.' });
    assert.equal(recu.toString(), 'son');
  } finally { serveur.close(); }
});
