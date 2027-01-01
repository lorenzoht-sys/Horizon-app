import { test } from 'node:test';
import assert from 'node:assert/strict';
import { enTexte, variables } from './variables-application.mjs';
import { lireCles } from '../serveur/chiffrementFichiers.mjs';
import { lireReglages } from '../serveur/moteurs.mjs';

const lire = texte => Object.fromEntries(texte.split('\n').filter(l => l && !l.startsWith('#')).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));

test('le fichier produit démarre le serveur tel quel, une fois la base et Resend renseignés', () => {
  const v = lire(enTexte(variables('production', 'https://app.exemple.test')));
  assert.equal(lireReglages({ ...v, POSTGRESQL_ADDON_URI: 'postgresql://u:p@h/b' }).secret, v.SECRET_JETONS);
  assert.equal(lireCles(v).length, 1);
  assert.equal(JSON.parse(Buffer.from(v.VITE_SUPABASE_ANON_KEY.split('.')[1], 'base64url')).role, 'anon');
  assert.equal(v.CRON_INTERNE, '0'); // jamais en même temps que le cron de Supabase
  assert.equal(v.PATIENT_SESSION_SECRET, 'A_REMPLIR');
});

test('deux fichiers n\'ont aucun secret en commun ; adresse et environnement contrôlés', () => {
  const [a, b] = [1, 2].map(() => lire(enTexte(variables('staging', 'https://r.exemple.test'))));
  for (const nom of ['SECRET_JETONS', 'CRON_SECRET', 'STOCKAGE_CLES', 'PATIENT_SESSION_SECRET']) assert.notEqual(a[nom], b[nom]);
  assert.throws(() => variables('staging', 'http://r.exemple.test'));
  assert.throws(() => variables('prod', 'https://r.exemple.test'));
});
