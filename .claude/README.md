# Configuration Claude Code de Horizon

Mise en place le 2026-12-09, après l'audit externe de décembre 2026. Ce dossier sert à faire travailler des agents sur le code **sans risque pour la production**.

## Ce qu'il contient

| Élément | Rôle |
| --- | --- |
| `settings.json` | Active les workflows et trois plugins (`claude-security`, `comprehensive-review`, `code-refactoring`), autorise les commandes de vérification courantes et branche le garde-fou. |
| `hooks/garde-fou.mjs` | Exécuté avant chaque commande ou écriture de fichier. Il refuse : l'API Supabase et les commandes Supabase qui touchent un projet hébergé, `psql`, les pushs vers `main` ou forcés, les fusions de PR, les déploiements Vercel, la modification d'une migration existante et l'écriture de fichiers `.env`. |
| `scripts/verifier.sh` | Ce que lance la CI (build, typecheck `api/` et `e2e/`, tests unitaires), plus le front en mode `strict` et le cliquet lint. Tout agent le lance avant de rendre son travail. Il vérifie l'arbre git du dossier **courant** (affiché en tête) : depuis un worktree, il vérifie ce worktree, quel que soit l'endroit où se trouve le script. |
| `scripts/lint-cliquet.mjs` et `qualite/lint-reference.json` | Fige les 213 erreurs ESLint du 2026-12-09, fichier par fichier et règle par règle. Toute hausse fait échouer la vérification ; une baisse se consigne avec `--resserrer`. Lint et référence de l'arbre git courant ; si cet arbre n'a pas de référence, celle à côté du script sert (signalé, et `--resserrer` refusé). |
| `agents/` | `nettoyeur`, `refactoriseur`, `testeur`, `redacteur-migration` (implémentation) ; `relecteur`, `gardien-securite` (contrôle, lecture seule). |
| `skills/chantier/` | `/chantier <lot>` : exécute un lot du backlog de bout en bout (implémentation isolée, vérification, relecture, revue sécurité), pousse une branche et s'arrête avant toute fusion. |
| `chantiers/BACKLOG.md` | Les lots de nettoyage et de fiabilisation, ordonnés. |

## Utilisation

```text
/chantier            propose le prochain lot
/chantier Q-01       exécute le lot Q-01
```

La fusion sur `main` (= production) et l'application des migrations restent des décisions humaines, après `CHECKLIST_RELEASE.md`.

## Référence de départ (2026-12-09, révision `ac14828`)

- **Build, typecheck `api/` et `e2e/`** : OK.
- **Tests unitaires** : 1 558 tests, 119 fichiers, tous au vert.
- **Front en mode `strict`** : 0 erreur, mais l'option n'est pas encore activée dans `tsconfig.app.json`.
- **ESLint** : 213 erreurs, dont 155 `no-explicit-any`, 35 `set-state-in-effect` et 22 `only-export-components`.
