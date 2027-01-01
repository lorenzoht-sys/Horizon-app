import { useEffect, useState } from 'react';
import { lireAppareils, type AppareilDeCodes } from '../lib/auth/secondFacteur';
import { SaisieCode } from './parametres/SaisieCode';
import { BOUTON_SECONDAIRE } from './parametres/communs';

/**
 * Entre le mot de passe et l'application, pour un compte en double authentification (2027-01-04). La session
 * existe déjà mais la base refuse tout : on ne sort d'ici que par le bon code ou la déconnexion.
 */
export default function CodeConnexionPage({ onDeconnexion }: { onDeconnexion: () => void }) {
  const [appareils, setAppareils] = useState<AppareilDeCodes[] | null>(null);
  const [choisi, setChoisi] = useState<string | null>(null);
  const [echec, setEchec] = useState(false);
  const [essai, setEssai] = useState(0);

  useEffect(() => {
    let actif = true;
    lireAppareils().then(
      liste => { if (actif) { setAppareils(liste); setChoisi(liste[0]?.id ?? null); setEchec(false); } },
      () => { if (actif) setEchec(true); },
    );
    return () => { actif = false; };
  }, [essai]);

  return (
    <main className="min-h-screen flex items-center justify-center bg-[#edf1ee] px-4 py-8 font-sans">
      <div className="w-full max-w-md bg-white rounded-3xl shadow-lg p-6 sm:p-8 space-y-5">
        <img src="/LOGO_noir_pour_login.png" alt="Horizon" className="h-10 w-auto" />
        <div>
          <h1 className="m-0 font-heading text-2xl font-extrabold text-dark">Votre code de connexion</h1>
          <p className="m-0 mt-2 text-sm text-gray-600">Ouvrez votre application de codes et recopiez le code affiché pour Horizon.</p>
        </div>
        {echec && <p role="alert" className="m-0 text-sm text-red-700">Connexion impossible pour le moment. <button type="button" className="underline font-semibold" onClick={() => setEssai(n => n + 1)}>Réessayer</button></p>}
        {!echec && !appareils && <p className="m-0 text-sm text-gray-500">Chargement…</p>}
        {appareils && appareils.length > 1 && (
          <label className="block text-sm font-semibold text-dark">Téléphone utilisé
            <select value={choisi ?? ''} onChange={e => setChoisi(e.target.value)} className="mt-1.5 block w-full px-4 py-2.5 border border-gray-300 rounded-xl bg-white text-sm">
              {appareils.map(a => <option key={a.id} value={a.id}>{a.nom}</option>)}
            </select>
          </label>
        )}
        {/* onValide : App.tsx suit l'événement MFA_CHALLENGE_VERIFIED et ouvre l'application. */}
        {choisi && <SaisieCode key={choisi} appareilId={choisi} libelle="Continuer" onValide={() => {}} />}
        <div className="pt-4 border-t border-gray-100 space-y-3">
          <p className="m-0 text-sm text-gray-600">Téléphone perdu ? Contactez l'administrateur d'Horizon : il vérifiera votre identité avant de rétablir l'accès.</p>
          <button type="button" onClick={onDeconnexion} className={BOUTON_SECONDAIRE}>Revenir à la connexion</button>
        </div>
      </div>
    </main>
  );
}
