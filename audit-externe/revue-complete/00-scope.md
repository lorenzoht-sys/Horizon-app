# Périmètre de la revue

## Cible
Dépôt `/home/user/Horizon-app` (Horizon / Mouv'APA, package `mouvtrack`), commit `ac14828` (branche courante, copie de travail propre). Revue en lecture seule, sans exécution réseau ni installation.

## Fichiers
- `api/` : 12 fonctions serverless Vercel (admin, claude, cron/rappels, patient/{activite,me,push-subscribe,retour-seance,seance,session}, planning/ics, seances/supprimer-planifiees, structure/data) + `api/_lib/` (auth patient/structure/admin, rate-limit, notifications, facturation…)
- `supabase/functions/` : Edge Functions Deno (analyser-seance, facturation-envoi, facturation-pdf, facture-lien)
- `supabase/migrations/` : baseline + ~50 migrations (RLS, facturation)
- `src/` : ~490 fichiers front (pages, hooks, lib, composants)
- `e2e/`, `tests/`, `.github/workflows/`, `vercel.json`, `vite.config.ts`, `clevercloud/`, `scripts/`, `docs/`

## Drapeaux
- Security Focus : non (mais application de santé : sécurité traitée en priorité de fait)
- Performance Critical : non
- Strict Mode : non
- Framework : React 19 / Vite / TypeScript / Supabase / Vercel (auto-détecté)

## Phases
1. Qualité du code & architecture
2. Sécurité & performance
3. Tests & documentation
4. Bonnes pratiques & standards (dont CI/CD)
5. Rapport consolidé
