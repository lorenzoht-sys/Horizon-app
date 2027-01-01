// Serveur du moteur de dictée. Appelé seulement par api/dictee.ts, qui a déjà vérifié le praticien ; la barrière ici est
// le secret partagé DICTEE_SECRET. Rien n'est conservé, et ni le son ni le texte n'apparaissent dans les journaux.
import http from 'node:http';
import path from 'node:path';
import { createHash, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { creerMoteur, SonIllisible } from './moteur.mjs';

const TAILLE_MAX = 5_000_000;
const ATTENTE_MAX = 6;

const empreinte = t => createHash('sha256').update(t).digest();

export function creerServeurDictee({ transcrire, secret }) {
  if (!secret || secret.length < 32) throw new Error('DICTEE_SECRET doit compter au moins 32 caractères.');
  const attendu = empreinte(`Bearer ${secret}`);
  let enCours = 0;

  return http.createServer(async (req, res) => {
    const repondre = (statut, corps) => {
      res.writeHead(statut, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(corps));
    };
    if (req.url === '/__sante') return repondre(200, { ok: true });
    if (!timingSafeEqual(empreinte(req.headers.authorization ?? ''), attendu)) return repondre(401, { error: 'Non autorisé' });
    if (req.method !== 'POST' || req.url !== '/transcrire') return repondre(404, { error: 'Route inconnue' });
    if (enCours >= ATTENTE_MAX) return repondre(503, { error: 'Moteur occupé' });

    enCours++;
    try {
      const morceaux = [];
      let taille = 0;
      for await (const m of req) {
        taille += m.length;
        // Lu jusqu'au bout sans être gardé : répondre avant la fin coupe la connexion, et l'appelant croit à une panne.
        if (taille > TAILLE_MAX) morceaux.length = 0;
        else morceaux.push(m);
      }
      if (taille > TAILLE_MAX) return repondre(413, { error: 'Dictée trop longue' });
      let corps;
      try { corps = JSON.parse(Buffer.concat(morceaux).toString('utf8')); } catch { corps = null; }
      if (typeof corps?.audio !== 'string' || !corps.audio) return repondre(400, { error: 'Son absent' });
      const debut = Date.now();
      const { texte, secondes } = await transcrire(Buffer.from(corps.audio, 'base64'));
      console.log(`[dictee] ${secondes} s de son en ${Math.round((Date.now() - debut) / 100) / 10} s`);
      repondre(200, { texte });
    } catch (err) {
      if (err instanceof SonIllisible) return repondre(422, { error: 'Son illisible' });
      console.error(`[dictee] ${err?.name ?? 'Erreur'}`);
      if (!res.headersSent) repondre(500, { error: 'Erreur du moteur' });
    } finally {
      enCours--;
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.CC_DOCKER_EXPOSED_HTTP_PORT ?? process.env.PORT ?? 8080);
  const serveur = creerServeurDictee({ transcrire: await creerMoteur(), secret: process.env.DICTEE_SECRET });
  serveur.listen(port, () => console.log(`[dictee] prêt sur le port ${port}`));
  process.on('SIGTERM', () => serveur.close(() => process.exit(0)));
}
