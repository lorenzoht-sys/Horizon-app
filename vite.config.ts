import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  define: {
    global: 'globalThis',
    // VERCEL_ENV est une variable système fournie par Vercel au build ('production' /
    // 'preview' / absente en dev local) — jamais préfixée VITE_, donc invisible au bundle
    // client par défaut. Réinjectée explicitement pour src/lib/config.ts (getAppHost/
    // getAppOrigin) : seule la PRODUCTION réelle doit ignorer window.location pour les
    // artefacts longue durée (QR code patient…) — Preview doit rester testable comme
    // n'importe quel autre déploiement. Voir src/lib/config.ts pour le détail.
    'import.meta.env.VITE_VERCEL_ENV': JSON.stringify(process.env.VERCEL_ENV ?? ''),
  },
  optimizeDeps: {
    include: ['buffer'],
  },
  build: {
    rollupOptions: {
      output: {
        // Les fichiers contenant une bibliothèque d'export ou d'import portent le préfixe « lourd- » :
        // globIgnores (ci-dessous) les exclut du téléchargement à l'installation.
        chunkFileNames: ({ moduleIds }) =>
          moduleIds.some(id => /node_modules\/(pdfmake|@react-pdf|pdf-lib|xlsx)\//.test(id))
            ? 'assets/lourd-[name]-[hash].js'
            : 'assets/[name]-[hash].js',
      },
    },
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon-horizon.png.png', 'favicon.ico'],

      manifest: {
        // « Horizon » partout (25/11/2026) : l'ancien nom (« Mouv'APA Suivis »,
        // nom court « MouvAPA ») s'affichait sous l'icône des praticiens qui
        // avaient ajouté l'application à leur écran d'accueil sur Android.
        // iOS lit apple-mobile-web-app-title (index.html), pas ce manifeste.
        name: 'Horizon',
        short_name: 'Horizon',
        description: "Suivi patient en Activité Physique Adaptée",
        // Explicites (pas les défauts du plugin) : ce manifeste est celui du
        // praticien, distinct de public/manifest-patient.webmanifest
        // (start_url "/patient") — voir le commentaire dans index.html.
        start_url: '/',
        scope: '/',
        theme_color: '#032c28',
        background_color: '#ffffff',
        display: 'standalone',
        orientation: 'portrait',
        icons: [
          { src: '/icon-horizon.png.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-horizon.png.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-horizon.png.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },

      workbox: {
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        // Fragment chargé seulement avec VITE_AUTH_FOURNISSEUR=keycloak (src/lib/auth/keycloak.ts,
        // 2026-12-14). Interrupteur éteint, le précacher ferait télécharger ~67 Ko inutiles à
        // chaque praticien et patient ; allumé, il est chargé à la demande à la connexion.
        //
        // Même principe pour les bibliothèques d'export PDF, d'import Excel et de lecture de PDF
        // (2026-12-22) : plus de la moitié du poids, téléchargée à l'installation par chaque
        // bénéficiaire qui n'exporte jamais rien. Elles se chargent au premier usage, puis restent
        // en cache (runtimeCaching ci-dessous), donc disponibles hors ligne ensuite.
        globIgnores: [
          '**/oidc-client-ts-*.js',
          '**/lourd-*.js',
        ],
        runtimeCaching: [{
          urlPattern: ({ url, sameOrigin }) => sameOrigin && /^\/assets\/.+\.js$/.test(url.pathname),
          handler: 'CacheFirst',
          options: {
            cacheName: 'bibliotheques-a-la-demande',
            expiration: { maxEntries: 20, maxAgeSeconds: 60 * 24 * 60 * 60 },
            plugins: [{
              // Un fichier disparu après une mise en ligne reçoit index.html (réécriture Vercel) :
              // ne jamais garder cette page à la place d'un script.
              cacheWillUpdate: async ({ response }) =>
                response.status === 200 && (response.headers.get('content-type') ?? '').includes('javascript') ? response : null,
            }],
          },
        }],
        // Hors de Vercel, les liens de téléchargement des factures sont servis par notre propre adresse
        // (clevercloud/serveur/relais.mjs, 2026-12-30). Sans cette exception, l'application installée répondrait par sa
        // page d'accueil au lieu du PDF. Sans effet sur Vercel, où ces liens visent Supabase.
        // Même raison pour /auth/ : c'est l'adresse des liens d'invitation et de mot de passe oublié (2027-01-01).
        navigateFallbackDenylist: [/^\/(storage|functions|rest|api|auth)\//],
        // Ajoute la gestion des notifications push (rappels-patients) au
        // service worker généré, sans toucher à la stratégie de cache
        // existante — voir public/push-sw.js.
        importScripts: ['push-sw.js'],
      },
    }),
  ],
})
