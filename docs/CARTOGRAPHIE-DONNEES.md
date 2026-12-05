# Cartographie des données d'Horizon (générée)

Générée par `node scripts/cartographie.mjs` le 2026-12-05.
Ne pas modifier à la main : relancer le script après chaque chantier.

## Chiffres clés

| Élément | Nombre |
| --- | --- |
| Fichiers du front (hors tests) | 398 (73 649 lignes) |
| Routes API (`api/`) | 12 |
| Edge Functions | 4 |
| Tables (schéma public) | 56 |
| Tables lues ou écrites directement par le front | 45 |
| Fonctions SQL appelées en RPC par le front | 15 |
| Tests unitaires | 130 fichiers |
| Scénarios e2e | 46 fichiers |

## Table par table

Colonne « Front » : fichiers qui lisent ou écrivent la table via `supabase.from()`
(PostgREST, protégé par la RLS). Colonne « Serveur » : routes `api/` et Edge
Functions (clé `service_role`, RLS contournée : le contrôle est dans le code).

| Table | Politiques RLS | Triggers | Front | Serveur |
| --- | --- | --- | --- | --- |
| `assistant_logs` | 1 | 1 | lib/acces/assistant | — |
| `audit_logs` | 2 | 1 | — | api/_lib/patientAuth |
| `bilans` | 5 | 4 | hooks/useParticipants, lib/acces/sauvegarde | api/patient/me |
| `bilans_auto` | 1 | 2 | hooks/useBilansAuto, hooks/useContextesBilans, lib/acces/archivage | api/structure/data |
| `bilans_brouillons` | 1 | 0 | hooks/useBrouillonBilan, lib/acces/archivage | — |
| `ca_externe` | 1 | 2 | hooks/useChiffreAffaires, lib/acces/releveMois | — |
| `categories_seance` | 1 | 2 | hooks/useCategoriesSeance | api/structure/data |
| `claude_rate_limit` | 0 | 0 | — | api/_lib/rateLimit |
| `comptes_rendus_seances` | 5 | 2 | hooks/useCompteRenduSeance, lib/acces/assistant | — |
| `compteurs_facture` | 0 | 0 | — | — |
| `contrats` | 5 | 4 | hooks/useBrouillonFacture, hooks/useContrats, hooks/useSuiviSeances, lib/acces/contrats, lib/acces/releveMois | api/_lib/facturationMensuelle, api/_lib/renouvellementContrats, api/seances/supprimer-planifiees, supabase/functions/facturation-envoi/index |
| `cours_collectifs` | 2 | 0 | hooks/useCoursCollectifs | api/_lib/planningIcs, api/structure/data |
| `documents_partages` | 1 | 0 | lib/acces/assistant | api/structure/data |
| `documents_patient` | 2 | 1 | hooks/useDocumentsBeneficiaire, lib/acces/assistant | api/patient/me |
| `dossier_exercice_membres` | 1 | 0 | lib/bibliothequeExercices | — |
| `dossiers_exercices` | 1 | 0 | lib/bibliothequeExercices | — |
| `envois_factures` | 1 | 1 | — | supabase/functions/facturation-envoi/index, supabase/functions/facture-lien/index |
| `evenements_agenda` | 4 | 2 | hooks/useEvenementsAgenda | api/_lib/planningIcs |
| `exercices_libres_activations` | 2 | 0 | hooks/useActivitesHorsProgramme | api/patient/activite, api/patient/me |
| `exercices_libres_validations` | 2 | 0 | hooks/useActivitesHorsProgramme | api/patient/activite, api/patient/me |
| `exercices_personnalises` | 1 | 0 | lib/bibliothequeExercices | — |
| `exercices_realises` | 4 | 0 | lib/acces/assistant, lib/suiviBeneficiaire | api/patient/me, api/patient/seance |
| `factures` | 2 | 14 | hooks/useBrouillonFacture, hooks/useDocumentsBeneficiaire, hooks/useFacturesAValider, lib/acces/releveMois | api/_lib/facturationMensuelle, supabase/functions/facturation-envoi/index, supabase/functions/facturation-pdf/index, supabase/functions/facture-lien/index |
| `factures_suivi` | 1 | 0 | hooks/useFactures | — |
| `indisponibilites` | 4 | 1 | hooks/useIndispos, lib/acces/indisponibilites | — |
| `lignes_facture` | 2 | 1 | hooks/useFacturesAValider | supabase/functions/facturation-pdf/index |
| `logos_factures` | 0 | 1 | — | supabase/functions/facturation-pdf/index |
| `paiements` | 3 | 3 | — | — |
| `participants` | 5 | 4 | hooks/useChiffreAffaires, hooks/useParticipants, hooks/useSuiviSeances, lib/acces/demarrage, lib/acces/releveMois, lib/acces/sauvegarde | api/_lib/participantsArchives, api/_lib/patientSession, api/_lib/renouvellementContrats, api/patient/activite, api/patient/me, api/patient/retour-seance, api/structure/data, supabase/functions/facturation-envoi/index |
| `participations_cours_collectifs` | 2 | 0 | hooks/useCoursCollectifs | api/_lib/coursPatient, api/patient/activite, api/structure/data |
| `patient_activite_rate_limit` | 0 | 0 | — | api/_lib/activiteRateLimit |
| `patient_login_attempts` | 0 | 0 | — | api/_lib/patientAuth |
| `praticien_push_subscriptions` | 4 | 0 | lib/praticienPush | api/_lib/notifications |
| `praticiens` | 4 | 3 | App, hooks/useBrouillonFacture, hooks/useDocumentsBeneficiaire, hooks/useFacturesAValider, hooks/useProfilFacturation, lib/acces/demarrage, lib/acces/praticien, lib/acces/releveMois, lib/settingsPraticien | api/_lib/planningIcs, api/admin, api/patient/me, api/structure/data |
| `programme_exercices` | 3 | 0 | hooks/useProgrammeV2, lib/acces/assistant | api/patient/me, api/patient/seance |
| `programme_modele_exercices` | 1 | 0 | hooks/useProgrammesModeles | — |
| `programme_modele_planning` | 1 | 0 | hooks/useProgrammesModeles | — |
| `programme_modele_seances` | 1 | 0 | hooks/useProgrammesModeles | — |
| `programme_planning` | 3 | 0 | hooks/useProgrammeV2, lib/acces/assistant | api/patient/me |
| `programme_seances` | 3 | 0 | hooks/useProgrammeV2, lib/acces/assistant | api/patient/me, api/patient/seance |
| `programmes` | 5 | 2 | hooks/useProgramme, hooks/useProgrammeV2, lib/acces/assistant, lib/acces/sauvegarde | api/patient/me, api/patient/seance |
| `programmes_modeles` | 1 | 2 | hooks/useProgrammesModeles | — |
| `push_subscriptions` | 2 | 0 | lib/suiviBeneficiaire | api/_lib/notifications, api/patient/push-subscribe |
| `rappel_preferences` | 1 | 2 | hooks/useRappelPreferences | api/cron/rappels |
| `rappels_envoyes` | 2 | 0 | — | api/cron/rappels |
| `retours_seance` | 2 | 0 | lib/suiviBeneficiaire | api/patient/retour-seance |
| `seances` | 5 | 8 | hooks/useAgenda, hooks/useBrouillonFacture, hooks/useSuiviSeances, lib/acces/archivage, lib/acces/assistant, lib/acces/contrats, lib/acces/releveMois | api/_lib/planningIcs, api/_lib/renouvellementContrats, api/cron/rappels, api/patient/activite, api/patient/me, api/seances/supprimer-planifiees, api/structure/data |
| `seances_patient` | 4 | 0 | hooks/useProgrammeV2, lib/acces/assistant, lib/suiviBeneficiaire | api/patient/me, api/patient/retour-seance, api/patient/seance |
| `structure_access_logs` | 1 | 0 | — | api/_lib/structureAuth |
| `structures` | 1 | 0 | hooks/useStructures, lib/acces/structures | api/_lib/structureAuth |
| `tarifs_contrats` | 2 | 4 | hooks/useSuiviSeances, hooks/useTarifsContrat | — |
| `tests_etalons_activations` | 2 | 0 | hooks/useActivitesHorsProgramme | api/patient/activite, api/patient/me |
| `tests_etalons_resultats` | 2 | 0 | hooks/useActivitesHorsProgramme | api/patient/activite, api/patient/me |
| `tm6_variantes` | 4 | 1 | hooks/useTm6Variantes | — |
| `user_roles` | 1 | 0 | — | api/_lib/adminAuth, api/admin |
| `zones_geographiques` | 4 | 2 | hooks/useZones | — |

