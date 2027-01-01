// Relais vers PostgREST et lecture des factures pour le front praticien
// (2026-11-11, lots « routage /rest/v1 » et « stockage » de la migration HDS).
//
// `supabase-js` (front) appelle <url>/rest/v1/… et <url>/storage/v1/object/…
// Sur Clever Cloud, PostgREST répond à la racine de sa propre application et
// il n'y a pas d'API de stockage Supabase. Le serveur reprend donc ces deux
// chemins, pour que le front n'ait qu'une adresse à connaître et ne change pas :
//   /rest/v1/*                      → POSTGREST_URL/* (préfixe retiré)
//   /auth/v1/*                      → CONNEXION_URL/* (moteur de connexion interne, moteurs.mjs)
//   /storage/v1/object/factures/*   → lecture dans Cellar, après contrôle RLS
// Actif seulement si POSTGREST_URL est défini. S'y ajoute, avec Cellar :
//   /storage/v1/signe/*             → lien signé à durée limitée (bénéficiaire, payeur), déchiffré ici

import http from 'node:http';
import https from 'node:https';
import { verifierLien } from './chiffrementFichiers.mjs';

// En-têtes propres à une connexion : jamais recopiés d'un côté à l'autre.
const SAUT = new Set(['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'host']);

// Au-delà, PostgREST est considéré comme bloqué : sans délai, chaque requête en
// attente garderait une connexion ouverte et l'application finirait saturée.
// Large devant les requêtes du front (la plus longue relevée dure quelques secondes).
const DELAI_POSTGREST_MS = 30_000;

/**
 * Transmet la requête telle quelle à un service interne (PostgREST, connexion), en flux, sans la lire.
 * Service injoignable ou muet : 502, sans détail. Si le navigateur abandonne
 * (onglet fermé, navigation), la requête vers le service est coupée aussi.
 */
export function relayer(req, res, url, { prefixe, base, nom, delai = DELAI_POSTGREST_MS }) {
  // L'hôte vient TOUJOURS de `base`. `new URL(chemin, base)` prenait « /rest/v1//hote/… » pour une adresse complète :
  // un visiteur anonyme faisait appeler par le serveur l'hôte de son choix, réseau interne compris (audit du 2027-01-01).
  const cible = new URL(base);
  cible.pathname = cible.pathname.replace(/\/+$/, '') + (url.pathname.slice(prefixe.length) || '/');
  cible.search = url.search;
  const entetes = Object.fromEntries(Object.entries(req.headers).filter(([n]) => !SAUT.has(n)));
  return new Promise(resolve => {
    const amont = (cible.protocol === 'https:' ? https : http).request(cible, { method: req.method, headers: entetes }, rep => {
      res.statusCode = rep.statusCode ?? 502;
      for (const [n, v] of Object.entries(rep.headers)) if (!SAUT.has(n) && v !== undefined) res.setHeader(n, v);
      rep.pipe(res);
      // « close » suit toujours, réponse complète ou non. Service arrêté en pleine réponse : `pipe` ne ferme pas la
      // sortie, et le navigateur attendrait sans fin une suite qui ne viendra pas (2027-01-01).
      rep.on('error', () => {});
      rep.on('close', () => {
        if (!rep.complete && !res.destroyed) {
          console.error(`[relais] ${nom} : réponse interrompue`);
          res.destroy();
        }
        resolve();
      });
    });
    amont.setTimeout(delai, () => amont.destroy(new Error('délai dépassé')));
    amont.on('error', err => {
      // Jamais de détail vers le client ; le nom de l'erreur suffit au journal.
      if (!res.destroyed) console.error(`[relais] ${nom} : ${err?.code ?? err?.message ?? 'erreur'}`);
      if (!res.headersSent) {
        res.statusCode = 502;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ message: 'Service de données indisponible' }));
      } else {
        res.destroy(); // réponse déjà commencée : la couper plutôt que la laisser tronquée en silence
      }
      resolve();
    });
    res.on('close', () => { if (!res.writableEnded) amont.destroy(); });
    req.pipe(amont);
  });
}

