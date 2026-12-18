// Colonnes de `seances` qu'une route peut renvoyer à quelqu'un d'AUTRE que le
// praticien : le bénéficiaire (api/patient/me.ts) et le portail structure
// (api/structure/data.ts). Une seule liste de base pour les deux ; le portail
// en retire encore quelques colonnes (COLONNES_SEANCE_PORTAIL, plus bas).
//
// EXCLUES, données internes au praticien :
//   - notes : texte libre saisi par le praticien (« Observations rapides… » à
//     la création d'une séance). Il contenait des remarques sur la personne :
//     17 notes libres étaient renvoyées au navigateur du bénéficiaire, dont 2
//     au portail structure (constaté en production le 2026-09-21). Aucun écran
//     ne les affichait — elles voyageaient dans la réponse réseau.
//   - motif_annulation, motif_annulation_detail : idem, voir
//     supabase/migrations/20260708_motif_annulation_seances.sql.
//
// Même règle que le flux ICS (api/_lib/planningIcs.ts) : jamais de notes.
//
// Ajouter une colonne ici, c'est la publier à des tiers : la liste est
// fermée, et api/_lib/colonnesSeancesExposees.test.ts refuse les colonnes
// internes. Ne jamais la remplacer par select('*').
export const COLONNES_SEANCE_EXPOSEE = [
  'id', 'participant_id', 'contrat_id', 'date', 'heure_debut', 'heure_fin',
  'duree_minutes', 'type', 'statut', 'adresse', 'coordonnees',
  'created_at', 'updated_at',
  // Signalement d'absence par le bénéficiaire (api/_lib/absenceSignalee.ts,
  // migration 20260928_absence_signalee_seances.sql) : NULL par défaut, un
  // horodatage sinon. Le bénéficiaire doit pouvoir relire sa propre
  // confirmation — distinct de notes/motif_annulation*, qui restent internes
  // au praticien.
  'absence_signalee_par_patient_le',
].join(', ');

// Portail structure (2026-12-18, lot Q-72) : la liste commune, moins ce que
// le portail n'affiche pas. Le bénéficiaire relit sa propre adresse de séance
// et son contrat ; la structure n'en a pas l'usage (vérifié dans
// src/pages/PortailStructure.tsx et src/pages/portail-structure/ : aucune
// lecture de ces champs). Principe de minimisation : ce que voit une
// structure, c'est ce que voit quiconque détient son lien.
const RETIREES_DU_PORTAIL = new Set(['contrat_id', 'adresse', 'coordonnees']);
export const COLONNES_SEANCE_PORTAIL = COLONNES_SEANCE_EXPOSEE
  .split(', ')
  .filter(c => !RETIREES_DU_PORTAIL.has(c))
  .join(', ');