## Fonctions SQL appelées en RPC

| Fonction | Appelée depuis |
| --- | --- |
| `acces_participant_pour` | api/_lib/patientSession |
| `actualiser_statuts_contrats` | api/_lib/statutsContrats |
| `actualiser_statuts_factures` | api/_lib/facturationMensuelle |
| `app_role_courant` | hooks/useAppRole |
| `chiffre_affaires_mensuel` | hooks/useChiffreAffaires |
| `creer_avoir` | hooks/useFacturesAValider |
| `documents_du_beneficiaire` | api/_lib/facturesPatient |
| `dupliquer_programme_modele` | hooks/useProgrammesModeles |
| `generer_brouillon_facture` | hooks/useFacturesAValider, api/_lib/facturationMensuelle |
| `marquer_facture_payee` | hooks/useFacturesAValider, lib/acces/releveMois |
| `modifier_brouillon_facture` | hooks/useBrouillonFacture |
| `prevision_mois` | lib/acces/obligations |
| `recapitulatif_activite` | lib/acces/obligations |
| `releve_facturation_mois` | lib/acces/releveMois |
| `restaurer_brouillon_facture` | lib/acces/releveMois |
| `retablir_brouillon_automatique` | hooks/useBrouillonFacture |
| `suivi_facturation_seances` | hooks/useSuiviSeances |
| `supprimer_brouillon_facture` | hooks/useBrouillonFacture |
| `valider_facture` | hooks/useBrouillonFacture, hooks/useFacturesAValider, lib/acces/releveMois, pages/FacturesAValiderPage |

