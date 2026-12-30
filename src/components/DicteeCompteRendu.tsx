import { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, RefreshCw, Square } from 'lucide-react';
import { dicteeDisponible, transcrire } from '../lib/acces/dictee';
import { DUREE_MAX_S, enregistrementPossible, useEnregistreur } from '../hooks/useEnregistreur';

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/**
 * Bloc « Dicter » du compte rendu : un seul grand bouton, pour quelqu'un qui vient de se garer. Absent tant que le moteur
 * n'est pas branché ou que l'appareil n'a pas de micro ; le formulaire se remplit alors à la main.
 */
export default function DicteeCompteRendu({ onTexte, onOccupe }: { onTexte: (texte: string) => void; /** Vrai pendant l'enregistrement et la transcription. */ onOccupe: (occupe: boolean) => void }) {
  const [disponible, setDisponible] = useState(false);
  const [etat, setEtat] = useState<'pret' | 'transcription' | 'fait'>('pret');
  const [echec, setEchec] = useState<string | null>(null);
  // Gardé en mémoire tant que la transcription n'a pas réussi : une dictée ne se refait pas de tête.
  const son = useRef<Blob | null>(null);
  const monte = useRef(true);
  useEffect(() => { monte.current = true; return () => { monte.current = false; }; }, []);

  useEffect(() => {
    if (!enregistrementPossible()) return;
    let actif = true;
    void dicteeDisponible().then(d => { if (actif) setDisponible(d); });
    return () => { actif = false; };
  }, []);

  const envoyer = useCallback(async () => {
    if (!son.current) return;
    setEtat('transcription');
    setEchec(null);
    try {
      const texte = await transcrire(son.current);
      if (!monte.current) return;
      son.current = null;
      if (texte.trim()) { onTexte(texte); setEtat('fait'); } else { setEchec('Rien n’a été entendu. Rapprochez-vous du téléphone et recommencez.'); setEtat('pret'); }
    } catch (err) {
      if (!monte.current) return;
      setEchec((err as Error).message);
      setEtat('pret');
    }
  }, [onTexte]);

  const { enCours, secondes, erreur, demarrer, arreter } = useEnregistreur(useCallback((s: Blob) => { son.current = s; void envoyer(); }, [envoyer]));

  const occupe = enCours || etat === 'transcription';
  useEffect(() => { onOccupe(occupe); }, [occupe, onOccupe]);

  // Zone sans réseau : la dictée repart seule dès qu'il revient.
  useEffect(() => {
    const reprendre = () => { if (son.current) void envoyer(); };
    window.addEventListener('online', reprendre);
    return () => window.removeEventListener('online', reprendre);
  }, [envoyer]);

  if (!disponible) return null;
  const message = erreur ?? echec;
  const aRenvoyer = Boolean(echec) && !echec?.startsWith('Rien');

  return (
    <section aria-label="Dictée" className="rounded-2xl p-4 text-center" style={{ background: '#E3F3EE', border: '1px solid #C9E7DE' }}>
      {etat === 'transcription' ? (
        <p role="status" className="py-4 text-sm font-semibold text-dark">
          <RefreshCw size={18} className="inline mr-2 animate-spin text-primary" aria-hidden="true" />J’écris ce que vous avez dit…
        </p>
      ) : enCours ? (
        <>
          <button type="button" onClick={arreter} className="w-full min-h-[72px] flex items-center justify-center gap-3 rounded-2xl text-white text-lg font-bold" style={{ background: '#C0392B' }}>
            <Square size={22} fill="currentColor" aria-hidden="true" /> J’ai terminé
          </button>
          <p role="timer" className="mt-2 text-sm font-semibold text-dark tabular-nums">Je vous écoute · {mmss(secondes)}
            {secondes >= DUREE_MAX_S - 30 && <span className="font-normal"> · encore {DUREE_MAX_S - secondes} s</span>}
          </p>
        </>
      ) : (
        <>
          {aRenvoyer
            ? <button type="button" onClick={() => void envoyer()} className="w-full min-h-[72px] flex items-center justify-center gap-3 rounded-2xl text-white text-lg font-bold" style={{ background: '#147A64' }}>
                <RefreshCw size={22} aria-hidden="true" /> Réessayer
              </button>
            : <button type="button" onClick={() => void demarrer()} className="w-full min-h-[72px] flex items-center justify-center gap-3 rounded-2xl text-white text-lg font-bold" style={{ background: '#147A64' }}>
                <Mic size={24} aria-hidden="true" /> {etat === 'fait' ? 'Ajouter une dictée' : 'Dicter'}
              </button>}
          {message
            ? <p role="alert" className="mt-2 text-sm text-red-700">{message}{aRenvoyer && ' Votre dictée est gardée tant que cette fenêtre reste ouverte.'}</p>
            : <p className="mt-2 text-[13px] text-gray-600">{etat === 'fait' ? 'C’est rangé ci-dessous. Relisez avant d’enregistrer.' : 'Racontez la séance : exercices, ressenti, douleurs, à prévoir la prochaine fois. À l’arrêt, jamais en conduisant.'}</p>}
        </>
      )}
    </section>
  );
}
