// Range le texte d'une dictée dans les champs du compte rendu, par règles, sans IA (30/12/2026).
//
// Deux principes, parce qu'un dossier de suivi ne supporte ni l'oubli ni l'invention :
//   - rien ne se perd : une phrase qu'aucune règle ne reconnaît va, telle quelle, dans les observations ;
//   - rien ne se devine : au moindre doute (« fatiguée mais de bonne humeur »), le champ reste vide et la phrase est
//     gardée. Le praticien relit toujours avant d'enregistrer.
import type { HumeurPatient, ProgressionSeance } from '../types/seance';
import { parleDeDouleur } from './douleurSignalee';

export interface ExerciceDicte {
  nom: string;
  series: number | null;
  repetitions: number | null;
  dureeSecondes: number | null;
  /** Le reste de ce qui a été dit de l'exercice (« avec appui sur la table »). */
  commentaire: string;
}

export interface DicteeRangee {
  dureeMinutes: number | null;
  exercices: ExerciceDicte[];
  observations: string;
  douleurs: string;
  humeur: HumeurPatient | null;
  progression: ProgressionSeance | null;
  attention: string;
  prochaineFois: string;
}

const UNITES = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize'];
const DIZAINES: Record<string, number> = { vingt: 20, trente: 30, quarante: 40, cinquante: 50, soixante: 60 };

/** « trois séries », « quarante-cinq minutes » : nombres écrits en lettres, seulement devant une unité. */
function chiffrer(texte: string): string {
  const u = UNITES.slice(1).concat('une').join('|');
  const d = Object.keys(DIZAINES).join('|');
  const nombre = `(?:(?:${d})(?:[- ](?:et[- ])?(?:${u}))?|dix-(?:sept|huit|neuf)|${u})`;
  const valeur = (mot: string): number => {
    const m = mot.toLowerCase();
    if (m === 'une') return 1;
    if (UNITES.includes(m)) return UNITES.indexOf(m);
    const [tete, ...reste] = m.split(/[- ](?:et[- ])?/);
    return (DIZAINES[tete] ?? UNITES.indexOf(tete)) + (reste.length ? valeur(reste.join('-')) : 0);
  };
  return texte
    .replace(new RegExp(`(^|[^\\p{L}-])(${nombre})(?=\\s+(?:séries?|fois|répétitions?|secondes?|minutes?)(?![\\p{L}]))`, 'giu'), (_, a: string, n: string) => a + valeur(n))
    .replace(new RegExp(`((?:séries? (?:de|à)|fois) )(${nombre})(?![\\p{L}-])`, 'giu'), (_, a: string, n: string) => a + valeur(n));
}

/** Mots de métier que la reconnaissance vocale écorche, relevés dans les essais du 30/12/2026. */
export function corrigerTermes(texte: string): string {
  return texte
    .replace(/(équilibre\s+)y[aeiou]+n\w*[\s-]+(?:et\s+)?p[aeiou]\w*/giu, '$1unipodal')
    .replace(/(équilibre\s+)y[aeiou]+nn?\w*p[aeiou]\w*/giu, '$1unipodal')
    .replace(/(^|[^\p{L}])t[aeiouy]\w{1,3}[\s-](?:up|o\w{1,3})[\s-](?:(?:and|&)[\s-])?go(?![\p{L}])/giu, '$1Timed Up and Go')
    .replace(/levaires?( de chaise)/giu, 'levers$1')
    // « genou droit » entendu « genou 3 ». Le côté compte trop pour être corrigé sans le dire.
    .replace(/(?<![\p{L}])(genou|coude|pied|bras|poignet|mollet) (?:3|trois)(?![\p{L}\d])/giu, '$1 droit (à vérifier)');
}

const simple = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
// Pluriels et petits mots ne distinguent pas deux exercices.
const cle = (t: string) => simple(t).split(' ').filter(m => !['le', 'la', 'les', 'l', 'de', 'des', 'du', 'd', 'un', 'une', 'sur', 'en'].includes(m)).map(m => m.replace(/(?<=\w{3})[sx]$/, '')).join(' ');

