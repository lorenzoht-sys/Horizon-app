// Écrans de connexion des praticiens quand le fournisseur est Keycloak
// (2026-12-14, migration HDS ; VITE_AUTH_FOURNISSEUR=keycloak, éteint par
// défaut). Interrupteur éteint, aucun de ces écrans n'est rendu : LoginPage,
// ForgotPasswordPage et ResetPasswordPage gardent leur formulaire Supabase.
//
// ── Pourquoi des écrans aussi simples ────────────────────────────────────
// Avec Keycloak, l'application ne voit plus aucun mot de passe : la saisie,
// l'oubli, l'invitation (e-mail « Update Password » envoyé par Keycloak) et le
// changement se font sur les pages de Keycloak. Il ne reste ici qu'à y envoyer
// le praticien.
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import AuthLeftPanel from '../../components/layout/AuthLeftPanel';
import LegalFooterLinks from '../../components/legal/LegalFooterLinks';
import { connecterKeycloak, pagesCompteKeycloak } from '../../lib/auth/keycloak';
import '../LoginPage.css';

function Cadre({ titre, texte, children }: { titre: string; texte: string; children: ReactNode }) {
  return (
    <div style={{ minHeight: '100vh', background: '#edf1ee', fontFamily: "'Plus Jakarta Sans', sans-serif" }}>
      <div className="login-grid" style={{
        maxWidth: 1440, margin: '0 auto', display: 'grid',
        gridTemplateColumns: '1fr 500px', minHeight: '100vh',
      }}>
        <AuthLeftPanel />
        <div className="login-right-panel" style={{
          display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
          padding: '32px 48px 32px 16px',
        }}>
          <div style={{
            width: '100%', background: '#ffffff', borderRadius: 24, padding: '36px 36px 30px',
            boxShadow: '0 24px 72px rgba(15,46,42,0.13), 0 4px 16px rgba(15,46,42,0.06)',
          }}>
            <h2 style={{ fontSize: 28, fontWeight: 800, color: '#0f2e2a', letterSpacing: '-0.8px', lineHeight: 1.1, marginBottom: 6 }}>
              {titre}
            </h2>
            <p style={{ fontSize: 14.5, color: '#94a3b8', marginBottom: 28 }}>{texte}</p>
            {children}
          </div>
          <LegalFooterLinks style={{ marginTop: 20 }} />
        </div>
      </div>
    </div>
  );
}

export function ConnexionKeycloak() {
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState('');

  const seConnecter = async () => {
    setErreur('');
    setEnCours(true);
    try {
      await connecterKeycloak();
    } catch {
      setErreur('Le service de connexion ne répond pas. Réessayez dans un instant.');
      setEnCours(false);
    }
  };

  return (
    <Cadre titre="Bon retour 👋" texte="Accédez à votre espace professionnel.">
      {erreur && (
        <div role="alert" style={{
          background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 10,
          padding: '10px 14px', fontSize: 13, color: '#DC2626', marginBottom: 16,
        }}>
          {erreur}
        </div>
      )}
      <button type="button" className="login-btn" disabled={enCours} onClick={() => { void seConnecter(); }}>
        {enCours ? 'Redirection…' : 'Se connecter'}
      </button>
      <div style={{ marginTop: 16, textAlign: 'center' }}>
        <Link to="/forgot-password" style={{ fontSize: 13, color: '#0d9488', fontWeight: 600, textDecoration: 'none' }}>
          Mot de passe oublié ?
        </Link>
      </div>
    </Cadre>
  );
}

/**
 * « Mot de passe oublié » et « définir mon mot de passe » : un lien vers la
 * page correspondante de Keycloak.
 */
export function MotDePasseKeycloak({ page }: { page: 'oubli' | 'compte' }) {
  const pages = pagesCompteKeycloak();
  const oubli = page === 'oubli';
  return (
    <Cadre
      titre={oubli ? 'Mot de passe oublié ?' : 'Votre mot de passe'}
      texte={oubli
        ? 'La réinitialisation se fait sur la page sécurisée de connexion : vous y recevrez un lien par e-mail.'
        : 'Votre mot de passe se définit et se change depuis votre compte, sur la page sécurisée de connexion.'}
    >
      <a className="login-btn" href={oubli ? pages.motDePasseOublie : pages.compte} style={{ textDecoration: 'none' }}>
        {oubli ? 'Réinitialiser mon mot de passe' : 'Ouvrir mon compte'}
      </a>
      <div style={{ marginTop: 16, textAlign: 'center' }}>
        <Link to="/login" style={{ fontSize: 13, color: '#0d9488', fontWeight: 600, textDecoration: 'none' }}>
          Retour à la connexion
        </Link>
      </div>
    </Cadre>
  );
}
