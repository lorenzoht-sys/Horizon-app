// Garde-fou d'architecture : aucune page ni aucun composant ne construit de
// requête Supabase. Les requêtes vivent dans src/hooks/, src/lib/acces/ ou
// les modules métier de src/lib/ (voir src/lib/acces/README.md).
//
// Extension Q-01 (2026-12-10) : l'audit front de décembre 2026 (§1.3) a montré
// que la seule regex `.from(` / `.rpc(` laissait passer d'autres accès directs
// (auth, Edge Functions, storage, realtime, routes api/, import du client) et
// des imports inversés (hooks/ et utils/ qui dépendent de components/).
// Chaque règle porte une liste blanche GELÉE des violations constatées ce
// jour-là. Le test échoue :
//   (a) sur toute violation absente de la liste blanche (nouvelle dette) ;
//   (b) sur toute entrée de la liste blanche qui n'est plus une violation :
//       une dette remboursée doit sortir de la liste, pour qu'elle ne puisse
//       pas revenir en silence.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('../..', import.meta.url));
const REQUETE = /\.from\(\s*['"`]|\.rpc\(\s*['"`]/;

function fichiersSource(dossier: string): string[] {
  const fichiers: string[] = [];
  const parcourir = (d: string) => {
    for (const nom of fs.readdirSync(d)) {
      const p = path.join(d, nom);
      if (fs.statSync(p).isDirectory()) { parcourir(p); continue; }
      if (!/\.(ts|tsx)$/.test(nom) || /\.test\./.test(nom)) continue;
      fichiers.push(p);
    }
  };
  parcourir(path.join(SRC, dossier));
  return fichiers.sort();
}

// Les commentaires peuvent citer une requête : on ne regarde que le code.
function lignesDeCode(p: string): string[] {
  return fs.readFileSync(p, 'utf8').split('\n').filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l));
}

function relatif(p: string): string {
  return path.relative(SRC, p).split(path.sep).join('/');
}

function fichiersFautifs(dossier: string): string[] {
  return fichiersSource(dossier)
    .filter(p => lignesDeCode(p).some(l => REQUETE.test(l)))
    .map(relatif);
}

// Une violation = « fichier : motif ». Le motif rend la liste blanche lisible
// et empêche qu'un fichier déjà fautif en accumule un nouveau type en silence.
type Detecteur = (code: string, fichier: string) => string[];

function violations(dossiers: string[], detecteur: Detecteur): string[] {
  const trouvees = new Set<string>();
  for (const dossier of dossiers) {
    for (const p of fichiersSource(dossier)) {
      // Lignes jointes : un appel chaîné sur plusieurs lignes reste détecté.
      const code = lignesDeCode(p).join('\n');
      for (const motif of detecteur(code, p)) trouvees.add(`${relatif(p)} : ${motif}`);
    }
  }
  return [...trouvees].sort();
}

function appelSupabase(espace: 'auth' | 'functions' | 'storage' | 'channel'): Detecteur {
  // Couvre aussi `(supabase as any).auth`.
  const re = new RegExp(`\\bsupabase(?:\\s+as\\s+[\\w<>]+\\s*\\))?\\s*\\.\\s*${espace}\\b`);
  return code => (re.test(code) ? [`supabase.${espace}`] : []);
}

