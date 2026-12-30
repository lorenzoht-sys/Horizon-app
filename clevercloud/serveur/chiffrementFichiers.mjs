// Chiffrement des fichiers AVANT leur dépôt dans Cellar, et liens de téléchargement qui en découlent (2026-12-30).
//
// Pourquoi : le contrat HDS de l'hébergeur (matrice des responsabilités) confie au client le chiffrement des données
// déposées sur le stockage objet et la gestion des clés. L'hébergeur ne détient donc jamais un PDF lisible.
//
// AES-256-GCM : un fichier modifié, tronqué ou copié sous un autre nom est refusé à la lecture (le bucket et le chemin
// sont authentifiés avec le contenu). Format : « HZN1 » + empreinte de clé (8) + vecteur (12) + contenu + sceau (16).
//
// Clés : STOCKAGE_CLES, une ou plusieurs clés de 32 octets en base64, séparées par des virgules. La première chiffre,
// toutes déchiffrent : pour en changer, mettre la nouvelle devant et GARDER l'ancienne. Une clé perdue rend ses
// fichiers illisibles, sauvegardes comprises : en conserver une copie hors de l'hébergeur.
// Fabriquer une clé : openssl rand -base64 32

import crypto from 'node:crypto';

const MARQUE = Buffer.from('HZN1');
const EN_TETE = MARQUE.length + 8 + 12;
const SCEAU = 16;

const empreinteCle = cle => crypto.createHash('sha256').update('horizon:cle-stockage:').update(cle).digest().subarray(0, 8);

/** Clés de l'environnement. Sans elles, le serveur refuse de démarrer dès qu'un stockage Cellar est configuré. */
export function lireCles(env = process.env) {
  const textes = (env.STOCKAGE_CLES ?? '').split(',').map(t => t.trim()).filter(Boolean);
  if (textes.length === 0) throw new Error('STOCKAGE_CLES est obligatoire avec Cellar : les factures y sont déposées chiffrées.');
  return textes.map((t, i) => {
    const cle = Buffer.from(t, 'base64');
    // Buffer.from ignore les caractères invalides : on vérifie aussi que le texte se relit à l'identique.
    if (cle.length !== 32 || cle.toString('base64') !== t) throw new Error(`STOCKAGE_CLES : la clé n° ${i + 1} n'est pas une clé de 32 octets en base64.`);
    return cle;
  });
}

export function chiffrer(octets, contexte, cles) {
  const vecteur = crypto.randomBytes(12);
  const enTete = Buffer.concat([MARQUE, empreinteCle(cles[0]), vecteur]);
  const c = crypto.createCipheriv('aes-256-gcm', cles[0], vecteur, { authTagLength: SCEAU });
  c.setAAD(Buffer.concat([enTete, Buffer.from(contexte)]));
  return Buffer.concat([enTete, c.update(octets), c.final(), c.getAuthTag()]);
}

/** Lève une erreur sans détail si le fichier n'est pas chiffré, a été modifié, ou si sa clé n'est pas connue. */
export function dechiffrer(octets, contexte, cles) {
  const tampon = Buffer.from(octets);
  if (tampon.length < EN_TETE + SCEAU || !tampon.subarray(0, MARQUE.length).equals(MARQUE)) throw new Error('Fichier non chiffré : refusé');
  const enTete = tampon.subarray(0, EN_TETE);
  const cle = cles.find(k => empreinteCle(k).equals(enTete.subarray(MARQUE.length, MARQUE.length + 8)));
  if (!cle) throw new Error('Clé de déchiffrement inconnue');
  const d = crypto.createDecipheriv('aes-256-gcm', cle, enTete.subarray(MARQUE.length + 8), { authTagLength: SCEAU });
  d.setAAD(Buffer.concat([enTete, Buffer.from(contexte)]));
  d.setAuthTag(tampon.subarray(tampon.length - SCEAU));
  try {
    return Buffer.concat([d.update(tampon.subarray(EN_TETE, tampon.length - SCEAU)), d.final()]);
  } catch {
    throw new Error('Fichier altéré : refusé');
  }
}

// ── Liens de téléchargement ─────────────────────────────────────────────────
// Un lien signé par Cellar donnerait le fichier chiffré : le lien vise donc notre serveur, qui déchiffre. Il porte sa
// date de fin et sa signature ; rien à stocker, et rien à deviner.

export const PREFIXE_LIEN = '/storage/v1/signe/';

// Clé dérivée, propre aux liens : la clé de chiffrement ne sert qu'à chiffrer.
const signature = (cle, texte) => crypto.createHmac('sha256', Buffer.from(crypto.hkdfSync('sha256', cle, '', 'horizon:liens', 32))).update(texte).digest();
const aSigner = (fichier, fin, nom) => JSON.stringify([fichier, fin, nom]);

/** `fichier` = bucket/chemin. Rend le chemin et la requête, sans l'adresse du serveur. */
export function lienSigne(fichier, dureeSecondes, nom, cles, maintenant = new Date()) {
  const fin = String(Math.floor(maintenant.getTime() / 1000) + dureeSecondes);
  const params = new URLSearchParams({ fin, nom, s: signature(cles[0], aSigner(fichier, fin, nom)).toString('base64url') });
  return `${PREFIXE_LIEN}${fichier.split('/').map(encodeURIComponent).join('/')}?${params}`;
}

/** { fichier, nom } si le lien est authentique et encore valable, sinon null (sans dire pourquoi). */
export function verifierLien(url, cles, maintenant = new Date()) {
  let fichier;
  try {
    fichier = decodeURIComponent(url.pathname.slice(PREFIXE_LIEN.length));
  } catch {
    return null;
  }
  const fin = url.searchParams.get('fin') ?? '';
  const nom = url.searchParams.get('nom') ?? '';
  const recue = Buffer.from(url.searchParams.get('s') ?? '', 'base64url');
  const authentique = cles.some(cle => {
    const attendue = signature(cle, aSigner(fichier, fin, nom));
    return recue.length === attendue.length && crypto.timingSafeEqual(recue, attendue);
  });
  return authentique && Number(fin) * 1000 > maintenant.getTime() ? { fichier, nom } : null;
}
