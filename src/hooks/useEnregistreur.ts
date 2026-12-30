import { useCallback, useEffect, useRef, useState } from 'react';

// Enregistre la voix sur le téléphone (30/12/2026). Remplace la reconnaissance vocale du navigateur, qui envoyait la voix
// à Google ou Apple : ici, rien ne quitte l'appareil tant que l'enregistrement n'est pas terminé.

/** Le moteur met environ la moitié de la durée parlée : 3 minutes de parole tiennent dans le délai du serveur. */
export const DUREE_MAX_S = 180;
/** Un corps de requête Vercel est limité à 4,5 Mo, et l'envoi en base64 alourdit d'un tiers. */
const TAILLE_MAX = 3_200_000;
// webm d'abord (Chrome, Safari récent), mp4 pour les iPhone plus anciens.
const FORMATS = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'];

export const enregistrementPossible = () => typeof MediaRecorder !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);

/** @param onFini reçoit le son, y compris si un appel téléphonique ou la limite de durée coupe l'enregistrement. */
export function useEnregistreur(onFini: (son: Blob) => void) {
  const [enCours, setEnCours] = useState(false);
  const [secondes, setSecondes] = useState(0);
  const [erreur, setErreur] = useState<string | null>(null);
  const enregistreur = useRef<MediaRecorder | null>(null);
  const jeter = useRef(false);
  const monte = useRef(true);
  const fini = useRef(onFini);
  useEffect(() => { fini.current = onFini; }, [onFini]);

  const arreter = useCallback(() => {
    if (enregistreur.current?.state !== 'inactive') enregistreur.current?.stop();
  }, []);

  // Fenêtre fermée pendant l'enregistrement : le micro se coupe et le son est jeté.
  useEffect(() => {
    monte.current = true;
    return () => { monte.current = false; jeter.current = true; arreter(); };
  }, [arreter]);

  useEffect(() => {
    if (!enCours) return;
    const debut = Date.now();
    const horloge = setInterval(() => {
      const s = Math.floor((Date.now() - debut) / 1000);
      setSecondes(s);
      if (s >= DUREE_MAX_S) arreter();
    }, 250);
    // Écran gardé allumé : verrouillé, l'iPhone coupe le micro d'une application web.
    let verrou: { release(): Promise<void> } | null = null;
    let termine = false;
    navigator.wakeLock?.request('screen').then(v => { if (termine) void v.release(); else verrou = v; }).catch(() => undefined);
    return () => { termine = true; clearInterval(horloge); void verrou?.release(); };
  }, [enCours, arreter]);

  const demarrer = useCallback(async () => {
    setErreur(null);
    setSecondes(0);
    let flux: MediaStream;
    try {
      flux = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, noiseSuppression: true, echoCancellation: true, autoGainControl: true } });
    } catch (err) {
      setErreur((err as Error)?.name === 'NotAllowedError'
        ? 'Le micro est bloqué. Autorisez-le pour Horizon dans les réglages du téléphone ou du navigateur.'
        : 'Aucun micro disponible.');
      return;
    }
    const couper = () => flux.getTracks().forEach(t => t.stop());
    if (!monte.current) return couper();
    try {
      const mimeType = FORMATS.find(f => MediaRecorder.isTypeSupported(f));
      const r = new MediaRecorder(flux, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 32_000 });
      const morceaux: Blob[] = [];
      let taille = 0;
      jeter.current = false;
      r.ondataavailable = e => {
        if (e.data.size === 0) return;
        morceaux.push(e.data);
        taille += e.data.size;
        if (taille > TAILLE_MAX && r.state === 'recording') r.stop();
      };
      r.onstop = () => {
        couper();
        if (monte.current) setEnCours(false);
        if (!jeter.current && taille > 0) fini.current(new Blob(morceaux, { type: r.mimeType }));
      };
      enregistreur.current = r;
      r.start(1000);
      setEnCours(true);
    } catch {
      couper();
      setErreur('Ce navigateur ne permet pas d’enregistrer la voix.');
    }
  }, []);

  return { enCours, secondes, erreur, demarrer, arreter };
}