## Accès directs par couche du front

Plus les accès sont regroupés dans `hooks/`, plus un changement de source de données est localisé.

| Couche | Fichiers avec accès direct | Appels `.from()` |
| --- | --- | --- |
| `src/hooks/` | 27 | 157 |
| `src/pages/` | 0 | 0 |
| `src/components/` | 0 | 0 |
| `src/lib/` | 13 | 64 |
| `src/data/` | 0 | 0 |
| `src/utils/` | 0 | 0 |

Appels à Supabase Auth (`supabase.auth.*`) : `App`, `lib/session`, `lib/settingsPraticien`, `lib/supabase`, `pages/ForgotPasswordPage`, `pages/LoginPage`, `pages/ResetPasswordPage`.

## Routes serveur

Les tables d'une route incluent celles de ses helpers `api/_lib/` importés, comptés au niveau du fichier : la liste peut être un peu plus large que ce que la route utilise réellement.

| Route | Tables | RPC | Services externes |
| --- | --- | --- | --- |
| `/api/admin` | audit_logs, patient_login_attempts, praticiens, user_roles | — | — |
| `/api/claude` | audit_logs, claude_rate_limit, patient_login_attempts | — | api.anthropic.com |
| `/api/cron/rappels` | audit_logs, contrats, factures, participants, patient_login_attempts, praticien_push_subscriptions, push_subscriptions, rappel_preferences, rappels_envoyes, seances | actualiser_statuts_contrats, actualiser_statuts_factures, generer_brouillon_facture | — |
| `/api/patient/activite` | audit_logs, exercices_libres_activations, exercices_libres_validations, participants, participations_cours_collectifs, patient_activite_rate_limit, patient_login_attempts, praticien_push_subscriptions, push_subscriptions, seances, tests_etalons_activations, tests_etalons_resultats | documents_du_beneficiaire | — |
| `/api/patient/me` | audit_logs, bilans, documents_patient, exercices_libres_activations, exercices_libres_validations, exercices_realises, participants, participations_cours_collectifs, patient_login_attempts, praticiens, programme_exercices, programme_planning, programme_seances, programmes, seances, seances_patient, tests_etalons_activations, tests_etalons_resultats | documents_du_beneficiaire | — |
| `/api/patient/push-subscribe` | audit_logs, patient_login_attempts, push_subscriptions | — | — |
| `/api/patient/retour-seance` | audit_logs, participants, patient_login_attempts, retours_seance, seances_patient | — | — |
| `/api/patient/seance` | audit_logs, exercices_realises, patient_login_attempts, programme_exercices, programme_seances, programmes, seances_patient | — | — |
| `/api/patient/session` | audit_logs, participants, patient_login_attempts | acces_participant_pour | — |
| `/api/planning/ics` | audit_logs, cours_collectifs, evenements_agenda, patient_login_attempts, praticiens, seances | — | — |
| `/api/seances/supprimer-planifiees` | audit_logs, contrats, patient_login_attempts, seances | — | — |
| `/api/structure/data` | audit_logs, bilans_auto, categories_seance, cours_collectifs, documents_partages, participants, participations_cours_collectifs, patient_login_attempts, praticiens, seances, structure_access_logs, structures | — | — |

