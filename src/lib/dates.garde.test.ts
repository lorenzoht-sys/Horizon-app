// Garde en cliquet contre les dates « du jour » calculées en UTC (lot Q-02,
// audit externe de décembre 2026, §4.1 du rapport front).
//
// Pourquoi : l'application est utilisée en France. `toISOString()` renvoie
// l'instant en UTC ; en garder les 10 premiers caractères donne la date UTC,
// c'est-à-dire LA VEILLE entre 0 h et 1 h (hiver) ou 2 h (été) à Paris. Et
// `new Date(a, m, 0).toISOString()` (minuit local du dernier jour du mois)
// recule d'un jour à toute heure. Le helper à utiliser pour « aujourd'hui »
// est `aujourdhui()` (src/lib/dates.ts).
//
// 64 occurrences existaient dans src/ le 2026-12-10 ; les dernières dates du jour ont été
// corrigées le 2026-12-24. La liste blanche ci-dessous GÈLE ce qui reste, fichier par
// fichier et en nombre (pas en numéro de ligne, pour survivre aux éditions
// voisines). Le cliquet ne tourne que dans un sens :
//   - toute occurrence hors liste, ou en plus du compte prévu → échec ;
//   - un fichier qui en compte MOINS que prévu → échec aussi, pour forcer à
//     resserrer la liste dans le même commit que la correction.
// Ce qui reste est voulu : des dates construites en UTC, relues en UTC.
//
// Limite connue : seules les formes chaînées sont détectées. Un
// `const d = new Date(a, m, 0); … d.toISOString().slice(0, 10)` est attrapé
// par le motif `slice`, mais un `toISOString()` dont le résultat est découpé
// plus loin (variable intermédiaire) ne l'est pas.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('..', import.meta.url));

