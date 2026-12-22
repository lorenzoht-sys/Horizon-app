// GET /api/planning/ics?token=...
//
// Flux iCalendar (webcal) en lecture seule du planning d'un praticien —
// abonnement à sens unique pour Google Agenda / Calendrier iPhone / Outlook.
// Pas de synchronisation temps réel : le flux est régénéré à la volée à
// chaque requête à partir de l'état courant de l'agenda : séances, cours
// collectifs et événements d'agenda (bug 17, voir api/_lib/planningIcs.ts).
//
// Le token est transmis en query string (pas en header custom : les apps
// calendrier ne savent pas ajouter de headers à une souscription webcal),
// validé côté serveur via le client service_role (contourne RLS) — voir
// api/_lib/planningIcs.ts.
//
// Réponses volontairement peu bavardes (404 générique pour token absent ou
// invalide) : c'est un endpoint public, pas de fuite d'information sur
// l'existence d'un mécanisme d'auth.

import { getServiceClient } from '../_lib/patientAuth.js';
import { withSentry } from '../_lib/sentry.js';
import type { RequeteApi, ReponseApi } from '../_lib/http.js';
import { validatePraticienIcsToken, chargerSeancesPourIcs, chargerAutresEvenementsPourIcs, genererCalendrierPlanning } from '../_lib/planningIcs.js';

export default withSentry(async function handler(req: RequeteApi, res: ReponseApi) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const tokenParam = req.query?.token;
  const token = Array.isArray(tokenParam) ? tokenParam[0] : tokenParam;
  if (!token) return res.status(404).json({ error: 'Not found' });

  let supabase;
  try {
    supabase = getServiceClient();
  } catch {
    return res.status(500).json({ error: 'Erreur serveur' });
  }

  const praticien = await validatePraticienIcsToken(supabase, token);
  if (!praticien) return res.status(404).json({ error: 'Not found' });

  const [lecture, autres] = await Promise.all([
    chargerSeancesPourIcs(supabase, praticien.praticienId),
    chargerAutresEvenementsPourIcs(supabase, praticien.praticienId),
  ]);

  // 2026-12-20 : si les séances n'ont pas pu être lues, on ne renvoie plus un
  // flux 200 sans séances (l'agenda abonné les aurait toutes retirées) mais
  // une erreur temporaire : les applications calendrier gardent alors leur
  // copie précédente et réessaient. Seul le code d'erreur est journalisé.
  // Les cours et événements restent tolérants (journalisés, flux servi sans
  // eux) : ils ont été ajoutés après coup (bug 17) avec la règle explicite de
  // ne jamais faire échouer le flux des séances, et leur absence ponctuelle
  // ne retire que ces occupations-là.
  if (!lecture.ok) {
    console.error('[planning ics] séances non chargées, code :', lecture.code);
    res.setHeader('Retry-After', '300');
    return res.status(503).json({ error: 'Service indisponible' });
  }

  const ics = genererCalendrierPlanning(lecture.seances, autres);

  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="planning.ics"');
  res.setHeader('Cache-Control', 'private, max-age=300');
  return res.status(200).send(ics);
});
