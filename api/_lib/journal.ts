// Erreurs écrites dans les journaux du serveur, sans donnée de bénéficiaire (2026-12-30).
//
// Pourquoi : le contrat HDS de l'hébergeur interdit toute donnée de santé dans les journaux de l'application, et il a
// raison. Quand Postgres refuse une ligne, son erreur la recopie (« Failing row contains (…, commentaire, …) ») dans
// `details`, et certains messages citent la valeur reçue. Passer l'objet d'erreur entier à console.error suffisait.
//
// Toute erreur journalisée dans api/ passe par ici ; journal.test.ts échoue sinon.

const LONGUEUR_MAX = 300;

/** Garde les noms techniques (« relation "seances" »), masque les valeurs. */
function sansValeur(message: string): string {
  return message
    .replace(/\s+/g, ' ')
    // « Key (email)=(…) already exists » : le contenu entre parenthèses est une valeur dès qu'il suit un « = ».
    .replace(/=\s*\(.*\)/g, '=(…)')
    // « invalid input syntax for type uuid: "…" » : ce qui suit les deux-points est la valeur reçue.
    .replace(/:\s*"[^"]*"?/g, ': "…"')
    .replace(/"([^"]*)"/g, (tout, contenu: string) => (/^[a-z_][a-z0-9_.]*$/.test(contenu) ? tout : '"…"'))
    .slice(0, LONGUEUR_MAX);
}

/**
 * Code et message d'une erreur, sur une ligne. Jamais `details` ni `hint`. Avec `pile`, les lignes « at … » suivent
 * (sans le message, déjà donné) : elles ne citent que des fichiers.
 */
export function resumeErreur(err: unknown, options: { pile?: boolean } = {}): string {
  if (err === null || err === undefined) return 'aucune erreur renvoyée';
  if (typeof err === 'string') return sansValeur(err);
  if (typeof err !== 'object') return typeof err;
  const { code, name, message, statusCode, stack } = err as Record<string, unknown>;
  const repere = [code, statusCode, name].find(x => (typeof x === 'string' && x !== '') || typeof x === 'number') ?? 'Erreur';
  const resume = `[${String(repere)}] ${typeof message === 'string' ? sansValeur(message) : 'sans message'}`;
  const appels = options.pile && typeof stack === 'string' ? stack.split('\n').filter(l => /^\s+at\s/.test(l)).slice(0, 8) : [];
  return [resume, ...appels].join('\n');
}
