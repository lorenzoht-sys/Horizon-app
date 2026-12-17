// Adresses d'abonnement push acceptées (audit de sécurité du 2026-12-09, point F105, vérifié dans le
// code le 2026-12-17).
//
// Pourquoi : l'adresse (endpoint) d'un abonnement est fournie par le navigateur, donc par le client.
// Le serveur lui envoie ensuite une requête HTTPS signée (web-push, api/_lib/notifications.ts). Sans
// contrôle, un jeton patient, ou une session praticien (praticien_push_subscriptions est écrite
// depuis le navigateur, src/lib/praticienPush.ts), pouvait faire appeler par le serveur n'importe
// quelle adresse : réseau interne de l'hébergeur, service de métadonnées, port quelconque. C'est
// plus sensible sur la cible HDS (Clever Cloud), où le serveur partage un réseau privé avec la base.
//
// Règle : https, port par défaut, sans identifiants, et un hôte d'un service push de navigateur.
// web-push relit l'adresse avec l'ancien analyseur `url.parse` (web-push-lib.js), qui ne coupe pas
// l'hôte aux mêmes caractères que `new URL()` : `https://10.0.0.5;.notify.windows.com/` passait la
// liste blanche avec `new URL()` et visait 10.0.0.5 avec `url.parse` (revue du 2026-12-17). D'où un
// hôte limité à lettres, chiffres, tirets et points, et l'exigence que les DEUX analyseurs lisent le
// même hôte, sans port ni identifiants.
// Contrôlée à l'abonnement (le patient reçoit un 400) ET avant chaque envoi : c'est l'envoi qui fait
// la requête, et il couvre aussi les abonnements déjà en base et ceux du praticien.

import { parse } from 'node:url';

/** Services push des navigateurs : nom exact, ou suffixe (sous-domaines) précédé d'un point. */
const HOTES_EXACTS = new Set([
  'fcm.googleapis.com', // Chrome, Edge Chromium, Opera, Samsung Internet
  'android.googleapis.com', // ancien GCM, abonnements Chrome anciens
  'updates.push.services.mozilla.com', // Firefox
  'web.push.apple.com', // Safari (macOS 13+, iOS 16.4+)
]);
const SUFFIXES = ['.notify.windows.com']; // Edge (WNS : wns2-xxx.notify.windows.com…)
const HOTE_SIMPLE = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;

export function endpointPushAutorise(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== 'string' || endpoint.length > 2048) return false;
  if (!endpoint.startsWith('https://') || /[\s\\]/.test(endpoint)) return false;
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.port !== '' || url.username !== '' || url.password !== '') return false;
  const hote = url.hostname;
  if (!HOTE_SIMPLE.test(hote)) return false;
  // Lecture de web-push : même hôte, ni port ni identifiants. url.parse est déprécié, mais c'est
  // précisément l'analyseur qui décide de l'hôte appelé.
  const ancien = parse(endpoint);
  if (ancien.hostname !== hote || ancien.port !== null || ancien.auth !== null) return false;
  return HOTES_EXACTS.has(hote) || SUFFIXES.some(s => hote.endsWith(s) && hote.length > s.length);
}
