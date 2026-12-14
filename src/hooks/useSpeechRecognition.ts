import { useState, useRef, useCallback, useLayoutEffect } from 'react';

interface SpeechRecognitionHook {
  isRecording: boolean;
  finalTranscript: string;
  interimTranscript: string;
  isSupported: boolean;
  isIOS: boolean;
  error: string | null;
  startRecording: () => void;
  stopRecording: () => void;
  reset: () => void;
}

// lib.dom décrit les événements de la Web Speech API mais pas l'objet de
// reconnaissance lui-même (préfixé webkit sur Safari et Chrome) : on ne décrit
// que ce que ce hook utilise.
interface Reconnaissance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onresult: ((e: SpeechRecognitionEvent) => void) | null;
  onerror: ((e: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}
type ConstructeurReconnaissance = new () => Reconnaissance;

function constructeurReconnaissance(): ConstructeurReconnaissance | undefined {
  const w = window as Window & {
    SpeechRecognition?: ConstructeurReconnaissance;
    webkitSpeechRecognition?: ConstructeurReconnaissance;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition;
}

const isIOSDevice =
  typeof window !== 'undefined' &&
  /iPad|iPhone|iPod/.test(navigator.userAgent) &&
  !('MSStream' in window);

export function useSpeechRecognition(): SpeechRecognitionHook {
  const [isRecording, setIsRecording]         = useState(false);
  const [finalTranscript, setFinalTranscript] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [error, setError]                     = useState<string | null>(null);

  const isSupported = typeof window !== 'undefined' &&
    ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window);

  const recognitionRef    = useRef<Reconnaissance | null>(null);
  const wantsRecordingRef = useRef(false);
  const accumulatedRef    = useRef('');
  const stopTimeoutRef    = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Ref vers la fonction de setup pour éviter les closures périmées sur iOS.
  // Écrite après chaque rendu (React interdit d'écrire une ref pendant le rendu) ;
  // elle n'est lue qu'au clic sur le micro, donc toujours à jour.
  const setupRecognitionRef = useRef<(r: Reconnaissance) => void>(null!);
  useLayoutEffect(() => {
    setupRecognitionRef.current = (recognition: Reconnaissance) => {
      recognition.lang            = 'fr-FR';
      recognition.continuous      = !isIOSDevice; // iOS : sessions courtes
      recognition.interimResults  = true;

      recognition.onstart = () => setIsRecording(true);

      recognition.onresult = (e) => {
        let newFinal = '';
        let currentInterim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          if (e.results[i].isFinal) {
            newFinal += e.results[i][0].transcript;
          } else {
            currentInterim += e.results[i][0].transcript;
          }
        }
        if (newFinal) {
          accumulatedRef.current += newFinal + ' ';
          setFinalTranscript(accumulatedRef.current);
        }
        setInterimTranscript(currentInterim);
      };

      recognition.onerror = (e) => {
        // Sur iOS, 'no-speech' est normal en fin de session — ne pas afficher d'erreur
        if (e.error === 'no-speech') return;
        const messages: Record<string, string> = {
          'not-allowed':    "Microphone non autorisé. Autorisez l'accès dans les paramètres du navigateur.",
          'audio-capture':  "Impossible d'accéder au microphone.",
          'network':        'Erreur réseau lors de la reconnaissance.',
        };
        setError(messages[e.error] ?? `Erreur microphone : ${e.error}`);
        wantsRecordingRef.current = false;
        setIsRecording(false);
      };

      recognition.onend = () => {
        // Sur iOS : redémarrer automatiquement si l'utilisateur veut toujours dicter
        if (isIOSDevice && wantsRecordingRef.current) {
          setInterimTranscript('');
          setTimeout(() => {
            const SR = constructeurReconnaissance();
            if (!SR || !wantsRecordingRef.current) {
              setIsRecording(false);
              return;
            }
            const newRec = new SR();
            setupRecognitionRef.current(newRec);
            recognitionRef.current = newRec;
            try {
              newRec.start();
            } catch {
              setIsRecording(false);
              wantsRecordingRef.current = false;
            }
          }, 150);
        } else {
          // Si l'utilisateur n'a pas demandé l'arrêt (wantsRecordingRef toujours
          // vrai), la session a été coupée par le système — écran verrouillé,
          // onglet mis en arrière-plan... Android Chrome ne prévient pas
          // autrement. On le signale plutôt que de couper en silence.
          // On NE vide PAS interimTranscript ici : c'est le seul texte qui
          // reste si le dernier segment n'a jamais été marqué "final" (voir
          // resoudreTranscriptionFinale, utilisé par DicteePostSeance).
          if (wantsRecordingRef.current) {
            setError("L'enregistrement a été interrompu. Réessayez.");
            wantsRecordingRef.current = false;
          }
          setIsRecording(false);
        }
      };
    };
  });

  const startRecording = useCallback(() => {
    const SR = constructeurReconnaissance();
    if (!SR) {
      setError('Fonctionnalité disponible sur Chrome ou Safari uniquement');
      return;
    }

    setError(null);
    wantsRecordingRef.current = true;
    accumulatedRef.current    = '';

    const recognition = new SR();
    setupRecognitionRef.current(recognition);
    recognitionRef.current = recognition;

    try {
      recognition.start();
    } catch {
      setError('Impossible de démarrer le microphone.');
      wantsRecordingRef.current = false;
    }
  }, []);

  const stopRecording = useCallback(() => {
    wantsRecordingRef.current = false;
    // Délai de grâce : laisse une chance au moteur de marquer comme "final"
    // le dernier segment prononcé avant de couper — sans ça, la dernière
    // phrase est parfois perdue si on arrête juste après avoir parlé.
    stopTimeoutRef.current = setTimeout(() => {
      recognitionRef.current?.stop();
    }, 500);
  }, []);

  const reset = useCallback(() => {
    if (stopTimeoutRef.current) {
      clearTimeout(stopTimeoutRef.current);
      stopTimeoutRef.current = null;
    }
    wantsRecordingRef.current = false;
    recognitionRef.current?.stop();
    accumulatedRef.current = '';
    setIsRecording(false);
    setFinalTranscript('');
    setInterimTranscript('');
    setError(null);
  }, []);

  return {
    isRecording,
    finalTranscript,
    interimTranscript,
    isSupported,
    isIOS: isIOSDevice,
    error,
    startRecording,
    stopRecording,
    reset,
  };
}
