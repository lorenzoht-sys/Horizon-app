# Phase 2 : sécurité et performance

Contexte : le dépôt a déjà subi plusieurs revues de sécurité (`docs/SECURITE.md`, revue du 12/11/2026). Les points ouverts n°1 à 12 de ce document sont connus. Ils ne sont repris ici que s'ils sont confirmés dans le code et qu'ils pèsent dans la priorisation (signalés « connu »).

## Sécurité

### Points forts vérifiés
- Les routes patient tirent l'identité du JWT (`verifyPatientToken`, HS256 épinglé), jamais du corps. Les identifiants reçus sont revérifiés contre le participant (`retour-seance.ts`, `activite.ts`).
- La RLS est active sur les 62 tables créées par les migrations (contrôle scripté). Les 46 fonctions `SECURITY DEFINER` ont toutes un `REVOKE` explicite.
- Secrets comparés à temps constant (`api/_lib/secrets.ts`), CSP stricte et en-têtes de sécurité (`vercel.json`), CORS fermé par liste d'origines dans les Edge Functions.
- Colonnes exposées au patient et à la structure filtrées côté serveur (`api/patient/me.ts`, `api/structure/data.ts`, `api/_lib/colonnesSeancesExposees.ts`).
- Lien de facture : jeton de 256 bits, seule son empreinte SHA-256 est stockée, URL signée de 60 s.
- Codes patients tirés par CSPRNG, sans biais de modulo (`src/utils/codeAcces.ts`).

### Élevée
- **S-1 Jeton patient de 30 jours sans révocation** (connu, points 5 et 12). `api/_lib/patientAuth.ts:10` et `verifyPatientToken`. `api/patient/me.ts` ne vérifie ni l'archivage du bénéficiaire ni un changement de code. Un code fuité ou un appareil perdu donne 30 jours d'accès en lecture et en écriture à des données de santé. **S-2** aggrave le cas : un praticien désactivé peut encore émettre de tels jetons. Confiance : élevée (code lu).
- **S-2 Désactiver un praticien ne coupe pas ses sessions en cours** : `api/admin.ts:202` pose seulement `ban_duration`. Aucune révocation des sessions (`auth.admin.signOut`) n'est faite. Le JWT d'accès reste accepté par PostgREST (RLS `auth.uid()`) jusqu'à son expiration (1 h par défaut). Pendant cette fenêtre, le compte peut appeler `/api/patient/session` (`accesViaPraticien`) et obtenir des jetons patient valables 30 jours. Confiance : élevée pour l'absence de révocation. Moyenne pour le comportement exact de `auth.getUser` sur un compte banni : à vérifier sur staging.

### Moyenne
- **S-3 Flux ICS : données sensibles dans un calendrier tiers, jeton permanent passé en URL** : `api/_lib/planningIcs.ts:288-292` met dans le flux prénom + initiale, adresse du domicile, **code portail** et personne à contacter. `api/planning/ics.ts` accepte `?token=` sans expiration, sans journal d'accès et sans rate limit. Le jeton circule dans les URL (journaux Vercel, synchronisation Google/Apple). Le flux n'est pas traité dans `docs/SECURITE.md`. Confiance : élevée.
- **S-4 Rate limits contournables** : vérification puis insertion non atomiques (`patientAuth.ts:64-71`, `rateLimit.ts`). N requêtes parallèles passent toutes la vérification. La connexion par code est limitée par IP seule (`getClientIp`, premier `x-forwarded-for`) : un attaquant disposant d'un bloc IPv6 change d'adresse à volonté. Le comptage laisse passer la requête en cas d'erreur (`count ?? 0`). Pour `/api/claude`, la requête n'est comptée qu'après la réponse d'Anthropic (`api/claude.ts:131`), d'où une rafale parallèle possible. Confiance : élevée sur le code, moyenne sur l'exploitabilité (espace de 31^8 codes).
- **S-5 Routes patient sans rate limit** : `api/patient/seance.ts`, `retour-seance.ts`, `push-subscribe.ts` et `me.ts`. Chaque appel à `me` écrit une ligne dans `audit_logs` (append-only). Un jeton suffit pour remplir `retours_seance`, `push_subscriptions` et `audit_logs` sans limite. Confiance : élevée.
- **S-6 `analyser-seance` sans plafond par praticien** (connu, `supabase/functions/analyser-seance/index.ts:17-19`) : un compte compromis épuise le crédit Anthropic. Confiance : élevée.
- **S-7 `push-subscribe` accepte n'importe quel `endpoint`** (`api/patient/push-subscribe.ts:43-48`) : le cron envoie ensuite des requêtes Web Push vers une URL choisie par le détenteur du jeton (SSRF restreint, POST chiffré) et le nombre d'abonnements n'est pas borné. Confiance : élevée sur l'absence de contrôle, faible sur l'impact (l'environnement serverless n'a pas d'intranet).
- **S-8 Conservation des IP sans purge** : `patient_login_attempts`, `structure_access_logs`, `claude_rate_limit`, `patient_activite_rate_limit` et `audit_logs.ip` ne sont purgés par aucune migration ni aucune tâche du dépôt. L'adresse IP est une donnée personnelle au sens du RGPD. Confiance : moyenne (un pg_cron absent du dépôt peut exister en production).

