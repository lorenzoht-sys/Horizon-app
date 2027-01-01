import { useState, type FormEvent } from 'react';
import { verifierCode } from '../../lib/auth/secondFacteur';
import { BOUTON_PRINCIPAL } from './communs';

/** Six chiffres de l'application de codes. Partagé par la connexion et les Paramètres. */
export function SaisieCode({ appareilId, libelle, onValide }: { appareilId: string; libelle: string; onValide: () => void }) {
  const [code, setCode] = useState('');
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState('');

  async function envoyer(e: FormEvent) {
    e.preventDefault();
    if (enCours || code.length !== 6) return;
    setEnCours(true);
    setErreur('');
    try {
      if (await verifierCode(appareilId, code)) { onValide(); return; }
      setErreur("Ce code n'est pas le bon, ou il vient de changer. Saisissez celui affiché maintenant.");
      setCode('');
    } catch (err) {
      console.error('[double authentification] vérification :', err instanceof Error ? err.message : 'erreur');
      setErreur("Le code n'a pas pu être vérifié. Patientez une minute, puis réessayez.");
    } finally {
      setEnCours(false);
    }
  }

  return (
    <form onSubmit={e => { void envoyer(e); }} className="space-y-3">
      <label className="block text-sm font-semibold text-dark">
        Code à 6 chiffres
        <input value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          inputMode="numeric" autoComplete="one-time-code" autoFocus placeholder="000000"
          aria-invalid={erreur !== ''} aria-describedby={erreur ? 'erreur-code' : undefined}
          className="mt-1.5 block w-full max-w-[220px] px-4 py-2.5 border border-gray-300 rounded-xl text-xl tracking-[0.3em] font-semibold bg-white focus:outline-none focus:ring-2 focus:ring-[#147A64]/30 focus:border-[#147A64]" />
      </label>
      {erreur && <p id="erreur-code" role="alert" className="m-0 text-sm text-red-700">{erreur}</p>}
      <button type="submit" disabled={enCours || code.length !== 6} className={BOUTON_PRINCIPAL}>{enCours ? 'Vérification…' : libelle}</button>
    </form>
  );
}
