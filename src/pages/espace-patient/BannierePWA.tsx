import { useState, useEffect } from 'react';
import { estInstalleeSurEcranAccueil } from '../../lib/push';
import { C } from './communs';

// ── Bannière PWA ──────────────────────────────────────────────────────────────

export function BannierePWA() {
  const [visible, setVisible] = useState(() => {
    return !sessionStorage.getItem('pwa_dismissed');
  });
  const [prompt, setPrompt] = useState<{ prompt: () => void; userChoice: Promise<{ outcome: string }> } | null>(null);
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !(window as Window & { MSStream?: unknown }).MSStream;

  useEffect(() => {
    const onP = (e: Event) => {
      e.preventDefault();
      setPrompt(e as unknown as { prompt: () => void; userChoice: Promise<{ outcome: string }> });
    };
    window.addEventListener('beforeinstallprompt', onP);
    return () => window.removeEventListener('beforeinstallprompt', onP);
  }, []);

  // Déjà installée, ou aucun moyen de l'installer d'ici : la carte n'aurait rien à proposer.
  if (!visible || estInstalleeSurEcranAccueil() || (!isIOS && !prompt)) return null;

  return (
    <div style={{
      margin: 0,
      background: 'white',
      border: `1px solid ${C.border}`,
      borderRadius: 14,
      padding: '14px 16px',
      position: 'relative',
    }}>
      <button onClick={() => { setVisible(false); sessionStorage.setItem('pwa_dismissed', '1'); }}
        style={{ position: 'absolute', top: 2, right: 2, background: 'none', border: 'none', fontSize: 20, color: C.muted, cursor: 'pointer', width: 44, height: 44 }} aria-label="Fermer">×</button>
      <div style={{ fontSize: 14, fontWeight: 700, color: C.dark, marginBottom: 4 }}>
        📱 Installer l'app sur votre téléphone
      </div>
      <div style={{ fontSize: 13, color: C.muted, lineHeight: 1.5, marginBottom: 10 }}>
        Votre espace s'ouvre alors comme une application, sans retaper votre code.
      </div>
      {isIOS && (
        <div style={{ fontSize: 13, color: C.text, lineHeight: 1.7, background: C.bg, borderRadius: 8, padding: '10px 12px' }}>
          Sur iPhone → <strong>□↑</strong> puis <strong>"Sur l'écran d'accueil"</strong>
        </div>
      )}
      {!isIOS && prompt && (
        <button onClick={async () => {
          prompt.prompt();
          const r = await prompt.userChoice;
          if (r.outcome === 'accepted') { setVisible(false); sessionStorage.setItem('pwa_dismissed', '1'); }
          setPrompt(null);
        }} style={{ width: '100%', padding: '11px', background: C.action, color: 'white', border: 'none', borderRadius: 10, fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>
          Installer l'app
        </button>
      )}
    </div>
  );
}