### Faible
- **S-9 Journal d'audit falsifiable par un praticien** : `api/seances/supprimer-planifiees.ts:72` journalise un `participantId` lu dans le corps de la requête, sans vérifier qu'il appartient au praticien.
- **S-10 Fuite possible de valeurs de santé dans les journaux** : `api/patient/retour-seance.ts:104` journalise `insErr.details`, qui contient la ligne refusée (« Failing row contains … »).
- **S-11 Nettoyage Sentry par liste noire** : `api/_lib/sentry.ts:39` retire seulement `authorization` et `cookie`, ni `x-structure-token` ni `x-cron-secret`. L'impact dépend de l'attachement des en-têtes de requête par le SDK, non vérifié. Confiance : faible.
- **S-12 `resoudreOrigineApp`** (`api/admin.ts:310-318`) retombe sur `x-forwarded-host` si `APP_URL` est absent. Le lien d'invitation peut alors pointer vers un hôte injecté, ce que limite la liste de redirections de Supabase. Réservé aux administrateurs.
- **S-13 Formes de secrets non contraintes en base** : `code_acces`, `token_acces` et `token_planning_ics` n'ont aucun CHECK de longueur ni d'alphabet. Un client modifié peut écrire un code faible.
- **S-14 Envoi de facture vers une adresse libre** : `facturation-envoi/index.ts:96`, sans plafond d'envois. Un compte compromis peut s'en servir pour envoyer des e-mails depuis le domaine d'expédition.
- **S-15 Actions GitHub épinglées par tag (`@v4`, `@v2`) et non par SHA**, alors que le dépôt est public et que les jobs reçoivent des secrets de staging.

## Performance

### Élevée
- **P-1 Troncature silencieuse à 1 000 lignes** : `max_rows = 1000` (`supabase/config.toml:18`, `PGRST_DB_MAX_ROWS=1000` en CI et sur la cible Clever Cloud). `useAgenda` lit **toutes** les séances, triées par date **ascendante** et sans fenêtre (`src/hooks/useAgenda.ts:39-42`). Au-delà de 1 000 séances par praticien, et le renouvellement automatique des contrats en génère vite, ce sont les séances **les plus récentes et à venir** qui disparaissent de l'agenda, de la tournée et des statistiques, sans erreur. Même schéma pour `participations_cours_collectifs` (`useCoursCollectifs.ts:37`). Confiance : élevée sur le code, moyenne sur la valeur effective de `max_rows` en production (défaut Supabase : 1 000).

### Moyenne
- **P-2 Rechargements répétés** (A-1) : `participants` + `bilans(*)` + `programmes(*)` en entier à chaque montage d'un des 27 consommateurs. La charge est en O(n) sur tout le dossier pour afficher un écran.
- **P-3 `api/patient/me.ts`** : environ 6 allers-retours séquentiels après le `Promise.all` (lignes 198, 202, puis programmes V2, `seances_patient`, `exercices_realises`, et `allSpRes` ligne 290 qui lit **toutes** les `seances_patient` pour les compter). À regrouper en `Promise.all` et remplacer par un comptage agrégé (RPC ou `count`).
- **P-4 Cron `traiterRappelsSeance`** : N+1 (lecture de `rappels_envoyes` puis insertion, séance par séance, `api/cron/rappels.ts:288-305`). L'envoi précède l'insertion de dédoublonnage, donc deux exécutions concurrentes envoient deux fois. Les dates « aujourd'hui/demain » sont calculées en UTC (`rappels.ts:255-256, 317-318`) alors qu'un `dateParisCivile` existe.
- **P-5 PWA** : `globPatterns` précache tous les chunks JS (`vite.config.ts:51`), dont les trois bibliothèques PDF (`@react-pdf/renderer`, `jspdf`+`html2canvas`, `pdfmake`), et les patients sur mobile les téléchargent aussi.

### Faible
- **P-6 Tables de rate limit et de journaux en croissance continue** (S-8) : les index existent, mais le volume grandit sans borne.

## Points à transmettre à la phase 3
- Aucun test ne couvre la troncature (P-1), l'absence de révocation (S-1, S-2), `supprimer-planifiees`, `push-subscribe` ni `retour-seance`.
- La documentation de sécurité ne traite pas le flux ICS (S-3), et elle cite encore `api/organisation`.
