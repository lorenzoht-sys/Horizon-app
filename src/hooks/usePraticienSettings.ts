import { useState, useEffect } from 'react';
import { utilisateurCourant } from '../lib/session';
import { EVENT_SETTINGS_PRATICIEN, chargerSettingsPraticien, enregistrerSettingsPraticien, hydraterSettingsPraticien, type SettingsPraticien } from '../lib/settingsPraticien';

// Hook paramètres praticien des écrans mobiles natifs. Sorti de
// pages/mobile/ecrans/communs.tsx (lot Q-10, 2026-12-18) : un hook de données
// vit dans src/hooks/, pas à côté des constantes de style.

// Cet ecran avait ses propres valeurs par defaut, sa propre requete et ses
// propres ecritures du cache — un dixieme lecteur de reglages, reste en
// dehors de la consolidation. Il portait treize champs sur seize : ni
// `numeroTVA`, ni `fraisKmDefaut`, ni `logoPraticien`. Tout passe desormais
// par `settingsPraticien`, comme les ecrans desktop.
export function usePraticienSettings() {
  const [settings, setSettings] = useState<SettingsPraticien>(chargerSettingsPraticien);
  const [loading, setLoading] = useState(true);
  // Renseigne uniquement si la BASE est injoignable — pas si la fiche
  // n'existe pas encore. Voir `EchecHydratation`. L'ecran de reglages s'en
  // sert pour interdire l'enregistrement : sauvegarder un formulaire qu'on
  // n'a pas pu pre-remplir ecraserait la fiche avec des champs vides.
  const [echecChargement, setEchecChargement] = useState(false);

  useEffect(() => {
    void (async () => {
      const resultat = await hydraterSettingsPraticien();
      if (!resultat.ok && resultat.echec === 'erreur') {
        console.error('[Mobile] Hydratation des reglages en echec :', resultat.message);
        setEchecChargement(true);
      }
      setSettings(chargerSettingsPraticien());
      setLoading(false);
    })();
  }, []);

  // Rester synchrone avec les autres ecrans : `ecrireCacheSettingsPraticien`
  // emet cet evenement a chaque ecriture du cache.
  useEffect(() => {
    const handler = () => setSettings(chargerSettingsPraticien());
    window.addEventListener(EVENT_SETTINGS_PRATICIEN, handler);
    return () => window.removeEventListener(EVENT_SETTINGS_PRATICIEN, handler);
  }, []);

  async function sauvegarderSettings(form: SettingsPraticien) {
    const user = await utilisateurCourant();
    if (!user) throw new Error('Non connecté');
    // Base d'abord, cache ensuite — l'ordre est garanti par le module.
    await enregistrerSettingsPraticien(form, user.id);
    setSettings(form);
  }

  return { settings, loading, echecChargement, sauvegarderSettings };
}
