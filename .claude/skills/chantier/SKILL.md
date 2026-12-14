---
name: chantier
description: Exécute UN lot du backlog de nettoyage et de fiabilisation de Horizon (.claude/chantiers/BACKLOG.md) avec les agents du projet — implémentation isolée sur sa propre branche, vérification mécanique, relecture indépendante, revue sécurité si besoin — et s'arrête avant toute fusion. Usage : /chantier <identifiant du lot>, ou /chantier sans argument pour proposer le prochain lot.
---

# Chantier : un lot, de bout en bout, sans rien fusionner

Tu orchestres les agents du projet (`.claude/agents/`) pour exécuter **un seul lot** du backlog. Tu ne codes pas toi-même. Tu choisis l'agent, tu lui donnes un périmètre exact, tu fais vérifier son travail par d'autres, puis tu rends compte à l'utilisateur.

## 1. Choisir le lot

- Lis `.claude/chantiers/BACKLOG.md`. Si l'utilisateur a donné un identifiant, prends ce lot. Sinon, propose le premier lot « à faire » dont les dépendances sont terminées et **attends son accord** avant de lancer quoi que ce soit.
- Vérifie que le lot a un périmètre (liste de fichiers), un type (sans changement de comportement, structure, tests ou migration), un critère de fin et ses changements visibles. S'il en manque, complète-le avec l'utilisateur avant de commencer.
- Lis le code réel du périmètre : le backlog peut être périmé (règle de `CLAUDE.md`). S'il ne correspond plus, dis-le et propose une mise à jour du lot.

## 2. Préparer la branche

- Pars de `main` à jour : `git fetch origin main`.
- Crée une branche dédiée `claude/<identifiant-du-lot>` et travaille dans un worktree isolé : passe `isolation: "worktree"` à l'agent qui implémente. Un lot correspond à une branche et à une future PR.

## 3. Implémenter

Selon le type du lot, lance un seul agent, avec dans son prompt : l'identifiant, le périmètre exact, le critère de fin et la mention « changements visibles attendus : … ».

- **Sans changement de comportement** : agent `nettoyeur`.
- **Structure** : d'abord `testeur` si le filet de tests manque, puis `refactoriseur`.
- **Tests seuls** : `testeur`.
- **Migration** : `redacteur-migration`.

## 4. Vérifier, indépendamment de l'agent

1. Lance toi-même `bash .claude/scripts/verifier.sh` **depuis le worktree du lot** (ou un checkout de sa branche) : le script vérifie l'arbre git du dossier courant, qu'il affiche en tête ; lancé depuis le checkout principal, il vérifierait le checkout principal, pas la branche. En cas d'échec, renvoie le résultat à l'agent (une seule reprise). S'il échoue encore, arrête-toi et rends compte.
2. Lance l'agent `relecteur` sur `main...<branche>`.
3. Si le diff touche `api/`, `supabase/`, `src/lib/acces/`, `src/lib/session.ts` ou un contrôle d'accès, lance aussi `gardien-securite`.
4. Si le relecteur rend `REFUSÉ` ou le gardien `BLOQUANT`, renvoie les points bloquants à l'agent d'implémentation (au plus deux allers-retours), puis refais toute l'étape 4. Au-delà, arrête et rends compte.

## 5. Rendre compte, sans fusionner

- Pousse la branche (`git push -u origin claude/<lot>`), jamais `main`. N'ouvre une PR que si l'utilisateur l'a demandé.
- Mets à jour le statut du lot dans `.claude/chantiers/BACKLOG.md` (« en revue », branche, date).
- Rapport à l'utilisateur, en français :
  - ce qui a été fait ;
  - le résultat de `verifier.sh` ;
  - le verdict du relecteur (et du gardien, s'il a été lancé) ;
  - les risques restants ;
  - **« Changements visibles côté desktop : … »** et **« côté mobile : … »**, dans une section séparée, jamais glissés en passant (`CLAUDE.md`).
- Rappelle que la CI de la PR (Preview Vercel) fait foi pour l'e2e, et que la fusion sur `main` part en **production** : elle revient à l'utilisateur, après `CHECKLIST_RELEASE.md`.

## Interdits absolus

Ne fusionne rien, ne pousse rien sur `main`, n'applique aucune migration, ne fais aucun appel à Supabase (staging ou production) et ne lance pas plusieurs lots en parallèle sur les mêmes fichiers. Le garde-fou `.claude/hooks/garde-fou.mjs` bloque une partie de ces actions : un refus de sa part se signale à l'utilisateur, il ne se contourne pas.
