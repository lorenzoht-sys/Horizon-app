import { CheckCircle2 } from 'lucide-react';
import { BoutonInstallerApp } from '../../components/pwa/PWAComponents';
import { estInstalleeSurEcranAccueil, estIOS } from '../../lib/push';
import { Section } from './communs';

/** « Mode hors ligne : actif » et « Connexion : en ligne » ne se réglaient pas : retirés le 23/12/2026. */
export function SectionInstallation() {
  if (estInstalleeSurEcranAccueil()) {
    return (
      <Section titre="Horizon sur cet appareil">
        <p className="m-0 flex items-center gap-2 text-sm text-[#147A64]"><CheckCircle2 size={16} aria-hidden="true" /> Horizon est installé.</p>
      </Section>
    );
  }
  return (
    <Section titre="Installer Horizon" aide="Sur votre écran d'accueil, Horizon s'ouvre comme une application.">
      <BoutonInstallerApp />
      <p className="m-0 text-sm text-gray-600">
        {estIOS()
          ? <>Dans Safari, touchez <strong>Partager</strong>, puis <strong>Sur l'écran d'accueil</strong>.</>
          : <>Sans bouton ci-dessus, ouvrez le menu du navigateur, puis <strong>Installer l'application</strong> ou <strong>Ajouter à l'écran d'accueil</strong>.</>}
      </p>
    </Section>
  );
}
