// Dictée d'un compte rendu : le son part vers api/dictee, qui le confie à notre moteur (clevercloud/dictee).
import { getAuthHeader } from '../supabase';

/** Vrai si le moteur est branché. En cas de doute (hors ligne, erreur) : faux, le formulaire se remplit à la main. */
export async function dicteeDisponible(): Promise<boolean> {
  try {
    const rep = await fetch('/api/dictee', { headers: await getAuthHeader() });
    return rep.ok && ((await rep.json()) as { disponible?: boolean }).disponible === true;
  } catch {
    return false;
  }
}

function enBase64(son: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const lecteur = new FileReader();
    lecteur.onload = () => resolve(String(lecteur.result).split(',', 2)[1] ?? '');
    lecteur.onerror = () => reject(new Error('Enregistrement illisible'));
    lecteur.readAsDataURL(son);
  });
}

/** Texte de la dictée, vide si rien n'a été entendu. Lève une erreur au message affichable. */
export async function transcrire(son: Blob): Promise<string> {
  let rep: Response;
  try {
    rep = await fetch('/api/dictee', {
      method: 'POST',
      headers: { ...(await getAuthHeader()), 'Content-Type': 'application/json' },
      body: JSON.stringify({ audio: await enBase64(son) }),
    });
  } catch {
    throw new Error('Pas de réseau pour le moment.');
  }
  const corps = await rep.json().catch(() => ({})) as { texte?: string; error?: string };
  if (!rep.ok) throw new Error(corps.error ?? 'Dictée momentanément indisponible');
  return corps.texte ?? '';
}
