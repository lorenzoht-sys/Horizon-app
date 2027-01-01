#!/usr/bin/env node
// Prépare les variables de l'application pour la console Clever Cloud (2027-01-01) : tire les secrets au hasard, calcule
// la clé publique du front, et laisse « A_REMPLIR » là où une valeur existe déjà ailleurs.
//
// Usage (sur le poste de Lorenzo) :
//   node clevercloud/scripts/variables-application.mjs staging https://recette.exemple.fr fichier-hors-du-depot.env
// Le fichier contient des secrets : il est refusé dans le dépôt, qui est public, et ne s'envoie dans aucune conversation.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { creerJeton } from '../serveur/moteurs.mjs';

const DIX_ANS_S = 10 * 365 * 86_400;

export function variables(environnement, adresse, hasard = n => crypto.randomBytes(n)) {
  if (environnement !== 'staging' && environnement !== 'production') throw new Error('Environnement attendu : staging ou production.');
  if (!/^https:\/\/[^/\s]+$/.test(adresse ?? '')) throw new Error("Adresse attendue : https://… sans barre finale.");
  const secret = () => hasard(32).toString('hex');
  const jetons = secret();
  const prod = environnement === 'production';
  return [
    ["L'application"],
    ['APP_ENV', environnement],
    ['APP_URL', adresse],
    ['CC_DOCKERFILE', 'clevercloud/Dockerfile.app'],
    ['CC_DOCKER_EXPOSED_HTTP_PORT', '8080'],
    ['ORIGINES_AUTORISEES', adresse],
    ['Connexion et données, lancées dans l\'application. POSTGRESQL_ADDON_URI arrive toute seule en liant la base.'],
    ['MOTEURS_INTERNES', '1'],
    ['SECRET_JETONS', jetons],
    ['Lues à la construction de la page (publiques)'],
    ['VITE_APP_URL', adresse],
    ['VITE_SUPABASE_URL', adresse],
    ['VITE_SUPABASE_ANON_KEY', creerJeton('anon', jetons, DIX_ANS_S)],
    ['VITE_VERCEL_ENV', prod ? 'production' : 'preview'],
    ['VITE_VAPID_PUBLIC_KEY', 'A_REMPLIR'],
    ['Notifications, rappels et factures. VAPID et PATIENT_SESSION_SECRET : en production, recopier celles de Vercel, sinon les bénéficiaires devront se reconnecter et se réabonner.'],
    ['VAPID_PRIVATE_KEY', 'A_REMPLIR'],
    ['PATIENT_SESSION_SECRET', prod ? 'A_REMPLIR' : secret()],
    ['CRON_SECRET', secret()],
    ['CRON_INTERNE', '0'],
    ['FACTURATION_WEBHOOK_SECRET', secret()],
    ['REPRISE_FACTURES_PDF', '1'],
    ['Chiffrement des factures déposées sur Cellar. En garder une copie HORS de Clever Cloud : perdue, les factures sont illisibles.'],
    ['STOCKAGE_CLES', hasard(32).toString('base64')],
    ['E-mails (Resend)'],
    ['RESEND_API_KEY', 'A_REMPLIR'],
  ];
}

export const enTexte = lignes => `${lignes.map(l => (l.length === 1 ? `\n# ${l[0]}` : `${l[0]}=${l[1]}`)).join('\n').trim()}\n`;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [environnement, adresse, sortie] = process.argv.slice(2);
  try {
    if (!sortie) throw new Error('Usage : variables-application.mjs <staging|production> <https://adresse> <fichier hors du dépôt>');
    const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..') + path.sep;
    const cible = path.resolve(sortie);
    if (fs.realpathSync(path.dirname(cible)).concat(path.sep).startsWith(racine)) throw new Error('Refus : le dépôt est public, choisir un autre dossier.');
    // « wx » : jamais d'écrasement, des secrets déjà en service seraient perdus.
    fs.writeFileSync(cible, enTexte(variables(environnement, adresse)), { flag: 'wx', mode: 0o600 });
    console.log(`Écrit : ${cible}\nCompléter les lignes A_REMPLIR, puis coller le tout dans « Variables d'environnement », mode expert.`);
  } catch (e) {
    console.error(e.code === 'EEXIST' ? 'Ce fichier existe déjà : rien n\'a été changé.' : e.message);
    process.exit(1);
  }
}