// Chaque motif est global ; `\s*` tolère espaces et retours à la ligne entre
// les maillons de la chaîne.
const MOTIFS: RegExp[] = [
  /toISOString\s*\(\s*\)\s*\.\s*slice\s*\(\s*0\s*,\s*10\s*\)/g,
  /toISOString\s*\(\s*\)\s*\.\s*substring\s*\(\s*0\s*,\s*10\s*\)/g,
  /toISOString\s*\(\s*\)\s*\.\s*split\s*\(\s*['"`]T['"`]\s*\)/g,
  /new\s+Date\s*\(\s*[^(),]+,\s*[^(),]+,\s*0\s*\)\s*\.\s*toISOString/g,
];

interface EntreeListeBlanche {
  fichier: string; // relatif à src/
  occurrences: number;
  pourquoi: string;
}

// Les lignes citées dans `pourquoi` sont celles du
// 2026-12-10, à titre indicatif seulement.
const LISTE_BLANCHE: EntreeListeBlanche[] = [
  // La date est construite en UTC (Date.UTC, suffixe Z) ou
  // à midi local ; la relire en UTC est voulu. À ne pas « corriger ».
  { fichier: 'utils/horaires.ts', occurrences: 1, pourquoi: 'jourUTCVersChaine, jours manipulés en UTC (:288)' },
  { fichier: 'lib/statistiques.ts', occurrences: 1, pourquoi: 'ajouterJours sur Date.UTC (:32)' },
  { fichier: 'lib/tarifsContrats.ts', occurrences: 1, pourquoi: 'jourPrecedent sur Date.UTC (:58)' },
  { fichier: 'lib/obligations.ts', occurrences: 1, pourquoi: 'fin de mois sur Date.UTC (:111)' },
  { fichier: 'lib/tableauDeBord.ts', occurrences: 1, pourquoi: 'échéance sur Date.UTC (:69)' },
  { fichier: 'components/participant/SectionSuiviBilans.tsx', occurrences: 1, pourquoi: 'dansUnMois sur Date.UTC à partir de dateCivileParis (:23)' },
  { fichier: 'utils/excelImport.ts', occurrences: 1, pourquoi: 'numéro de série Excel, instant UTC (:55)' },
];

/** Positions (index de « toISOString ») des occurrences d'un texte, dédoublonnées entre motifs. */
function occurrences(texte: string): number[] {
  const positions = new Set<number>();
  for (const motif of MOTIFS) {
    for (const m of texte.matchAll(motif)) {
      positions.add(m.index + m[0].indexOf('toISOString'));
    }
  }
  return [...positions].sort((x, y) => x - y);
}

function ligneDe(texte: string, index: number): number {
  return texte.slice(0, index).split('\n').length;
}

/** Occurrences par fichier (relatif à src/), avec leurs numéros de ligne pour les messages. */
function scanner(): Map<string, number[]> {
  const resultat = new Map<string, number[]>();
  const parcourir = (d: string) => {
    for (const nom of fs.readdirSync(d)) {
      const p = path.join(d, nom);
      if (fs.statSync(p).isDirectory()) { parcourir(p); continue; }
      if (!/\.(ts|tsx)$/.test(nom) || /\.test\.tsx?$/.test(nom)) continue;
      const texte = fs.readFileSync(p, 'utf8');
      const trouvees = occurrences(texte);
      if (trouvees.length > 0) {
        resultat.set(path.relative(SRC, p).split(path.sep).join('/'), trouvees.map(i => ligneDe(texte, i)));
      }
    }
  };
  parcourir(SRC);
  return resultat;
}

function attenduParFichier(): Map<string, number> {
  const attendu = new Map<string, number>();
  for (const e of LISTE_BLANCHE) attendu.set(e.fichier, (attendu.get(e.fichier) ?? 0) + e.occurrences);
  return attendu;
}

describe('détection des motifs de date UTC', () => {
  it.each([
    ['new Date().toISOString().slice(0, 10)'],
    ['d.toISOString().slice(0,10)'],
    ['d.toISOString()\n    .slice( 0 , 10 )'],
    ['d.toISOString().substring(0, 10)'],
    ["d.toISOString().split('T')[0]"],
    ['d.toISOString().split("T")[0]'],
    ['new Date(annee, mois + 1, 0).toISOString()'],
  ])('détecte %j', (code) => {
    expect(occurrences(code)).toHaveLength(1);
  });

  it.each([
    ['new Date().toISOString()'],
    ['dateCivileParis()'],
    ['d.toISOString().slice(0, 7)'],
    ['iso.slice(0, 10)'],
    ['new Date(Date.UTC(a, m, 0))'],
  ])("ignore %j", (code) => {
    expect(occurrences(code)).toEqual([]);
  });

  it('compte une seule fois new Date(a, m, 0).toISOString().slice(0, 10)', () => {
    expect(occurrences('new Date(a, m, 0).toISOString().slice(0, 10)')).toHaveLength(1);
  });
});

describe('garde en cliquet des dates UTC dans src/', () => {
  const actuel = scanner();
  const attendu = attenduParFichier();

  it('la liste blanche ne cite que des fichiers existants', () => {
    const absents = [...attendu.keys()].filter(f => !fs.existsSync(path.join(SRC, f)));
    expect(absents).toEqual([]);
  });

  it("aucune occurrence nouvelle (utiliser dateCivileParis() de src/lib/tarifsContrats.ts pour « aujourd'hui »)", () => {
    const nouvelles: string[] = [];
    for (const [fichier, lignes] of actuel) {
      const prevu = attendu.get(fichier) ?? 0;
      if (lignes.length > prevu) {
        nouvelles.push(`src/${fichier} : ${lignes.length} occurrence(s) pour ${prevu} autorisée(s), lignes ${lignes.join(', ')}`);
      }
    }
    expect(nouvelles).toEqual([]);
  });

  it('la liste blanche est resserrée dès qu’une occurrence disparaît', () => {
    const aResserrer: string[] = [];
    for (const [fichier, prevu] of attendu) {
      const trouve = actuel.get(fichier)?.length ?? 0;
      if (trouve < prevu) {
        aResserrer.push(`src/${fichier} : ${trouve} occurrence(s) pour ${prevu} dans la liste blanche, abaisser le compte`);
      }
    }
    expect(aResserrer).toEqual([]);
  });

  it('le total gelé est de 7 occurrences (64 au 2026-12-10)', () => {
    // Ce compte ne doit que baisser : le mettre à jour avec la liste blanche.
    // 33 → 7 le 2026-12-24 : les dernières dates du jour passent par src/lib/dates.ts.
    // 64 → 56 le 2026-12-14 : le retrait de l'ébauche factures_suivi (#271) a
    // supprimé les 8 occurrences de useFactures, StatsPage et StructureDetail.
    // 46 → 45 le 2026-12-22 : export JSON jamais appelé, retiré de useParticipants.
    // 45 → 41 le 2026-12-26 : ancien format des programmes, création passée en base (creer_programme).
    // 47 → 46 le 2026-12-22 : consentement du formulaire téléphone, retiré avec lui.
    // 56 → 47 le 2026-12-20 : dates des contrats et de l'agenda passées par src/lib/dates.ts
    // (horaires, ContratsTab, ContratNouveauPage, agendaCommun, repriseContrat).
    const total = LISTE_BLANCHE.reduce((s, e) => s + e.occurrences, 0);
    expect(total).toBe(7);
  });
});