## Edge Functions

| Fonction | Tables | Services externes |
| --- | --- | --- |
| `analyser-seance` | — | api.anthropic.com |
| `facturation-envoi` | contrats, envois_factures, factures, participants | app.horizon-suivi.fr, api.resend.com |
| `facturation-pdf` | factures, lignes_facture, logos_factures | — |
| `facture-lien` | envois_factures, factures | — |

## Services externes appelés depuis le navigateur

| Hôte | Fichiers |
| --- | --- |
| api-adresse.data.gouv.fr | utils/geocodeAdresse |
| img.youtube.com | pages/ExercicesPage, programme/ExerciceCard |
| maps.google.com | pages/ParticipantProfile |
| www.google.com | components/tableau-de-bord/CarteProchainRendezVous, pages/mobile/ecrans/EcranAujourdhui |
| www.openstreetmap.org | components/map/MapView, pages/ZonesPage |
| www.youtube-nocookie.com | components/YoutubePlayer |
| youtu.be | utils/exportPDF |

## Fichiers les plus lourds (plus de 800 lignes)

Ce sont les zones où une modification a le plus de chances d'avoir des effets de bord.

| Fichier | Lignes | Tables touchées directement |
| --- | --- | --- |
| `src/data/exercices.ts` | 1 947 | — |
| `src/pages/ParticipantProfile.tsx` | 1 507 | — |
| `src/components/participant/ParticipantForm.tsx` | 1 382 | — |
| `src/pages/StatsPage.tsx` | 1 372 | — |
| `src/types/index.ts` | 1 169 | — |
| `src/components/programme/ProgrammeWizard.tsx` | 1 033 | — |
| `src/pages/AgendaV2Page.tsx` | 1 030 | — |
| `src/data/exercicesMouvApa.ts` | 943 | — |
| `src/pages/AssistantPage.tsx` | 884 | — |
| `src/components/participant/ContratsTab.tsx` | 882 | — |
| `src/components/bilan/FormulaireBilanInitial.tsx` | 813 | — |
| `src/pages/ExercicesPage.tsx` | 807 | — |

## Couverture de tests

- 130 fichiers de tests unitaires (Vitest), 46 scénarios e2e (Playwright), plus le harnais RLS (`tests/security/`).
- Modules de `src/lib/` sans test unitaire à côté (22 sur 88) : `lib/acces/archivage`, `lib/acces/assistant`, `lib/acces/contrats`, `lib/acces/demarrage`, `lib/acces/factureLien`, `lib/acces/indisponibilites`, `lib/acces/obligations`, `lib/acces/praticien`, `lib/acces/releveMois`, `lib/acces/sauvegarde`, `lib/acces/structures`, `lib/analyse-tournee`, `lib/anamnese`, `lib/bibliothequeExercices`, `lib/installationPwa`, `lib/leafletInit`, `lib/libellesBibliotheque`, `lib/patientApi`, `lib/push`, `lib/sentry`, `lib/settingsPraticien`, `lib/structureApi`.
