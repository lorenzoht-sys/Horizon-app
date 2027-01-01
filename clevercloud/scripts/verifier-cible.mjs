#!/usr/bin/env node
// Contrôle d'une adresse Horizon sur Clever Cloud (2027-01-01) : ce qu'un inconnu peut voir ou tenter depuis internet.
// Aucun compte, aucune écriture, aucune donnée : se lance autant de fois que voulu, recette ou production.
//
// Usage :  node clevercloud/scripts/verifier-cible.mjs https://recette.exemple.fr
// Sortie en erreur si un seul contrôle échoue.

import net from 'node:net';
import tls from 'node:tls';

const adresse = (process.argv[2] ?? '').replace(/\/+$/, '');
if (!/^https?:\/\/[^/]+$/.test(adresse)) {
  console.error('Usage : verifier-cible.mjs https://adresse');
  process.exit(2);
}
const local = adresse.startsWith('http://');
const lire = (chemin, options = {}) => fetch(adresse + chemin, { redirect: 'manual', ...options });
const poster = (chemin, corps) => lire(chemin, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corps) });

/** Requête écrite telle quelle : fetch corrigerait ces adresses avant de les envoyer. */
function brute(cible) {
  const u = new URL(adresse);
  return new Promise((resolve, reject) => {
    const options = { host: u.hostname, port: Number(u.port) || (local ? 80 : 443), servername: u.hostname };
    const s = (local ? net : tls).connect(options);
    let recu = '';
    s.setTimeout(15_000, () => s.destroy(new Error('sans réponse')));
    s.on(local ? 'connect' : 'secureConnect', () => s.write(`GET ${cible} HTTP/1.1\r\nHost: ${u.host}\r\nConnection: close\r\n\r\n`));
    s.on('data', d => { recu += d; }).on('end', () => resolve(Number(/^HTTP\/1\.1 (\d+)/.exec(recu)?.[1]))).on('error', reject);
  });
}

const controles = {
  'Application et moteurs en marche': async () => (await lire('/__sante')).status === 200,
  "Page d'accueil et en-têtes de sécurité": async () => {
    const r = await lire('/');
    return r.status === 200 && (await r.text()).includes('id="root"')
      && ['content-security-policy', 'strict-transport-security', 'x-content-type-options'].every(h => r.headers.get(h));
  },
  'http renvoie vers https': async () => local || [301, 302, 307, 308].includes((await fetch(adresse.replace('https:', 'http:'), { redirect: 'manual' })).status),
  'Aucune table lisible sans connexion': async () => {
    for (const t of ['participants', 'bilans', 'factures', 'seances', 'praticiens', 'audit_logs', 'limites_debit']) {
      const r = await lire(`/rest/v1/${t}?select=*&limit=1`);
      if (r.status < 400) return `${t} répond ${r.status}`;
    }
    return true;
  },
  'Aucune description publique de la base': async () => (await lire('/rest/v1/')).status >= 400,
  'Inscription libre fermée': async () => (await poster('/auth/v1/signup', { email: 'controle@example.com', password: 'Un-mot-de-passe-1' })).status >= 400,
  'Administration des comptes fermée': async () => (await lire('/auth/v1/admin/users')).status === 401 && (await poster('/api/admin', { action: 'admin.comptes' })).status === 401,
  'Espace bénéficiaire et portail fermés sans code': async () => (await lire('/api/patient/me')).status === 401 && (await lire('/api/structure/data')).status === 401,
  'Tâches planifiées et factures fermées': async () => (await poster('/api/cron/rappels', {})).status === 401 && (await poster('/functions/v1/facturation-pdf', {})).status === 401,
  'Le relais ne quitte pas la base': async () => (await brute('/rest/v1//example.com/')) >= 400,
  'Une adresse illisible n\'arrête rien': async () => Number.isInteger(await brute('//[')) && (await lire('/__sante')).status === 200,
};

let echecs = 0;
for (const [nom, controle] of Object.entries(controles)) {
  let resultat;
  try { resultat = await controle(); } catch (e) { resultat = e instanceof Error ? e.message : 'erreur'; }
  if (resultat !== true) echecs++;
  console.log(`${resultat === true ? 'OK    ' : 'ÉCHEC '} ${nom}${typeof resultat === 'string' ? ` (${resultat})` : ''}`);
}
console.log(echecs === 0 ? 'Tout est conforme.' : `${echecs} contrôle(s) en échec.`);
process.exit(echecs === 0 ? 0 : 1);
