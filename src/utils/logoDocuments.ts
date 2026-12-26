// Logo du praticien en tête des documents (24/12/2026, retour de Pierre : « enregistré, mais absent de mes fiches bilan »).
//
// Deux causes, reproduites sur des logos d'essai :
//   - un logo foncé à fond transparent, posé sur le bandeau vert foncé des PDF, y est invisible ;
//   - le générateur de PDF ne lit que le PNG et le JPEG simples. Un WebP renommé « .png » disparaissait sans message, un
//     PNG entrelacé bloquait le document entier.
// Le navigateur sait lire toutes ces images : il les redessine en PNG simple, et regarde si elles ont besoin d'un fond blanc.

const LARGEUR_MAX = 800, HAUTEUR_MAX = 400;
/** Taille gardée sur la fiche du praticien, en caractères : l'ancienne limite d'envoi, 600 Ko. */
const POIDS_MAX = 800_000;

export interface LogoDocument { src: string; fondBlanc: boolean }

/** Couleur du bandeau des PDF, PdfShared.tsx (#0D2B2B). */
const BANDEAU = luminance(13, 43, 43);

function luminance(r: number, v: number, b: number): number {
  const c = [r, v, b].map(x => { const s = x / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const contraste = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/**
 * Le logo se lit-il mieux sur du blanc que sur le bandeau foncé ? Compte les points qui se perdent dans chaque fond.
 * `pixels` : rouge, vert, bleu, opacité, comme les donne un canvas.
 */
export function vautFondBlanc(pixels: Uint8ClampedArray): boolean {
  let perdusBandeau = 0, perdusBlanc = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue;
    const l = luminance(pixels[i], pixels[i + 1], pixels[i + 2]);
    if (contraste(l, BANDEAU) < 2.5) perdusBandeau++;
    if (contraste(l, 1) < 1.5) perdusBlanc++;
  }
  return perdusBandeau > perdusBlanc;
}

function charger(src: string): Promise<HTMLImageElement> {
  return new Promise((ok, ko) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => ko(new Error('Image illisible'));
    img.src = src;
  });
}

async function redessiner(src: string, largeurMax: number): Promise<LogoDocument> {
  const img = await charger(src);
  // Un SVG sans dimensions annonce 0 : on lui donne la place entière.
  const l = img.naturalWidth || LARGEUR_MAX, h = img.naturalHeight || HAUTEUR_MAX;
  const k = Math.min(largeurMax / l, (largeurMax * HAUTEUR_MAX) / LARGEUR_MAX / h, 1);
  const toile = document.createElement('canvas');
  toile.width = Math.max(1, Math.round(l * k));
  toile.height = Math.max(1, Math.round(h * k));
  const dessin = toile.getContext('2d');
  if (!dessin) throw new Error('Image illisible');
  dessin.drawImage(img, 0, 0, toile.width, toile.height);
  return { src: toile.toDataURL('image/png'), fondBlanc: vautFondBlanc(dessin.getImageData(0, 0, toile.width, toile.height).data) };
}

/** Logo choisi dans « Mon profil », prêt à enregistrer. Lève si le navigateur ne sait pas lire le fichier. */
export async function lireLogo(fichier: File): Promise<string> {
  const url = URL.createObjectURL(fichier);
  try {
    for (const largeur of [LARGEUR_MAX, 500, 300]) {
      const { src } = await redessiner(url, largeur);
      if (src.length <= POIDS_MAX) return src;
    }
    throw new Error('Image trop lourde');
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Logo déjà enregistré, prêt à imprimer. `null` sans logo ou s'il est illisible : le document sort quand même. */
export async function logoPourDocument(src: string | undefined): Promise<LogoDocument | null> {
  if (!src) return null;
  try {
    return await redessiner(src, LARGEUR_MAX);
  } catch {
    console.warn('[documents] logo illisible, document composé sans lui');
    return null;
  }
}
