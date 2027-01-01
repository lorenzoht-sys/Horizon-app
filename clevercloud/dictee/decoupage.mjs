// Whisper écoute 30 s à la fois : une dictée est découpée en morceaux de 28 s au plus, coupés à l'endroit le plus
// silencieux pour ne pas trancher un mot.

export const FREQUENCE = 16_000;
const MAX = 28 * FREQUENCE;
const MIN = 15 * FREQUENCE;
const FENETRE = FREQUENCE / 5;

/** Milieu de la fenêtre de 0,2 s la plus calme entre MIN et MAX. */
function coupure(son, debut) {
  let meilleur = debut + MAX;
  let calme = Infinity;
  for (let i = debut + MIN; i + FENETRE <= debut + MAX; i += FENETRE / 2) {
    let energie = 0;
    for (let j = i; j < i + FENETRE; j++) energie += son[j] * son[j];
    if (energie <= calme) { calme = energie; meilleur = i + FENETRE / 2; }
  }
  return meilleur;
}

/** @param {Float32Array} son */
export function decouper(son) {
  const morceaux = [];
  let debut = 0;
  while (son.length - debut > MAX) {
    const fin = coupure(son, debut);
    morceaux.push(son.subarray(debut, fin));
    debut = fin;
  }
  if (son.length > debut) morceaux.push(son.subarray(debut));
  return morceaux;
}
