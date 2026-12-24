import { useEffect, useRef, useState } from 'react';
import type { ProgrammeExerciceV2 } from '../../types';
import { rebours } from '../../lib/dosage';
import { C } from './communs';

// Compteur de séries, chrono de l'exercice et repos entre deux séries (24/12/2026). Une aide, jamais une obligation :
// « J'ai fait cet exercice » reste disponible à tout moment et rien de ce qui se passe ici n'est enregistré.

type Phase = { type: 'pret' } | { type: 'effort' | 'repos'; fin: number };

/** Signal de fin, entendu téléphone posé : deux notes courtes, et une vibration là où elle existe (pas sur iPhone). */
function signaler(audio: AudioContext | null) {
  try { navigator.vibrate?.([200, 100, 200]); } catch { /* vibration refusée */ }
  if (!audio) return;
  for (const depart of [0, 0.25]) {
    const note = audio.createOscillator(), volume = audio.createGain();
    note.frequency.value = 880;
    volume.gain.value = 0.2;
    note.connect(volume).connect(audio.destination);
    note.start(audio.currentTime + depart);
    note.stop(audio.currentTime + depart + 0.15);
  }
}

export function AideSeries({ ex }: { ex: ProgrammeExerciceV2 }) {
  const total = Math.max(1, ex.series ?? 1);
  const duree = ex.dureeSecondes ?? 0;
  const repos = ex.recuperationSecondes ?? 0;
  const [faites, setFaites] = useState(0);
  const [phase, setPhase] = useState<Phase>({ type: 'pret' });
  const [maintenant, setMaintenant] = useState(() => Date.now());
  const audio = useRef<AudioContext | null>(null);
  const cadre = useRef<HTMLDivElement | null>(null);

  useEffect(() => () => { void audio.current?.close().catch(() => undefined); }, []);

  function serieFaite() {
    const n = faites + 1;
    setFaites(n);
    setMaintenant(Date.now());
    setPhase(repos > 0 && n < total ? { type: 'repos', fin: Date.now() + repos * 1000 } : { type: 'pret' });
  }

  // L'heure de fin fait foi, pas le nombre de battements : le compte reste juste si le téléphone ralentit la page.
  useEffect(() => {
    if (phase.type === 'pret') return;
    const id = setInterval(() => {
      const t = Date.now();
      setMaintenant(t);
      if (t < phase.fin) return;
      clearInterval(id);
      signaler(audio.current);
      if (phase.type === 'effort') serieFaite(); else setPhase({ type: 'pret' });
    }, 200);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé à chaque changement de phase, pas à chaque battement
  }, [phase]);

  // Petit téléphone : le compte à rebours resterait caché sous les boutons du bas.
  useEffect(() => { if (phase.type !== 'pret') cadre.current?.scrollIntoView({ block: 'nearest' }); }, [phase.type]);

  if (total === 1 && duree === 0) return null;

  // Un son n'est permis par le téléphone que s'il est préparé pendant un appui.
  function appui(suite: () => void) {
    try { audio.current ??= new AudioContext(); void audio.current.resume(); } catch { /* pas de son : le compte s'affiche quand même */ }
    suite();
  }
  const fini = faites >= total;
  const restant = phase.type === 'pret' ? 0 : (phase.fin - maintenant) / 1000;
  const bouton: React.CSSProperties = {
    width: '100%', minHeight: 50, background: 'white', border: `2px solid ${C.action}`, borderRadius: 14, fontSize: 16, fontWeight: 700, color: C.action, cursor: 'pointer', fontFamily: 'inherit',
  };

  return (
    <div ref={cadre} style={{ background: 'var(--surface-douce)', scrollMarginBottom: 12, borderRadius: 16, padding: 14, marginTop: 14 }}>
      {total > 1 && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12 }}>
          <span aria-live="polite" style={{ fontSize: 15, fontWeight: 700, color: C.dark }}>
            {fini ? 'Toutes les séries sont faites' : phase.type === 'repos' ? `Repos avant la série ${faites + 1}` : `Série ${faites + 1} sur ${total}`}
          </span>
          {total <= 8 && (
            <span aria-hidden style={{ display: 'flex', gap: 6 }}>
              {Array.from({ length: total }, (_, i) => (
                <span key={i} style={{ width: 14, height: 14, borderRadius: '50%', boxSizing: 'border-box', background: i < faites ? C.action : 'white', border: `2px solid ${C.action}` }} />
              ))}
            </span>
          )}
        </div>
      )}
      {phase.type !== 'pret' ? (
        <>
          <div role="timer" style={{ fontSize: 56, fontWeight: 800, color: phase.type === 'repos' ? C.muted : C.dark, textAlign: 'center', lineHeight: 1.1, marginBottom: 10, fontVariantNumeric: 'tabular-nums' }}>{rebours(restant)}</div>
          <button type="button" style={bouton} onClick={() => setPhase({ type: 'pret' })}>{phase.type === 'repos' ? 'Passer le repos' : 'Arrêter le chrono'}</button>
        </>
      ) : fini ? (
        <button type="button" onClick={() => setFaites(0)} style={{ ...bouton, border: 'none', background: 'none', minHeight: 44, color: C.muted, fontSize: 15 }}>Recommencer le compte</button>
      ) : duree > 0 ? (
        <button type="button" style={bouton} onClick={() => appui(() => { setMaintenant(Date.now()); setPhase({ type: 'effort', fin: Date.now() + duree * 1000 }); })}>Lancer le chrono ({rebours(duree)})</button>
      ) : (
        <button type="button" style={bouton} onClick={() => appui(serieFaite)}>Série {faites + 1} terminée</button>
      )}
    </div>
  );
}
