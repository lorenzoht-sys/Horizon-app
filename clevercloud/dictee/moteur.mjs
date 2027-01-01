// Transcription par Whisper large-v3-turbo (OpenAI, modèle ouvert sous licence MIT) exécuté ICI par sherpa-onnx
// (Apache 2.0) : aucun appel à l'extérieur. Comparé le 30/12/2026 à Parakeet v3, quatre fois plus rapide mais qui perdait
// des phrases entières dans le bruit : pour un dossier de suivi, un oubli silencieux est pire qu'une attente.
import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { decouper, FREQUENCE } from './decoupage.mjs';

/** Taille des sons décodés : au-delà, la dictée est refusée plutôt que d'épuiser la mémoire. */
const DUREE_MAX = 11 * 60;

export class SonIllisible extends Error {}

// Sur un silence, Whisper peut réciter une fin de vidéo apprise à l'entraînement. Ces phrases-là ne se dictent pas.
const RECITATION = /(sous-titr\w* (r[ée]alis|par|fran[çc]ais)|soustitreur|amara\.org|merci d['’]avoir regard[ée]|abonnez-vous)/i;

/** Retire les phrases récitées, garde tout le reste tel quel. */
export function sansRecitation(texte) {
  return texte.split(/(?<=[.!?…])\s+/).filter(p => !RECITATION.test(p)).join(' ').trim();
}

/** Vrai si le morceau ne contient rien d'audible : inutile de le donner au modèle, qui inventerait. */
export function silencieux(son) {
  let max = 0;
  for (let i = 0; i + 1600 <= son.length; i += 1600) {
    let energie = 0;
    for (let j = i; j < i + 1600; j++) energie += son[j] * son[j];
    max = Math.max(max, energie / 1600);
  }
  return Math.sqrt(max) < 0.003;
}

/** Son du navigateur (webm, mp4, ogg…) vers des échantillons 16 kHz mono. */
async function decoder(son) {
  // Fichier et non flux : le mp4 de l'iPhone range parfois son index à la fin. /dev/shm est en mémoire, rien n'est
  // écrit sur un disque ; le dossier est supprimé dans tous les cas.
  const dossier = await mkdtemp(path.join(existsSync('/dev/shm') ? '/dev/shm' : os.tmpdir(), 'dictee-'));
  try {
    const entree = path.join(dossier, 'son');
    await writeFile(entree, son, { mode: 0o600 });
    const sortie = await new Promise((resolve, reject) => {
      // Protocole « file » seulement : un faux fichier audio (liste de lecture) ne peut faire ouvrir aucune adresse.
      const p = spawn('ffmpeg', ['-v', 'error', '-nostdin', '-protocol_whitelist', 'file,pipe', '-i', entree, '-t', String(DUREE_MAX),
        '-vn', '-ac', '1', '-ar', String(FREQUENCE), '-f', 'f32le', 'pipe:1'], { stdio: ['ignore', 'pipe', 'ignore'], timeout: 30_000 });
      const morceaux = [];
      p.stdout.on('data', m => morceaux.push(m));
      p.on('error', reject);
      p.on('close', code => (code === 0 ? resolve(Buffer.concat(morceaux)) : reject(new SonIllisible('son illisible'))));
    });
    // Copie : le tampon de Node n'est pas forcément aligné sur 4 octets.
    return new Float32Array(new Uint8Array(sortie).buffer, 0, Math.floor(sortie.length / 4));
  } finally {
    await rm(dossier, { recursive: true, force: true });
  }
}

export async function creerMoteur(dossier = process.env.MODELE ?? '/modele', fils = Number(process.env.FILS) || os.availableParallelism()) {
  const { OfflineRecognizer } = createRequire(import.meta.url)('sherpa-onnx-node');
  const f = nom => path.join(dossier, nom);
  const reconnaisseur = await OfflineRecognizer.createAsync({
    featConfig: { sampleRate: FREQUENCE, featureDim: 80 },
    modelConfig: {
      whisper: { encoder: f('turbo-encoder.int8.onnx'), decoder: f('turbo-decoder.int8.onnx'), language: 'fr', task: 'transcribe' },
      tokens: f('turbo-tokens.txt'), numThreads: fils, provider: 'cpu', debug: 0,
    },
  });

  // Une dictée à la fois : deux en parallèle doubleraient la mémoire sans aller plus vite.
  let file = Promise.resolve();
  async function transcrire(son) {
    const echantillons = await decoder(son);
    const textes = [];
    for (const samples of decouper(echantillons)) {
      if (silencieux(samples)) continue;
      const flux = reconnaisseur.createStream();
      flux.acceptWaveform({ samples, sampleRate: FREQUENCE });
      textes.push((await reconnaisseur.decodeAsync(flux)).text.trim());
    }
    const texte = sansRecitation(textes.filter(Boolean).join(' '));
    // Un bruit seul donne « ... » : aucune lettre, donc rien n'a été dit.
    return { texte: /\p{L}/u.test(texte) ? texte : '', secondes: Math.round(echantillons.length / FREQUENCE) };
  }
  return son => {
    const resultat = file.then(() => transcrire(son));
    file = resultat.catch(() => {});
    return resultat;
  };
}