const appelApi: Detecteur = code => {
  const routes: string[] = [];
  for (const m of code.matchAll(/\bfetch\(\s*(['"`])(\/api\/[^'"`$?]*)/g)) routes.push(`fetch ${m[2]}`);
  return routes;
};

// Cibles des imports (statiques, dynamiques, de bord), résolues depuis src/
// et sans extension : `components/export/ContratPDF`, `lib/supabase`…
function ciblesImportees(code: string, fichier: string): string[] {
  const cibles: string[] = [];
  const re = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])([^'"]+)\1/g;
  for (const m of code.matchAll(re)) {
    const spec = m[2];
    if (!spec.startsWith('.')) continue;
    const cible = relatif(path.resolve(path.dirname(fichier), spec)).replace(/\.(ts|tsx|js)$/, '');
    cibles.push(cible.replace(/\/index$/, ''));
  }
  return cibles;
}

const importClientSupabase: Detecteur = (code, fichier) =>
  ciblesImportees(code, fichier).filter(c => c === 'lib/supabase').map(c => `import ${c}`);

const importComposant: Detecteur = (code, fichier) =>
  ciblesImportees(code, fichier).filter(c => c.startsWith('components/')).map(c => `import ${c}`);

function verifierListeBlanche(constatees: string[], listeBlanche: readonly string[]) {
  const nouvelles = constatees.filter(v => !listeBlanche.includes(v));
  const perimees = listeBlanche.filter(v => !constatees.includes(v));
  // Chaînes jointes : le message d'échec affiche les entrées en clair.
  expect(nouvelles.join('\n'), 'nouvelles violations : corriger dans la couche prévue, ne pas élargir la liste blanche').toBe('');
  expect(perimees.join('\n'), 'violations corrigées : retirer ces entrées de la liste blanche').toBe('');
}

// ---------------------------------------------------------------------------
// Listes blanches GELÉES (2026-12-10). Dette connue de l'audit front de
// décembre 2026, à réduire par les lots Q-10, Q-41 et Q-42. On n'y AJOUTE
// jamais d'entrée : une nouvelle violation se corrige dans la couche prévue
// (src/lib/session.ts, src/lib/acces/, src/hooks/).
// ---------------------------------------------------------------------------

// Pourquoi : les pages d'authentification appellent Supabase Auth en direct
// au lieu de passer par src/lib/session.ts (ARCHITECTURE.md : « changer de
// fournisseur d'authentification se fait dans une couche connue »).
const LISTE_BLANCHE_AUTH = [
  'pages/ForgotPasswordPage.tsx : supabase.auth',
  'pages/LoginPage.tsx : supabase.auth',
  'pages/ResetPasswordPage.tsx : supabase.auth',
] as const;

// Pourquoi : la dictée post-séance invoque l'Edge Function `analyser-seance`
// depuis le composant ; l'appel doit rejoindre src/lib/acces/.
const LISTE_BLANCHE_FUNCTIONS = [
  'components/DicteePostSeance.tsx : supabase.functions',
] as const;

// Aucune violation constatée : toute entrée serait une régression.
const LISTE_BLANCHE_STORAGE = [] as const;
const LISTE_BLANCHE_CHANNEL = [] as const;

// Pourquoi : aucun module d'appel aux routes api/ n'existe côté praticien
// (l'équivalent de lib/patientApi.ts ou lib/structureApi.ts), donc pages et
// composants font leur fetch eux-mêmes, en-tête d'auth compris.
const LISTE_BLANCHE_FETCH_API = [
  'components/participant/ContratsTab.tsx : fetch /api/seances/supprimer-planifiees',
  'components/structures/GenererCompteRenduModal.tsx : fetch /api/claude',
  'pages/AdminComptesPage.tsx : fetch /api/admin',
  'pages/AssistantPage.tsx : fetch /api/claude',
  'pages/ComparaisonPage.tsx : fetch /api/claude',
  'pages/mobile/ecrans/EcranAssistant.tsx : fetch /api/claude',
] as const;

// Pourquoi : symptôme des deux listes précédentes (client importé pour
// `supabase.auth` / `supabase.functions`, ou `getAuthHeader` pour un fetch),
// plus SectionAlertesPraticien qui passe le client en paramètre à lib/push.
const LISTE_BLANCHE_IMPORT_CLIENT = [
  'components/DicteePostSeance.tsx : import lib/supabase',
  'components/participant/ContratsTab.tsx : import lib/supabase',
  'components/structures/GenererCompteRenduModal.tsx : import lib/supabase',
  'pages/AdminComptesPage.tsx : import lib/supabase',
  'pages/AssistantPage.tsx : import lib/supabase',
  'pages/ComparaisonPage.tsx : import lib/supabase',
  'pages/ForgotPasswordPage.tsx : import lib/supabase',
  'pages/LoginPage.tsx : import lib/supabase',
  'pages/ParticipantProfile.tsx : import lib/supabase',
  'pages/ResetPasswordPage.tsx : import lib/supabase',
  'pages/mobile/ecrans/EcranAssistant.tsx : import lib/supabase',
  'pages/parametres/SectionAlertesPraticien.tsx : import lib/supabase',
] as const;

// Pourquoi : les valeurs par défaut et types des assistants de programme
// (EMPTY_WIZARD, EMPTY_CONFIG_IA) sont déclarés dans les composants ; ils
// devraient vivre dans lib/ ou types/ (cause aussi d'erreurs react-refresh).
const LISTE_BLANCHE_HOOKS_VERS_COMPOSANTS = [
  'hooks/useProgrammeIA.ts : import components/programme/ProgrammeIA',
  'hooks/useProgrammeWizard.ts : import components/programme/ProgrammeWizard',
] as const;

// Pourquoi : ces modules utils/ sont de la présentation PDF (ils rendent des
// composants de components/export/) ; ils devraient y être rangés.
const LISTE_BLANCHE_UTILS_VERS_COMPOSANTS = [
  'utils/exportContratPDF.ts : import components/export/ContratPDF',
  'utils/exportDossierPDF.ts : import components/export/DossierPDF',
  'utils/exportPDF.ts : import components/export/FicheBilanBeneficiairePDF',
  'utils/exportPDF.ts : import components/export/FicheBilanPDF',
  'utils/exportPDF.ts : import components/export/PdfShared',
  'utils/exportPDF.ts : import components/export/ProgrammePDF',
  'utils/pdfALaDemande.ts : import components/export/ContratPDF',
  'utils/pdfALaDemande.ts : import components/export/DossierPDF',
] as const;

const UI = ['pages', 'components'];

describe('couches', () => {
  it('aucune requête Supabase dans src/pages/', () => {
    expect(fichiersFautifs('pages')).toEqual([]);
  });

  it('aucune requête Supabase dans src/components/', () => {
    expect(fichiersFautifs('components')).toEqual([]);
  });

  it('pages et composants : supabase.auth hors liste blanche', () => {
    verifierListeBlanche(violations(UI, appelSupabase('auth')), LISTE_BLANCHE_AUTH);
  });

  it('pages et composants : supabase.functions hors liste blanche', () => {
    verifierListeBlanche(violations(UI, appelSupabase('functions')), LISTE_BLANCHE_FUNCTIONS);
  });

  it('pages et composants : supabase.storage hors liste blanche', () => {
    verifierListeBlanche(violations(UI, appelSupabase('storage')), LISTE_BLANCHE_STORAGE);
  });

  it('pages et composants : supabase.channel hors liste blanche', () => {
    verifierListeBlanche(violations(UI, appelSupabase('channel')), LISTE_BLANCHE_CHANNEL);
  });

  it('pages et composants : fetch vers /api/ hors liste blanche', () => {
    verifierListeBlanche(violations(UI, appelApi), LISTE_BLANCHE_FETCH_API);
  });

  it('pages et composants : import de lib/supabase hors liste blanche', () => {
    verifierListeBlanche(violations(UI, importClientSupabase), LISTE_BLANCHE_IMPORT_CLIENT);
  });

  it('hooks/ ne dépend pas de components/ hors liste blanche', () => {
    verifierListeBlanche(violations(['hooks'], importComposant), LISTE_BLANCHE_HOOKS_VERS_COMPOSANTS);
  });

  it('utils/ ne dépend pas de components/ hors liste blanche', () => {
    verifierListeBlanche(violations(['utils'], importComposant), LISTE_BLANCHE_UTILS_VERS_COMPOSANTS);
  });
});

// Les détecteurs eux-mêmes : sans ces cas, une regex trop stricte rendrait
// les règles ci-dessus muettes sans que rien ne rougisse.
describe('couches : détecteurs', () => {
  const fichierPage = path.join(SRC, 'pages', 'Fictive.tsx');

  it('reconnaît les appels Supabase, y compris chaînés ou transtypés', () => {
    expect(appelSupabase('auth')('await supabase.auth.signOut()', fichierPage)).toEqual(['supabase.auth']);
    expect(appelSupabase('auth')('await supabase\n  .auth.getSession()', fichierPage)).toEqual(['supabase.auth']);
    expect(appelSupabase('storage')('(supabase as any).storage.from("x")', fichierPage)).toEqual(['supabase.storage']);
    expect(appelSupabase('channel')('supabase.channel("c")', fichierPage)).toEqual(['supabase.channel']);
    expect(appelSupabase('auth')('const authentique = supabaseAuth()', fichierPage)).toEqual([]);
  });

  it('reconnaît fetch vers /api/ avec les trois types de guillemets', () => {
    expect(appelApi(`fetch('/api/a')`, fichierPage)).toEqual(['fetch /api/a']);
    expect(appelApi(`fetch("/api/b")`, fichierPage)).toEqual(['fetch /api/b']);
    expect(appelApi('fetch(`/api/c?id=${id}`)', fichierPage)).toEqual(['fetch /api/c']);
    expect(appelApi(`fetch('https://exemple.invalid/api/d')`, fichierPage)).toEqual([]);
  });

  it('résout les imports relatifs, statiques ou dynamiques', () => {
    expect(importClientSupabase(`import { supabase } from '../lib/supabase';`, fichierPage)).toEqual(['import lib/supabase']);
    expect(importClientSupabase(`import {\n  getAuthHeader,\n} from "../lib/supabase.ts";`, fichierPage)).toEqual(['import lib/supabase']);
    expect(importClientSupabase(`import { x } from '../lib/supabaseUtils';`, fichierPage)).toEqual([]);
    const fichierHook = path.join(SRC, 'hooks', 'useFictif.ts');
    expect(importComposant(`const m = await import('../components/A');`, fichierHook)).toEqual(['import components/A']);
    expect(importComposant(`import type { T } from '../types';`, fichierHook)).toEqual([]);
  });
});
