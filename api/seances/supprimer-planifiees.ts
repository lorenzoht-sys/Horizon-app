// POST /api/seances/supprimer-planifiees
// Supprime toutes les séances statut='planifiee' à partir de dateMin
// pour les contrats listés, après vérification que le praticien authentifié
// a accès au dossier de chacun. Ne touche jamais aux séances realisee ou annulee.
//
// raison/participantId (optionnels) : quand raison === 'fin_de_contrat'
// (ContratsTab.tsx, réduction de la date de fin d'un contrat), une trace est
// écrite dans audit_logs — nombre de séances supprimées, contrat(s),
// participant (seulement s'il est celui des contrats vérifiés, sinon null),
// plage de dates réellement supprimée. Absents (autres
// appelants : suppression manuelle de contrat, table rase du planificateur),
// aucune trace n'est écrite — comportement inchangé pour ces flux.

import { getServiceClient, extractBearerToken, getClientIp, logAuditEvent } from '../_lib/patientAuth.js';
import { aAccesAuxDossiers, exigerPraticien } from '../_lib/praticienAuth.js';
import { withSentry } from '../_lib/sentry.js';
import type { RequeteApi, ReponseApi } from '../_lib/http.js';
import { resumeErreur } from '../_lib/journal.js';

export default withSentry(async function handler(req: RequeteApi, res: ReponseApi) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  if (!extractBearerToken(req)) return res.status(401).json({ error: 'Authentification requise' });

  let supabase;
  try {
    supabase = getServiceClient();
  } catch (err) {
    // Le détail (noms des variables manquantes) reste dans les journaux serveur.
    console.error(`[seances/supprimer-planifiees] client service indisponible : ${resumeErreur(err)}`);
    return res.status(500).json({ error: 'Erreur serveur' });
  }

  const praticien = await exigerPraticien(req, supabase);
  if (!praticien.ok) return res.status(praticien.status).json({ error: praticien.error });

  const { contratIds, dateMin, raison, participantId } = req.body ?? {};

  // 2026-12-20 : dateMin doit être une date AAAA-MM-JJ. Avant, toute chaîne
  // passait jusqu'à la base, qui la rejetait en 500 ; c'est désormais un
  // corps invalide comme les autres (400, même message).
  if (
    !Array.isArray(contratIds) || contratIds.length === 0 ||
    typeof dateMin !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateMin)
  ) {
    return res.status(400).json({ error: 'contratIds[] et dateMin requis' });
  }

  // 2026-12-20 : identifiants dédoublonnés avant la vérification. La base ne
  // renvoie chaque contrat qu'une fois : un identifiant répété faisait échouer
  // la comparaison des longueurs (403) alors que le contrat appartenait bien
  // au praticien.
  const idsDemandes: unknown[] = [...new Set<unknown>(contratIds)];

  const { data: contrats, error: contratErr } = await supabase
    .from('contrats')
    .select('id, participant_id')
    .in('id', idsDemandes);

  if (contratErr) return res.status(500).json({ error: 'Erreur vérification contrats' });

  const lignesVerifiees = (contrats ?? []) as { id: string; participant_id: string }[];
  const verified = lignesVerifiees.map(c => c.id);
  // 2026-12-22 : le droit vient du DOSSIER, comme partout ailleurs, et non du praticien écrit sur le contrat.
  // Un ancien contrat sans praticien était refusé à son propre praticien. Un contrat introuvable et un
  // contrat d'autrui donnent la même réponse.
  const acces = verified.length === idsDemandes.length
    ? await aAccesAuxDossiers(supabase, praticien.userId, lignesVerifiees.map(c => c.participant_id))
    : false;
  if (acces === null) return res.status(500).json({ error: 'Erreur vérification contrats' });
  if (!acces) {
    return res.status(403).json({ error: 'Accès refusé : certains contrats ne vous appartiennent pas' });
  }

  // 2026-12-20 : la trace d'audit ne nomme le participant fourni que s'il est
  // celui de TOUS les contrats vérifiés ; sinon elle porte null plutôt qu'un
  // participant sans lien avec les séances supprimées.
  const participantAudit =
    typeof participantId === 'string' && lignesVerifiees.every(c => c.participant_id === participantId)
      ? participantId
      : null;

  const { data: deleted, error: deleteErr } = await supabase
    .from('seances')
    .delete()
    .in('contrat_id', verified)
    .eq('statut', 'planifiee')
    .gte('date', dateMin)
    .select('id, date');

  if (deleteErr) return res.status(500).json({ error: 'Erreur suppression séances' });

  const nbSupprimees = (deleted ?? []).length;

  if (raison === 'fin_de_contrat' && nbSupprimees > 0) {
    const dates = (deleted ?? []).map((d: { date: string }) => d.date).sort();
    await logAuditEvent(
      supabase,
      'praticien_seances_supprimees_fin_contrat',
      participantAudit,
      getClientIp(req),
      true,
      { praticienId: praticien.userId, contratIds: verified, nombre: nbSupprimees, dateDebut: dates[0], dateFin: dates[dates.length - 1] },
    );
  }

  return res.status(200).json({ ok: true, supprimees: nbSupprimees });
});
