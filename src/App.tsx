import { ecrireCacheFeries } from './lib/reglagesFeries';
import { Suspense, useState, useEffect, useRef } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { supabase, typeLienAuth, erreurLienAuth } from './lib/supabase';
import { lireSession, ecouterSession, deconnecter } from './lib/auth';
import { codeAttendu } from './lib/auth/secondFacteur';
import { hydraterSettingsPraticien } from './lib/settingsPraticien';
import { setCurrentUserId, loadAllBrouillonsFromSupabase } from './hooks/useBrouillonBilan';
import { ecranALaDemande } from './lib/ecranALaDemande';
import { effacerTousEtatsSession } from './lib/etatSession';
import { useDeconnexionInactivite } from './hooks/useDeconnexionInactivite';
import { Toaster, toast } from 'sonner';
import LoginPage from './pages/LoginPage';
import ForgotPasswordPage from './pages/ForgotPasswordPage';
import CodeConnexionPage from './pages/CodeConnexionPage';
import PageAccesPatient from './pages/PageAccesPatient';
import ErrorBoundaryPatient from './components/patient/ErrorBoundaryPatient';
import { BandeauHorsLigne, NotificationMiseAJour } from './components/pwa/PWAComponents';

// Chaque public ne télécharge que son espace (2026-12-22) : voir src/pages/EspacePro.tsx.
const EspacePro          = ecranALaDemande(() => import('./pages/EspacePro'));
const EspacePatient      = ecranALaDemande(() => import('./pages/EspacePatient'));
const OnboardingPage     = ecranALaDemande(() => import('./pages/OnboardingPage'));
const PortailStructure   = ecranALaDemande(() => import('./pages/PortailStructure'));
const FactureLienPage    = ecranALaDemande(() => import('./pages/FactureLienPage'));
const PolitiqueConfidentialite = ecranALaDemande(() => import('./pages/PolitiqueConfidentialite'));
const MentionsLegales     = ecranALaDemande(() => import('./pages/MentionsLegales'));
const CGU                = ecranALaDemande(() => import('./pages/CGU'));
import ResetPasswordPage from './pages/ResetPasswordPage';

// Vérifie si le praticien connecté a déjà rempli son profil. Une lecture qui échoue ne dit rien de son profil : un
// praticien installé retombait sur l'accueil des nouveaux, qui réécrit ses réglages (24/12/2026).
async function needsOnboarding(userId: string): Promise<boolean> {
  try {
    const { data, error } = await supabase.from('praticiens').select('titre').eq('id', userId).maybeSingle();
    return !error && !data?.titre;
  } catch {
    return false;
  }
}

function EcranDeChargement() {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', background: 'var(--color-ink)' }}>
      <div style={{ textAlign: 'center' }}>
        <div style={{ fontSize: 32, marginBottom: 12 }}>🌊</div>
        <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--color-teal)', marginBottom: 8 }}>Horizon</div>
        <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.4)' }}>Chargement…</div>
      </div>
    </div>
  );
}

