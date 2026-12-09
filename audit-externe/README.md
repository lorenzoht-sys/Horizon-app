# Audit externe — décembre 2026

Audit en lecture seule du dépôt à la révision `ac14828e30b5` (`main`, 2026-12-09), réalisé avec les plugins Claude Code `comprehensive-review`, `code-refactoring` et `claude-security`. Aucun fichier du code n'a été modifié, rien n'a été construit ni exécuté, aucun accès à Supabase, Vercel ou la production.

## Limites à connaître avant de lire

- **Seul le code du dépôt a été lu.** Les réglages hébergés (tableau de bord Supabase prod/staging, protection de branche GitHub, Vercel, pg_cron) n'étaient pas accessibles : plusieurs constats se terminent donc par une question à vérifier dans ces consoles.
- **Le scan de vulnérabilités `claude-security` n'a pas tourné** : il exige l'outil « Workflow », absent de la session cloud. Seule l'analyse de surface d'attaque du même plugin a tourné.
- **Aucun constat de surface d'attaque n'est « vérifié »** : la contre-vérification indépendante prévue par le plugin n'a pas pu être lancée (outil indisponible pour les agents d'étape). Les 12 constats sont « non tranchés » — ils peuvent être réels.
- Aucun patch proposé n'a été testé ; aucun n'a été appliqué.

## Contenu

| Dossier | Contenu |
| --- | --- |
| `revue-complete/` | Revue multi-axes (architecture, sécurité, performance, tests, bonnes pratiques). Livrable : `RAPPORT-REVUE-COMPLETE.md` ; rapports de phase `00` à `05`. |
| `dette-technique/` | `RAPPORT-DETTE-TECHNIQUE.md` (inventaire scoré, plan de remédiation chiffré) et `RECOMMANDATIONS-REFACTORISATION.md` (avant/après, rien appliqué). |
| `surface-attaque/` | Analyse en 3 étapes (en anglais) : `CLAUDE-SECURITY-RESULTS.md` (synthèse), `.jsonl`/`.sarif`, un dossier par étape (`report.md`, `inventory.md`, `findings/`), `attack-surface-patches/PATCHES.md`, patchs mis de côté et suite de régression non exécutée. |

## Points prioritaires (synthèse des trois rapports)

Gravités indicatives ; « vérifié dans le code » = relu lors de la consolidation.

1. **Inscription publique ouverte dans `supabase/config.toml:176`** (confirmation e-mail coupée, `:226`), alors que l'app ne crée les praticiens que par invitation, et que tout nouveau compte reçoit le rôle `praticien`. Vérifié dans le code. **À vérifier tout de suite dans le tableau de bord Supabase prod et staging** (« Allow new users to sign up »). Si c'est ouvert, plusieurs autres constats deviennent accessibles à n'importe qui (F101/F206, voir chaînes F201, F105, F303).
2. **Test d'existence des codes d'accès patient** via l'index unique `participants.code_acces`, hors rate-limit de connexion (F201, surface d'attaque étape 2).
3. **`pdf_path` réécrivable sur une facture émise** : un praticien pourrait obtenir un lien signé vers la facture PDF d'un autre praticien (F303, étape 3).
4. **Identifiants de démo fixes commités** (`supabase/seeds/demo_compte_vitrine.sql`, jeton structure l. 295 et dix codes patient) que le fichier dit appliqués en production (F104). Valeurs non recopiées dans ce dossier.
5. **Suppression de séances à la clôture d'un contrat** : la date du jour est calculée en UTC (`src/components/participant/ContratsTab.tsx:229`) et envoyée comme `dateMin` ; entre minuit et 1–2 h (heure française), des séances planifiées de la veille peuvent être supprimées. Vérifié dans le code.
6. **Troncature silencieuse à 1 000 lignes** : `src/hooks/useAgenda.ts:39-42` lit toutes les séances sans pagination (même schéma dans `useCoursCollectifs`, `useParticipants`).
7. **Jeton patient de 30 jours non révocable** (`api/_lib/patientAuth.ts:10`), y compris quand il est ouvert par le praticien (F202) ou après désactivation d'un praticien (`api/admin.ts:202`).
8. **Endpoints push non validés** (`api/patient/push-subscribe.ts:43`) : le serveur envoie ensuite des requêtes vers l'hôte fourni (F105).
9. **Rate-limits non atomiques et ouverts en cas d'erreur** (F204), absents sur `analyser-seance` et plusieurs routes patient.
10. **Écarts avec `CLAUDE.md`** : `tsconfig.app.json` n'active pas `strict` (vérifié) ; les e2e 06, 07, 09 et 11 n'ont pas `retries: 0`.

Bugs mineurs vérifiés : `src/pages/ParticipantProfile.tsx:285` utilise `/s+/g` au lieu de `/\s+/g` (les « s » disparaissent du nom du PDF de programme).

Points positifs relevés : RLS active sur toutes les tables, `REVOKE` sur les fonctions `SECURITY DEFINER`, CSP en place, harnais RLS, documentation de sécurité tenue à jour.

## Questions ouvertes (réponses attendues côté consoles)

- Supabase prod/staging : inscription publique désactivée ? « Confirm email » activé ? Extension `pg_graphql` active ? Realtime utilisé ?
- Le compte de démonstration et ses participants sont-ils encore en production ? Le dépôt est-il public ?
- « Voir l'espace patient » doit-il permettre au praticien d'agir comme le patient, ou seulement de consulter ?

## Changements visibles côté desktop si les recommandations sont appliquées

Signalés par les rapports, à arbitrer séparément : nom du fichier PDF de programme, date retenue à la clôture d'un contrat, chargement paginé de l'agenda, rendu des PDF, palette des avatars.