function distance(a: string, b: string): number {
  let ligne = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const suite = [i];
    for (let j = 1; j <= b.length; j++) suite[j] = Math.min(ligne[j] + 1, suite[j - 1] + 1, ligne[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    ligne = suite;
  }
  return ligne[b.length];
}

/** Nom exact de l'exercice du programme s'il est très proche de ce qui a été dit ; sinon, les mots du praticien. */
function nomConnu(dit: string, connus: readonly string[]): string {
  const d = cle(dit);
  const proches = connus.map(nom => ({ nom, ecart: distance(d, cle(nom)) / Math.max(d.length, cle(nom).length, 1) })).sort((a, b) => a.ecart - b.ecart);
  return proches[0] && proches[0].ecart <= 0.2 ? proches[0].nom : dit;
}

const majuscule = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const rogner = (t: string) => t.replace(/^[\s,;:.–-]+|[\s,;:.–-]+$/g, '');
/** Retire « on a fait », « puis », « des »… devant le nom d'un exercice. Vide si le morceau n'était que cela. */
function nomSeul(t: string): string {
  const amorce = /^(?:(?:et|puis|ensuite|après|enfin|(?:on|il|elle|nous) (?:a|ont|avons)?\s*(?:fait|refait|travaillé|commencé par|terminé par|fini par)|fait|des?|du|les?|la|ses|son|sa)(?=\s|$)|[dl]['’])\s*/iu;
  let reste = rogner(t);
  while (amorce.test(reste)) reste = rogner(reste.replace(amorce, ''));
  return reste;
}

/** Un exercice par morceau de phrase, ou null si le morceau n'en décrit pas un. */
function lireExercice(morceau: string, connus: readonly string[]): ExerciceDicte | null {
  // « passé à 11 secondes », « en 6 minutes » : un résultat ou un délai, pas un exercice.
  if (!/séries?/iu.test(morceau) && /(?<![\p{L}])(?:à|en|de|dans|après|les) \d+ (?:secondes?|minutes?)/iu.test(morceau)) return null;
  let reste = morceau;
  const prendre = (motif: RegExp): number | null => {
    const m = motif.exec(reste);
    if (!m) return null;
    reste = `${reste.slice(0, m.index)} ¦ ${reste.slice(m.index + m[0].length)}`;
    return Number(m[1]);
  };
  // « 3 séries de 10 » ou « 3 fois 10 » ; le second nombre entier, et jamais une durée (« 3 séries de 30 secondes »).
  const seriesDe = /(\d+)\s+(?:séries?\s+(?:de|à)|fois)\s+(\d+)(?!\d|\s*(?:secondes?|minutes?))(?:\s+(?:répétitions?|fois))?/iu.exec(reste);
  let series: number | null;
  let repetitions: number | null;
  if (seriesDe) {
    series = Number(seriesDe[1]); repetitions = Number(seriesDe[2]);
    reste = `${reste.slice(0, seriesDe.index)} ¦ ${reste.slice(seriesDe.index + seriesDe[0].length)}`;
  } else {
    series = prendre(/(\d+)\s+séries?(?:\s+de)?(?![\p{L}])/iu);
    repetitions = prendre(/(\d+)\s+(?:répétitions?|fois)(?![\p{L}])/iu);
  }
  const secondes = prendre(/(?:pendant\s+)?(\d+)\s+secondes?(?![\p{L}])/iu);
  const minutes = secondes === null ? prendre(/(?:pendant\s+)?(\d+)\s+minutes?(?![\p{L}])/iu) : null;
  if (series === null && repetitions === null && secondes === null && minutes === null) return null;

  // Le nom est le premier bout de texte qui tient debout ; tout le reste devient le commentaire.
  const bouts = reste.split(/[¦,;]/).map(rogner);
  const rang = bouts.findIndex(b => /\p{L}{3}/u.test(nomSeul(b)));
  const dit = rang < 0 ? '' : nomSeul(bouts[rang]);
  const suite = bouts.slice(rang + 1).filter(b => /\p{L}/u.test(b));
  if (!dit || dit.split(/\s+/).length > 8) return null;
  return { nom: majuscule(nomConnu(dit, connus)), series, repetitions, dureeSecondes: secondes ?? (minutes === null ? null : minutes * 60), commentaire: suite.join(', ') };
}

const NIE = '(?:pas|plus|jamais|aucune?)\\s+(?:\\p{L}+\\s+){0,2}';
const contient = (p: string, motif: string) => new RegExp(`(?<![\\p{L}])(?:${motif})`, 'iu').test(p) 
  && !new RegExp(`(?:${NIE}|(?<![\\p{L}])ne\\s+(?:\\p{L}+\\s+)?|(?<![\\p{L}])n['’])(?:${motif})`, 'iu').test(p);

function humeurDe(texte: string): HumeurPatient | null {
  const trouvees: HumeurPatient[] = [];
  if (contient(texte, 'fatiguée?(?![\\p{L}])|épuisée?(?![\\p{L}])')) trouvees.push('fatigué');
  if (contient(texte, 'en pleine forme|très bonne humeur|très en forme')) trouvees.push('très bien');
  else if (contient(texte, 'bonne humeur|en forme')) trouvees.push('bien');
  return trouvees.length === 1 ? trouvees[0] : null;
}

function progressionDe(texte: string): ProgressionSeance | null {
  const trouvees: ProgressionSeance[] = [];
  if (contient(texte, 'progresse|en progrès|en progression|s[\'’]améliore')) trouvees.push('en progrès');
  if (contient(texte, 'régresse|en régression|a perdu en')) trouvees.push('régression');
  if (contient(texte, '(?:reste|est|état|globalement)\\s+stable')) trouvees.push('stable');
  return trouvees.length === 1 ? trouvees[0] : null;
}

export function rangerDictee(brut: string, exercicesConnus: readonly string[] = []): DicteeRangee {
  const texte = chiffrer(corrigerTermes(brut.replace(/\s+/g, ' ').trim()))
    // « La prochaine fois... prévoir » : une hésitation n'est pas une fin de phrase.
    .replace(/(?:\.{2,}|…)\s*(?=\p{Ll})/gu, ', ')
    .replace(/^(.*)$/s, t => t.replace(/\s+,/g, ','));
  // « Séance d'une heure » ; « une heure et demie » n'est pas deviné.
  const uneHeure = /séance (?:de |d['’])(?:une|1) heure(?!\s+(?:et|\d|trente|quinze|quarante))/iu.test(texte);
  const phrases = texte.split(/(?<=[.!?…])\s+/).filter(p => /[\p{L}\d]/u.test(p));

  const r: DicteeRangee = { dureeMinutes: uneHeure ? 60 : null, exercices: [], observations: '', douleurs: '', humeur: humeurDe(texte), progression: progressionDe(texte), attention: '', prochaineFois: '' };
  const tas = { observations: [] as string[], douleurs: [] as string[], attention: [] as string[], prochaineFois: [] as string[] };

  phrases.forEach((phrase, i) => {
    if (/(?<![\p{L}])(?:prochaine (?:fois|séance)|séance prochaine|à prévoir)(?![\p{L}])/iu.test(phrase)) return void tas.prochaineFois.push(phrase);
    if (parleDeDouleur(phrase)) return void tas.douleurs.push(phrase);
    if (/^(?:attention|à surveiller|point d['’]attention|vigilance)(?![\p{L}])/iu.test(phrase)) return void tas.attention.push(phrase);

    // Durée de la séance : au début de la dictée seulement, une autre durée est celle d'un exercice.
    const duree = i < 2 ? /(\d+)\s+minutes?(?![\p{L}])/iu.exec(phrase) : null;
    const dureeSeule = duree && (/séance/i.test(phrase) || /^\s*\d+\s+minutes?[.!]?\s*$/iu.test(phrase));
    if (dureeSeule && r.dureeMinutes === null && !/séries?/i.test(phrase)) {
      r.dureeMinutes = Number(duree[1]);
      if (!/^\s*\d+\s+minutes?[.!]?\s*$/iu.test(phrase)) tas.observations.push(phrase);
      return;
    }

    const morceaux = phrase.replace(/[.!?…]+$/, '').split(/,?\s+(?:et\s+)?(?:puis|ensuite)\s+|(?:,|\s+et)\s+(?=\d+\s+séries?)/iu);
    const lus = morceaux.map(m => lireExercice(m, exercicesConnus));
    // Tout ou rien : un morceau non compris garde la phrase entière dans les observations, avec les exercices trouvés.
    r.exercices.push(...lus.filter(e => e !== null));
    if (lus.some(e => e === null)) tas.observations.push(phrase);
  });

  for (const k of Object.keys(tas) as (keyof typeof tas)[]) r[k] = tas[k].join(' ');
  return r;
}