export default function App() {
  const [isLoggedIn, setIsLoggedIn]       = useState(false);
  const [authLoading, setAuthLoading]     = useState(true);
  const [showOnboarding, setShowOnboarding] = useState(false);
  // Double authentification : mot de passe accepté, code encore attendu (2027-01-04). `isLoggedIn` reste faux.
  const [codeRequis, setCodeRequis]       = useState(false);
  const codeRequisRef = useRef(false);
  function exigerCode(requis: boolean) {
    codeRequisRef.current = requis;
    setCodeRequis(requis);
  }

  // Verrou de récupération / invitation.
  //
  // Une session ouverte par un lien email EST une session valide : sans ce
  // verrou, le porteur du lien entrerait dans l'application sans avoir
  // jamais prouvé qu'il connaît le mot de passe. Tant qu'il est levé,
  // `isLoggedIn` reste faux et toute route renvoie vers /reset-password.
  //
  // Persisté dans localStorage, et pas seulement en mémoire : la session
  // Supabase, elle, survit à la fermeture de l'onglet. Sans trace durable,
  // il suffirait de fermer puis rouvrir l'application pour se retrouver
  // connecté sans être passé par la définition du mot de passe — le trou
  // exact que ce verrou existe pour fermer.
  //
  // `erreurLienAuth` prime sur tout : quand Supabase a REFUSÉ le lien, il
  // n'y a aucune session de récupération à protéger. Armer le verrou dans ce
  // cas enfermerait l'utilisateur sur une page dont il ne peut plus rien
  // faire, puisque toute autre route y renvoie.
  const [enRecuperation, setEnRecuperation] = useState(
    () => erreurLienAuth === null
      && (typeLienAuth !== null || localStorage.getItem('horizon_recuperation') === 'true'),
  );

  // Vrai une fois le mot de passe défini ET la session rétablie : sert
  // uniquement à quitter /reset-password. Voir la route plus bas.
  const [redefinitionTerminee, setRedefinitionTerminee] = useState(false);

  // L'abonnement onAuthStateChange est posé une seule fois (effet à deps
  // vides) : il capturerait `enRecuperation` à sa valeur du premier rendu
  // et ne la verrait jamais changer. Après définition du mot de passe, il
  // continuerait d'ignorer les SIGNED_IN suivants — une reconnexion
  // ultérieure ne mettrait plus l'état à jour. La ref, elle, reste à jour.
  const enRecuperationRef = useRef(enRecuperation);
  useEffect(() => { enRecuperationRef.current = enRecuperation; }, [enRecuperation]);

  // Persiste le drapeau dès l'ouverture du lien, sans attendre l'événement
  // PASSWORD_RECOVERY : entre le chargement et l'émission, un onglet fermé
  // laisserait une session valide sans trace du verrou.
  useEffect(() => {
    if (typeLienAuth !== null) {
      localStorage.setItem('horizon_recuperation', 'true');
      return;
    }
    // Lien refusé : on efface un éventuel drapeau resté d'une tentative
    // précédente abandonnée. Sinon le verrou survit au lien qui l'a créé.
    if (erreurLienAuth !== null) localStorage.removeItem('horizon_recuperation');
  }, []);

  // Remplit le cache `settings_praticien` des l'ouverture de session.
  //
  // Ce cache alimente TOUS les documents produits par l'application —
  // contrat, fiches bilan, rapport d'evolution — qui le lisent de facon
  // synchrone. Il n'etait ecrit que par la sauvegarde des reglages et la fin
  // de l'onboarding, donc absent sur tout autre appareil : le poste du
  // cabinet et le portable en visite, c'est-a-dire le quotidien. Le praticien
  // se retrouvait sans identite sur ses propres documents, et rien ne le lui
  // disait — visiter les Reglages ne suffisait meme pas, seul « Enregistrer »
  // ecrivait le cache.
  //
  // L'echec n'est plus silencieux. Le cache est efface a chaque connexion
  // (voir SIGNED_IN plus bas) : si l'hydratation ne le remplit pas, le
  // praticien travaille avec des reglages vides — contrat bloque, documents
  // sans identite — et rien ne lui disait pourquoi. Seule la panne se
  // signale ; l'absence de fiche est l'etat normal d'avant onboarding, et
  // l'onboarding s'en charge deja.
  useEffect(() => {
    if (!isLoggedIn) return;
    void (async () => {
      const resultat = await hydraterSettingsPraticien();
      if (resultat.ok) return;
      if (resultat.echec !== 'erreur') {
        console.info('[App] Hydratation des reglages non effectuee :', resultat.echec);
        return;
      }
      console.error('[App] Hydratation des reglages en echec :', resultat.message);
      toast.error(
        "Vos réglages n'ont pas pu être chargés. Vos documents sortiraient sans votre identité — rechargez la page avant d'en générer un.",
        { duration: 10000 },
      );
    })();
  }, [isLoggedIn]);

  useEffect(() => {
    // Timeout de sécurité : si Supabase ne répond pas dans les 5 s → on débloque quand même
    const safetyTimer = setTimeout(() => {
      console.warn('[App] getSession timeout — déblocage forcé');
      setAuthLoading(false);
    }, 5000);

    const checkSession = async () => {
      try {
        const session = await Promise.race([
          lireSession(),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('timeout')), 4500)
          ),
        ]);
        // Course volontairement tranchée ici : `getSession()` renvoie la
        // session de récupération comme n'importe quelle autre, et
        // arriverait à la connecter avant même que l'événement
        // PASSWORD_RECOVERY soit émis. Le relevé du fragment fait au
        // chargement (typeLienAuth) est la seule source fiable.
        // Code encore attendu : vaut aussi pour un lien « mot de passe oublié », que Supabase refuserait d'appliquer.
        if (session && codeAttendu(session)) {
          exigerCode(true);
        } else if (session && !enRecuperationRef.current) {
          setCurrentUserId(session.user.id);
          // Restaurer les brouillons cloud dans localStorage (cross-device / après expiration)
          void loadAllBrouillonsFromSupabase(session.user.id);
          setIsLoggedIn(true);
          needsOnboarding(session.user.id).then(setShowOnboarding);
        }
      } catch (err) {
        console.error('[App] getSession failed:', err);
        // Pas de session connue → on reste sur /login
      } finally {
        clearTimeout(safetyTimer);
        setAuthLoading(false);
      }
    };

    void checkSession();

    // Écoute des changements d'auth (callback synchrone pour éviter les races)
    const seDesabonner = ecouterSession((event, session) => {
      // Pour un lien de récupération ou d'invitation, auth-js n'émet QUE
      // PASSWORD_RECOVERY, jamais SIGNED_IN (GoTrueClient : `redirectType
      // === 'recovery' ? 'PASSWORD_RECOVERY' : 'SIGNED_IN'`). Ne traiter que
      // SIGNED_IN laissait donc l'utilisateur sur la page de connexion, avec
      // une session pourtant ouverte.
      if (event === 'PASSWORD_RECOVERY') {
        localStorage.setItem('horizon_recuperation', 'true');
        setEnRecuperation(true);
        setIsLoggedIn(false);
        exigerCode(session !== null && codeAttendu(session));
        return;
      }
      // Code accepté à la connexion : la session devient complète. Hors de cet écran (activation dans les Paramètres),
      // le praticien est déjà connecté et cet événement ne change rien.
      const codeAccepte = event === 'MFA_CHALLENGE_VERIFIED' && codeRequisRef.current;
      if (codeAccepte) exigerCode(false);
      if (event === 'SIGNED_OUT') exigerCode(false);
      // Le mot de passe seul, quel que soit l'événement : connexion, retour sur l'onglet, ou renouvellement du jeton après
      // le retrait d'un des deux téléphones. Testé avant le verrou de récupération, qui sort sans rien regarder.
      if (session && codeAttendu(session)) {
        exigerCode(true);
        setIsLoggedIn(false);
        return;
      }

      // Pendant le verrou, une session qui s'ouvre ne doit pas connecter :
      // c'est la session de récupération elle-même.
      if (enRecuperationRef.current) return;

      if ((event === 'SIGNED_IN' || codeAccepte) && session) {
        setCurrentUserId(session.user.id);
        // Restaurer les brouillons cloud dans localStorage (après logout ou changement d'appareil)
        void loadAllBrouillonsFromSupabase(session.user.id);
        localStorage.removeItem('settings_praticien');
        ecrireCacheFeries(null);
        setIsLoggedIn(true);
        needsOnboarding(session.user.id).then(setShowOnboarding);
      } else if (event === 'SIGNED_OUT') {
        // Ne pas effacer les brouillons ici — ils sont isolés par userId et
        // survivent à une expiration de session pour être repris à la reconnexion.
        // Le travail en cours de l'onglet (sessionStorage), lui, est effacé :
        // il ne doit pas rester à l'écran de la personne suivante.
        effacerTousEtatsSession();
        setCurrentUserId(null);
        localStorage.removeItem('settings_praticien');
        ecrireCacheFeries(null);
        setIsLoggedIn(false);
        setShowOnboarding(false);
      }
    });

    return seDesabonner;
  }, []);

  // Appelé par LoginPage après une connexion réussie.
  function handleLogin() {
    if (!codeRequisRef.current) setIsLoggedIn(true);
  }

  /**
   * Abandon de l'écran du code : cet appareil seulement. Session fermée PUIS verrou de récupération levé, et page
   * rechargée : le type du lien « mot de passe oublié » est lu une fois au chargement (supabase.ts).
   */
  async function abandonnerCode() {
    try { await deconnecter({ scope: 'local' }); } finally {
      localStorage.removeItem('horizon_recuperation');
      window.location.assign('/login');
    }
  }

  function handleLogout() {
    // Ne pas effacer les brouillons : ils sont isolés par userId (brouillon_bilan_{userId}_*)
    // et seront restaurés depuis Supabase à la prochaine connexion.
    effacerTousEtatsSession();
    void deconnecter();
    setIsLoggedIn(false);
    setShowOnboarding(false);
  }

  // Session praticien fermée après une heure sans interaction.
  // Portée « local » : seul cet appareil est déconnecté. La portée par défaut
  // révoquerait aussi la session du téléphone que le praticien utilise ailleurs.
  function deconnecterPourInactivite() {
    effacerTousEtatsSession();
    void deconnecter({ scope: 'local' });
    setIsLoggedIn(false);
    setShowOnboarding(false);
  }
  useDeconnexionInactivite(
    authLoading ? 'inconnu' : isLoggedIn ? 'connecte' : 'deconnecte',
    deconnecterPourInactivite,
  );

  if (authLoading) return <EcranDeChargement />;

  return (
    <BrowserRouter>
      <BandeauHorsLigne />
      <NotificationMiseAJour />
      <Toaster
        position="bottom-right"
        toastOptions={{
          style: {
            background: '#1C2B24',
            border: '0.5px solid rgba(43,184,154,0.25)',
            color: '#fff',
            fontFamily: 'Plus Jakarta Sans, sans-serif',
            fontSize: '13px',
            borderRadius: '12px',
            boxShadow: '0 4px 24px rgba(0,0,0,0.18)',
          },
        }}
        richColors
      />
      <Routes>
        {/* Pages d'authentification */}
        <Route path="/login" element={
          isLoggedIn ? <Navigate to="/" replace />
            : codeRequis ? <CodeConnexionPage onDeconnexion={() => { void abandonnerCode(); }} />
            : <LoginPage onLogin={handleLogin} />
        } />
        {/* Inscription autonome RETIRÉE le 2026-08-29 (étape 4).
            Cette route était publique : n'importe qui pouvait se créer un
            compte praticien, ce qui vidait de son sens le contrôle des
            comptes par un admin. Un compte inconnu avait d'ailleurs été
            trouvé en production.
            Ne pas remettre cette route en l'état. RegisterPage.tsx, gardée
            pour devenir la page « définir mon mot de passe » de l'invitation,
            a été supprimée le 2026-11-27 : écrite pour supabase.auth.signUp,
            elle n'aurait pas survécu au passage à Better Auth (migration HDS),
            et l'historique git la conserve. */}
        <Route path="/forgot-password" element={
          isLoggedIn ? <Navigate to="/" replace /> : <ForgotPasswordPage />
        } />

        {/* Pages légales — publiques, sans auth */}
        <Route path="/politique-confidentialite" element={
          <Suspense fallback={null}><PolitiqueConfidentialite /></Suspense>
        } />
        <Route path="/mentions-legales" element={
          <Suspense fallback={null}><MentionsLegales /></Suspense>
        } />
        <Route path="/cgu" element={
          <Suspense fallback={null}><CGU /></Suspense>
        } />

        {/* Définition du mot de passe (lien `recovery` ou `invite`).
            Déclarée AVANT le catch-all `path="*"`, sinon celui-ci l'avale et
            renvoie vers /login — c'est exactement ce qui se passait avant
            que cette route existe. Hors zone protégée : l'utilisateur n'est
            volontairement PAS considéré comme connecté à ce stade. */}
        <Route path="/reset-password" element={
          redefinitionTerminee ? (
            // Le mot de passe est défini ET la session est rétablie : on quitte.
            // Sans cette sortie, l'URL restait /reset-password et la route
            // réaffichait le formulaire, bouton réarmé, sans rien qui signale
            // le succès — d'où l'impression d'un clic sans effet, puis un
            // second clic refusé en 422 (`same_password`).
            <Navigate to="/" replace />
          ) : codeRequis ? (
            // Mot de passe oublié sur un compte en double authentification : Supabase exige le code d'abord.
            <CodeConnexionPage onDeconnexion={() => { void abandonnerCode(); }} />
          ) : (typeLienAuth !== null || erreurLienAuth !== null || enRecuperation) ? (
            <ResetPasswordPage
              typeLien={typeLienAuth}
              erreurLien={erreurLienAuth}
              onMotDePasseDefini={async () => {
                // Le mot de passe est défini : le verrou tombe, et la session
                // déjà ouverte devient une session ordinaire.
                localStorage.removeItem('horizon_recuperation');
                setEnRecuperation(false);

                // L'ordre compte. On ne bascule `redefinitionTerminee` qu'une
                // fois `isLoggedIn` et `showOnboarding` établis : plus tôt, le
                // catch-all verrait `isLoggedIn` encore faux et renverrait sur
                // /login — un aller-retour visible juste après un succès.
                const session = await lireSession();
                if (session) {
                  setCurrentUserId(session.user.id);
                  setShowOnboarding(await needsOnboarding(session.user.id));
                  setIsLoggedIn(true);
                }
                // Si la session a disparu entre-temps, le catch-all enverra
                // sur /login : le praticien se connectera avec son nouveau
                // mot de passe. C'est le bon mode d'échec.
                setRedefinitionTerminee(true);
              }}
            />
          ) : (
            // Ni lien, ni verrou en cours : personne n'a de mot de passe à
            // définir ici. C'est cette garde qui manquait — sans elle, la
            // route servait le formulaire à quiconque tapait l'URL, et le
            // formulaire fantôme obtenu au bout d'un lien mort a été pris
            // pour la preuve d'un lien réutilisable.
            <Navigate to="/login" replace />
          )
        } />

        {/* Vue client : pas de sidebar */}

        {/* Espace patient — public, sans auth praticien.
            Chaque écran porte SA PROPRE frontière d'erreur, pas une seule
            partagée : une frontière est consommée quand elle attrape, et une
            frontière commune aux deux routes resterait en état d'erreur après
            une navigation de l'une vers l'autre. Deux instances distinctes se
            réinitialisent indépendamment. */}
        <Route path="/patient" element={
          <ErrorBoundaryPatient><PageAccesPatient /></ErrorBoundaryPatient>
        } />
        <Route path="/patient/:id" element={
          <ErrorBoundaryPatient><Suspense fallback={<EcranDeChargement />}><EspacePatient /></Suspense></ErrorBoundaryPatient>
        } />

        {/* Portail structure — public, sans auth praticien */}
        <Route path="/structure/:token" element={
          <Suspense fallback={null}><PortailStructure /></Suspense>
        } />
        <Route path="/structure/:token/patient/:patientId" element={
          <Suspense fallback={null}><PortailStructure /></Suspense>
        } />

        {/* Lien personnel d'une facture envoyée par e-mail — public, sans compte (2026-12-03) */}
        <Route path="/facture/:jeton" element={
          <Suspense fallback={null}><FactureLienPage /></Suspense>
        } />

        {/* Onboarding — route protégée, uniquement si titre non encore renseigné */}
        <Route path="/onboarding" element={
          !isLoggedIn
            ? <Navigate to="/login" replace />
            : !showOnboarding
              ? <Navigate to="/" replace />
              : <Suspense fallback={<EcranDeChargement />}><OnboardingPage onComplete={() => setShowOnboarding(false)} /></Suspense>
        } />

        {/* Interface pro — protégée */}
        <Route
          path="*"
          element={
            // Le verrou passe avant tout le reste : tant que le mot de passe
            // n'est pas redéfini, aucune autre page n'est atteignable, y
            // compris en tapant une URL à la main.
            enRecuperation ? (
              <Navigate to="/reset-password" replace />
            ) : isLoggedIn ? (
              showOnboarding ? (
                <Navigate to="/onboarding" replace />
              ) : (
                <Suspense fallback={<EcranDeChargement />}><EspacePro onLogout={handleLogout} /></Suspense>
              )
            ) : (
              <Navigate to="/login" replace />
            )
          }
        />
      </Routes>
    </BrowserRouter>
  );
}