/**
 * Téléchargement d'un PDF de facture par le praticien connecté. Le droit n'est
 * pas décidé ici : on demande à PostgREST, AVEC le jeton de l'appelant, si une
 * facture porte ce chemin. La RLS de `factures` répond ; sans ligne, 404 (même
 * réponse que le fichier existe ou non, pour ne rien révéler).
 *
 * `pdf_path` seul ne suffit pas à désigner le fichier : la facture visible
 * doit aussi appartenir au praticien dont le dossier est demandé (premier
 * segment, `${praticien_id}/${numero}.pdf` écrit par facturation-pdf), comme
 * la politique de stockage de Supabase (premier segment = auth.uid(), ou
 * admin). Le trigger factures_pdf_path_serveur (migration 20261220100000,
 * livrée à part) réserve l'écriture de pdf_path au serveur ; ce second
 * contrôle tient même sans lui (audit du 2026-12-09).
 */
export async function servirFacture(req, res, url, { base, stockage, requeter = fetch }) {
  const refus = (statut, message) => {
    res.statusCode = statut;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ statusCode: String(statut), error: message, message }));
  };
  if (req.method !== 'GET') return refus(405, 'Méthode non autorisée');
  const autorisation = req.headers.authorization;
  if (!autorisation) return refus(401, 'Authentification requise');
  let chemin;
  try {
    chemin = decodeURIComponent(url.pathname.slice('/storage/v1/object/factures/'.length));
  } catch {
    return refus(400, 'Chemin invalide');
  }
  if (!chemin || chemin.includes('..')) return refus(400, 'Chemin invalide');

  const controle = new URL('/factures', base);
  controle.searchParams.set('select', 'id');
  controle.searchParams.set('pdf_path', `eq.${chemin}`);
  controle.searchParams.set('praticien_id', `eq.${chemin.split('/')[0]}`);
  controle.searchParams.set('limit', '1');
  const rep = await requeter(controle, { headers: { authorization: autorisation, ...(req.headers.apikey ? { apikey: req.headers.apikey } : {}) } });
  if (rep.status === 401) return refus(401, 'Session invalide ou expirée');
  const lignes = rep.ok ? await rep.json() : [];
  if (!Array.isArray(lignes) || lignes.length === 0) return refus(404, 'Object not found');

  const { data, error } = await stockage.from('factures').download(chemin);
  if (error || !data) return refus(404, 'Object not found');
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Cache-Control', 'no-store');
  res.end(Buffer.from(await data.arrayBuffer()));
}

/**
 * Fichier désigné par un lien signé (createSignedUrl). Le droit a été vérifié par la route qui a créé le lien ; ici on
 * ne contrôle que la signature et la date. Lien faux, expiré ou fichier absent : même réponse.
 */
export async function servirLienSigne(req, res, url, { stockage, cles }) {
  res.setHeader('Cache-Control', 'no-store');
  // L'adresse vaut un droit d'accès : elle ne part pas vers un autre site.
  res.setHeader('Referrer-Policy', 'no-referrer');
  const lecture = req.method === 'GET' || req.method === 'HEAD';
  const lien = lecture ? verifierLien(url, cles) : null;
  const [bucket, ...reste] = lien?.fichier.split('/') ?? [];
  const { data } = lien ? await stockage.from(bucket).download(reste.join('/')) : { data: null };
  if (!data) {
    res.statusCode = lecture ? 404 : 405;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.end(lecture ? 'Lien expiré ou fichier introuvable. Rouvrez le document depuis Horizon.' : undefined);
  }
  const octets = Buffer.from(await data.arrayBuffer());
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Length', octets.length);
  // Nom hors ASCII ou avec guillemets : la forme étendue (RFC 5987) seule le porte fidèlement.
  res.setHeader('Content-Disposition', `attachment; filename="${lien.nom.replace(/[^\w.-]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(lien.nom).replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`);
  res.end(req.method === 'HEAD' ? undefined : octets);
}
