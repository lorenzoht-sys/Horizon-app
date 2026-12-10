// Garde en cliquet contre les dates « du jour » calculées en UTC (lot Q-02,
// audit externe de décembre 2026, §4.1 du rapport front).
//
// Pourquoi : l'application est utilisée en France. `toISOString()` renvoie
// l'instant en UTC ; en garder les 10 premiers caractères donne la date UTC,
// c'est-à-dire LA VEILLE entre 0 h et 1 h (hiver) ou 2 h (été) à Paris. Et
// `new Date(a, m, 0).toISOString()` (minuit local du dernier jour du mois)
// recule d'un jour à toute heure. Le helper à utiliser pour « aujourd'hui »
// est `dateCivileParis()` (src/lib/tarifsContrats.ts).
//
// Au 2026-12-10, 64 occurrences existent dans src/. On ne peut pas toutes les
// corriger d'un coup : la liste blanche ci-dessous les GÈLE, fichier par
// fichier et en nombre (pas en numéro de ligne, pour survivre aux éditions
// voisines). Le cliquet ne tourne que dans un sens :
//   - toute occurrence hors liste, ou en plus du compte prévu → échec ;
//   - un fichier qui en compte MOINS que prévu → échec aussi, pour forcer à
//     resserrer la liste dans le même commit que la correction.
// Les lots Q-31 (dates écrites en base, catégorie a) et Q-32 (affichage et
// décisions, catégorie b) la réduiront ; seule la catégorie c a vocation à
// rester.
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

type Categorie =
  | 'a: date écrite en base'
  | 'b: affichage ou décision'
  | 'c: correcte (UTC voulu)'
  | 'd: à vérifier';

interface EntreeListeBlanche {
  fichier: string; // relatif à src/
  categorie: Categorie;
  occurrences: number;
  pourquoi: string;
}

