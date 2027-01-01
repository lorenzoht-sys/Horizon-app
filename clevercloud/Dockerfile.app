# Application Horizon pour Clever Cloud (ORGA_HDS) : front statique + routes api/
# dans un seul conteneur, servi par clevercloud/serveur/serveur.mjs.
# Sur Clever Cloud : CC_DOCKERFILE=clevercloud/Dockerfile.app (contexte = racine du dépôt).
#
# Image figée (jamais de tag latest). Avant la mise en service, remplacer le tag
# par son empreinte (node:22.18.0-alpine@sha256:…) relevée avec `docker pull`.
# Node >= 22.18 est requis : le serveur lit directement le TypeScript des Edge
# Functions (retrait des types natif, voir clevercloud/serveur/compatDeno.mjs).

# ── Étape 1 : build ───────────────────────────────────────────────────────────
FROM node:22.18.0-alpine AS build
WORKDIR /app

# Variables du front : lues par Vite AU BUILD, donc à fournir comme arguments
# de build (sur Clever Cloud, les variables de l'application déclarées en ARG
# sont transmises au build ; à vérifier sur la plateforme). Aucune n'est secrète.
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_ANON_KEY
ARG VITE_APP_URL
ARG VITE_VAPID_PUBLIC_KEY
ARG VITE_SENTRY_DSN
ARG VITE_VERCEL_ENV
# Fournisseur de connexion des praticiens (src/lib/auth/configAuth.ts). Absents
# de cette liste jusqu'au 2026-12-22 : Docker ignore un argument non déclaré,
# l'image serait donc restée sur Supabase Auth sans prévenir. Vides : Supabase.
ARG VITE_AUTH_FOURNISSEUR
ARG VITE_KEYCLOAK_URL
ARG VITE_KEYCLOAK_REALM
ARG VITE_KEYCLOAK_CLIENT_ID

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .
# `npm prune --omit=dev` ne garde que les `dependencies` de package.json, c'est-à-
# dire ce que le serveur charge (≈ 150 Mo) ; les bibliothèques du front sont en
# devDependencies, déjà empaquetées par Vite dans dist/. Vérifié en CI par
# clevercloud/scripts/verifier-dependances.mjs (job serveur-clevercloud).
RUN npm run build \
 && npx tsc -p clevercloud/tsconfig.api-build.json \
 && npm prune --omit=dev

# ── Connexion et données ──────────────────────────────────────────────────────
# Les deux logiciels libres que fait tourner Supabase, pris dans leurs images officielles et lancés dans l'application
# (clevercloud/serveur/moteurs.mjs). Sans MOTEURS_INTERNES=1, ils restent éteints. Versions figées : en changer, c'est
# rejouer le job `connexion-cible` de la CI.
FROM supabase/gotrue:v2.201.0 AS connexion
FROM postgrest/postgrest:v12.2.3 AS donnees

# ── Étape 2 : exécution ───────────────────────────────────────────────────────
FROM node:22.18.0-alpine
WORKDIR /app
ENV NODE_ENV=production
# Le serveur lit vercel.json (en-têtes de sécurité) : une seule source de vérité.
COPY --from=build /app/package.json /app/vercel.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/dist-api ./dist-api
COPY --from=build /app/clevercloud/serveur ./clevercloud/serveur
COPY --from=build /app/clevercloud/courriels ./clevercloud/courriels
COPY --from=connexion /usr/local/bin/auth /usr/local/bin/auth
COPY --from=donnees /bin/postgrest /usr/local/bin/postgrest
# Edge Functions : exécutées telles quelles par le serveur (/functions/v1/<nom>).
COPY --from=build /app/supabase/functions ./supabase/functions
# Aucune écriture disque à l'exécution (instances immuables) : utilisateur non root.
USER node
EXPOSE 8080
CMD ["node", "clevercloud/serveur/serveur.mjs"]
