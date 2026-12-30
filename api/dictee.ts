// Dictée d'un compte rendu (30/12/2026). Le son du praticien part vers NOTRE moteur (clevercloud/dictee), jamais vers un
// service d'IA extérieur. Cette route vérifie qui parle, limite les envois et cache l'adresse et le secret du moteur.
//   GET  → { disponible } : le bouton « Dicter » n'apparaît que si le moteur est branché.
//   POST { audio: base64 } → { texte }. Rien n'est conservé ici, ni journalisé.
import { getServiceClient } from './_lib/patientAuth.js';
import { exigerPraticien } from './_lib/praticienAuth.js';
import { dicteeAutorisee } from './_lib/limiteDictee.js';
import { withSentry } from './_lib/sentry.js';
import type { RequeteApi, ReponseApi } from './_lib/http.js';
import { resumeErreur } from './_lib/journal.js';

// Le moteur met environ la moitié de la durée parlée ; une dictée fait 3 minutes au plus (src/hooks/useEnregistreur.ts).
export const config = { maxDuration: 180 };
const ATTENTE_MS = 170_000;

export default withSentry(async function handler(req: RequeteApi, res: ReponseApi) {
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const { DICTEE_URL: adresse, DICTEE_SECRET: secret } = process.env;

  let supabase;
  try {
    supabase = getServiceClient();
  } catch (err) {
    console.error(`[dictee] client service indisponible : ${resumeErreur(err)}`);
    return res.status(500).json({ error: 'Erreur serveur' });
  }
  const praticien = await exigerPraticien(req, supabase);
  if (!praticien.ok) return res.status(praticien.status).json({ error: praticien.error });

  const disponible = Boolean(adresse && secret);
  if (req.method === 'GET') return res.status(200).json({ disponible });
  if (!disponible) return res.status(503).json({ error: 'La dictée n’est pas activée' });

  const audio: unknown = req.body?.audio;
  if (typeof audio !== 'string' || !audio || !/^[A-Za-z0-9+/]+={0,2}$/.test(audio)) return res.status(400).json({ error: 'Son absent' });
  if (!(await dicteeAutorisee(supabase, praticien.userId))) return res.status(429).json({ error: 'Trop de dictées, réessayez dans une heure' });

  try {
    const rep = await fetch(`${adresse!.replace(/\/+$/, '')}/transcrire`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ audio }),
      signal: AbortSignal.timeout(ATTENTE_MS),
    });
    if (rep.status === 422) return res.status(422).json({ error: 'Enregistrement illisible' });
    if (!rep.ok) {
      console.error(`[dictee] le moteur a répondu ${rep.status}`);
      return res.status(502).json({ error: 'Dictée momentanément indisponible' });
    }
    const { texte } = await rep.json() as { texte?: unknown };
    return res.status(200).json({ texte: typeof texte === 'string' ? texte : '' });
  } catch (err) {
    console.error(`[dictee] moteur injoignable : ${resumeErreur(err)}`);
    return res.status(502).json({ error: 'Dictée momentanément indisponible' });
  }
});