// Un même fichier peut apparaître dans plusieurs catégories : les comptes
// s'additionnent. Les lignes citées dans `pourquoi` sont celles du
// 2026-12-10, à titre indicatif seulement.
const LISTE_BLANCHE: EntreeListeBlanche[] = [
  // ── (a) Date écrite en base : la veille est persistée entre 0 h et 1 h/2 h.
  // À corriger en priorité (lot Q-31).
  { fichier: 'hooks/useContrats.ts', categorie: 'a: date écrite en base', occurrences: 1, pourquoi: 'dateCreation du contrat (:69)' },
  { fichier: 'hooks/useProgramme.ts', categorie: 'a: date écrite en base', occurrences: 1, pourquoi: 'dateCreation du programme (:59)' },
  { fichier: 'hooks/useProgrammeV2.ts', categorie: 'a: date écrite en base', occurrences: 2, pourquoi: 'date_creation et date_debut (:189-190)' },
  { fichier: 'components/participant/ParticipantForm.tsx', categorie: 'a: date écrite en base', occurrences: 2, pourquoi: 'dateCreation (:258) et date du consentement RGPD (:1317)' },
  { fichier: 'pages/mobile/ecrans/BlocConsentementMobile.tsx', categorie: 'a: date écrite en base', occurrences: 1, pourquoi: 'date du consentement RGPD (:41)' },
  { fichier: 'components/participant/formulaire/ListesSante.tsx', categorie: 'a: date écrite en base', occurrences: 1, pourquoi: "date d'arrêt par défaut (:30)" },
  { fichier: 'components/DicteePostSeance.tsx', categorie: 'a: date écrite en base', occurrences: 3, pourquoi: 'dateSeance et date du jour envoyée à la dictée (:64, :87, :200)' },
  { fichier: 'pages/espace-patient/ModeSeance.tsx', categorie: 'a: date écrite en base', occurrences: 1, pourquoi: 'séance autonome du patient (:85)' },
  { fichier: 'pages/espace-patient/EcranActivites.tsx', categorie: 'a: date écrite en base', occurrences: 1, pourquoi: 'dateTest saisi par le patient (:175)' },
  { fichier: 'pages/parametres/SectionDonnees.tsx', categorie: 'a: date écrite en base', occurrences: 1, pourquoi: 'date_creation à la restauration (:96)' },
  { fichier: 'utils/excelImport.ts', categorie: 'a: date écrite en base', occurrences: 2, pourquoi: "dates par défaut de l'import Excel (:165, :300)" },
  { fichier: 'components/bilan/BilanStepper.tsx', categorie: 'a: date écrite en base', occurrences: 1, pourquoi: 'date du bilan par défaut (:27)' },

  // ── (b) Affichage ou décision : mauvais jour affiché, borne de champ ou
  // statut calculé la nuit (lot Q-32).
  { fichier: 'hooks/useFactures.ts', categorie: 'b: affichage ou décision', occurrences: 3, pourquoi: 'bascule en_retard (:62, :91, :142)' },
  { fichier: 'pages/ParticipantProfile.tsx', categorie: 'b: affichage ou décision', occurrences: 2, pourquoi: 'contexte des bilans et « today » (:196, :218)' },
  { fichier: 'components/participant/ParticipantCard.tsx', categorie: 'b: affichage ou décision', occurrences: 1, pourquoi: 'aujourdhui (:60)' },
  { fichier: 'components/map/MapView.tsx', categorie: 'b: affichage ou décision', occurrences: 1, pourquoi: 'bilanAFaire (:58)' },
  { fichier: 'pages/espace-patient/EcranAccueil.tsx', categorie: 'b: affichage ou décision', occurrences: 1, pourquoi: 'PWA patient, today (:43)' },
  { fichier: 'pages/espace-patient/EcranActivites.tsx', categorie: 'b: affichage ou décision', occurrences: 1, pourquoi: 'PWA patient, today (:25)' },
  { fichier: 'utils/horaires.ts', categorie: 'b: affichage ou décision', occurrences: 2, pourquoi: 'valeurs par défaut de regrouperParCreneau et calculerStatutSeancesSemaine (:199, :392)' },
  { fichier: 'utils/assistantContexte.ts', categorie: 'b: affichage ou décision', occurrences: 2, pourquoi: 'fenêtre du planning réel (:129-130)' },
  { fichier: 'pages/AssistantPage.tsx', categorie: 'b: affichage ou décision', occurrences: 1, pourquoi: 'seuil du planning (:224)' },
  { fichier: 'components/bilan/BilanStepper.tsx', categorie: 'b: affichage ou décision', occurrences: 1, pourquoi: 'borne max du champ date (:238)' },
  { fichier: 'components/bilan/steps/Step1_Identity.tsx', categorie: 'b: affichage ou décision', occurrences: 1, pourquoi: 'borne max du champ date (:21)' },
  { fichier: 'components/participant/ContratsTab.tsx', categorie: 'b: affichage ou décision', occurrences: 2, pourquoi: 'borne min (:169) et today (:229)' },
  { fichier: 'pages/ContratNouveauPage.tsx', categorie: 'b: affichage ou décision', occurrences: 2, pourquoi: 'dates initiales du formulaire de contrat (:55, :59)' },
  { fichier: 'components/agenda/ModalNouveauCoursCollectif.tsx', categorie: 'b: affichage ou décision', occurrences: 1, pourquoi: 'date initiale du formulaire (:34)' },
  { fichier: 'pages/StatsPage.tsx', categorie: 'b: affichage ou décision', occurrences: 3, pourquoi: 'dernierJourMois = new Date(a, m, 0), faux à toute heure (:100, code dormant derrière EBAUCHE_FACTURATION_VISIBLE) ; date d\'envoi initiale (:204, :336)' },
  { fichier: 'pages/StructureDetail.tsx', categorie: 'b: affichage ou décision', occurrences: 2, pourquoi: 'dernierJour = new Date(y, m, 0), faux à toute heure (:26, même drapeau) ; date d\'envoi initiale (:65)' },
  { fichier: 'components/participant/ModalGenerationContrat.tsx', categorie: 'b: affichage ou décision', occurrences: 1, pourquoi: 'date de signature affichée (:49)' },
  { fichier: 'lib/agendaCommun.ts', categorie: 'b: affichage ou décision', occurrences: 1, pourquoi: 'constante TODAY figée au chargement du module, en UTC (:9)' },
  { fichier: 'hooks/useProgramme.ts', categorie: 'b: affichage ou décision', occurrences: 1, pourquoi: "getMondayISO garde l'heure courante (:12)" },

  // ── (c) Correcte : la date est construite en UTC (Date.UTC, suffixe Z) ou
  // à midi local ; la relire en UTC est voulu. À ne pas « corriger ».
  { fichier: 'utils/horaires.ts', categorie: 'c: correcte (UTC voulu)', occurrences: 1, pourquoi: 'jourUTCVersChaine, jours manipulés en UTC (:288)' },
  { fichier: 'lib/statistiques.ts', categorie: 'c: correcte (UTC voulu)', occurrences: 1, pourquoi: 'ajouterJours sur Date.UTC (:32)' },
  { fichier: 'lib/tarifsContrats.ts', categorie: 'c: correcte (UTC voulu)', occurrences: 1, pourquoi: 'jourPrecedent sur Date.UTC (:58)' },
  { fichier: 'lib/obligations.ts', categorie: 'c: correcte (UTC voulu)', occurrences: 1, pourquoi: 'fin de mois sur Date.UTC (:111)' },
  { fichier: 'lib/controleFacturation.ts', categorie: 'c: correcte (UTC voulu)', occurrences: 2, pourquoi: 'fin de mois et veille sur Date.UTC (:123, :125)' },
  { fichier: 'lib/tableauDeBord.ts', categorie: 'c: correcte (UTC voulu)', occurrences: 1, pourquoi: 'échéance sur Date.UTC (:69)' },
  { fichier: 'components/participant/SectionSuiviBilans.tsx', categorie: 'c: correcte (UTC voulu)', occurrences: 1, pourquoi: 'dansUnMois sur Date.UTC à partir de dateCivileParis (:23)' },
  { fichier: 'utils/repriseContrat.ts', categorie: 'c: correcte (UTC voulu)', occurrences: 1, pourquoi: 'date construite à T12:00 local (:40)' },
  { fichier: 'utils/excelImport.ts', categorie: 'c: correcte (UTC voulu)', occurrences: 1, pourquoi: 'numéro de série Excel, instant UTC (:55)' },

  // ── (d) À vérifier : impact jugé cosmétique (noms de fichiers d'export,
  // date de génération) ou arithmétique dont la correction reste à établir.
  { fichier: 'hooks/useParticipants.ts', categorie: 'd: à vérifier', occurrences: 1, pourquoi: 'nom du fichier de sauvegarde (:204)' },
  { fichier: 'pages/parametres/SectionDonnees.tsx', categorie: 'd: à vérifier', occurrences: 1, pourquoi: 'nom du fichier de sauvegarde (:33)' },
  { fichier: 'pages/assistant/exportPdf.ts', categorie: 'd: à vérifier', occurrences: 1, pourquoi: "nom du fichier d'export (:9)" },
  { fichier: 'components/participant/ModalGenerationContrat.tsx', categorie: 'd: à vérifier', occurrences: 1, pourquoi: 'nom du fichier PDF du contrat (:153)' },
  { fichier: 'components/structures/GenererCompteRenduModal.tsx', categorie: 'd: à vérifier', occurrences: 1, pourquoi: 'date du compte rendu généré (:108)' },
  { fichier: 'pages/espace-patient/EcranDocuments.tsx', categorie: 'd: à vérifier', occurrences: 1, pourquoi: 'date du document généré (:105)' },
  { fichier: 'components/export/DossierPDF.tsx', categorie: 'd: à vérifier', occurrences: 1, pourquoi: 'date de génération du dossier (:348)' },
  { fichier: 'pages/ContratNouveauPage.tsx', categorie: 'd: à vérifier', occurrences: 1, pourquoi: "new Date('AAAA-MM-JJ') + setFullYear puis relecture UTC (:107)" },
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

  it('le total gelé au 2026-12-10 est de 64 occurrences', () => {
    // Ce compte ne doit que baisser : le mettre à jour avec la liste blanche.
    const total = LISTE_BLANCHE.reduce((s, e) => s + e.occurrences, 0);
    expect(total).toBe(64);
  });
});
