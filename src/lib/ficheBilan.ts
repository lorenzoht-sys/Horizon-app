// Contenu de la fiche bilan PDF, pour l'enseignant ou pour le bénéficiaire (24/12/2026).
//
// Deux mises en page séparées donnaient deux listes de tests : marche de 10 m, Berg, MoCA, autonomie et douleur
// n'étaient dans aucune, et celle du bénéficiaire ne donnait qu'un côté pour les tests ajoutés ensuite. Une seule fiche
// désormais. Celle du bénéficiaire ne contient que les résultats cochés, sans l'interprétation, les notes ni les mesures
// cliniques qui les accompagnent.

import type { Bilan } from '../types';
import { computeTinettiScores, tinettiRisque } from '../data/tinetti';
import { ecartCmApley, lignesApley } from './apley';
import type { ClePartage } from './colonnesPartage';
import { libelleBorgBeneficiaire } from './formulationBienveillante';
import { MESURES, precisionMesure, texteMesure } from './mesuresBilan';
import { NOMS_TESTS_PARTAGE, testsRealises } from './partageBeneficiaire';
import { TITRES_BENEFICIAIRE } from './resultatsBeneficiaire';

export type Destinataire = 'praticien' | 'beneficiaire';
export interface CelluleFiche { test: ClePartage; titre: string; valeur?: string; lignes: string[] }

/** Tests à imprimer : ceux qui ont un résultat et, pour le bénéficiaire, seulement les cochés sur ce bilan. */
export function testsDeLaFiche(bilan: Bilan, pour: Destinataire): ClePartage[] {
  const faits = testsRealises(bilan);
  return pour === 'praticien' ? faits : faits.filter(t => bilan.visibleBeneficiaire?.[t] === true);
}

function borgPro(v: number): string {
  if (v <= 11) return 'effort faible';
  if (v <= 14) return 'effort modéré, zone cible APA';
  if (v <= 17) return 'effort élevé';
  return 'effort maximal';
}

/** Ce qui accompagne le résultat d'un test, au-delà de ses mesures. */
function complements(bilan: Bilan, test: ClePartage, pour: Destinataire): string[] {
  const pro = pour === 'praticien';
  const lignes: (string | false | null | undefined)[] = [];
  if (test === 'endurance') {
    const t = bilan.tm6;
    const valeurs = (...v: (number | null | undefined)[]) => v.map(x => x ?? '—').join(' / ');
    if (pro && (t.fcAvant != null || t.fcApres != null)) lignes.push(`FC avant / après : ${valeurs(t.fcAvant, t.fcApres)} bpm`);
    if (pro && (t.spo2Avant != null || t.spo2Apres != null || t.spo22min != null)) lignes.push(`SpO2 avant / après / 2 min : ${valeurs(t.spo2Avant, t.spo2Apres, t.spo22min)} %`);
    if (t.borgRPE != null) lignes.push(pro ? `Borg : ${t.borgRPE}/20, ${borgPro(t.borgRPE)}` : `Effort ressenti : ${libelleBorgBeneficiaire(t.borgRPE).toLowerCase()}`);
    if (pro && t.nbPauses) lignes.push(`${t.nbPauses} pause(s), ${t.dureePausesSecondes ?? 0} s d'arrêt`);
  }
  if (test === 'tinetti') {
    const s = computeTinettiScores(bilan.tinetti);
    if (pro && s?.complet) lignes.push(`Équilibre ${s.scoreEquilibre}/16, marche ${s.scoreMarche}/12`, tinettiRisque(s.scoreTotal).label);
  }
  if (test === 'apley' && pro) {
    const ecart = ecartCmApley(bilan.apley);
    if (ecart) lignes.push(`Écart entre les deux positions : ${String(ecart).replace('.', ',')} cm`);
    // Anciens bilans saisis en niveaux : le détail par côté, que le score sur 4 résume.
    if (bilan.apley && bilan.apley.cmDroiteDessus == null && bilan.apley.cmGaucheDessus == null) lignes.push(...lignesApley(bilan.apley));
    if (bilan.apley?.notes?.trim()) lignes.push(`Notes : ${bilan.apley.notes.trim()}`);
  }
  return lignes.filter((l): l is string => Boolean(l));
}

export function cellulesFiche(bilan: Bilan, pour: Destinataire): CelluleFiche[] {
  return testsDeLaFiche(bilan, pour).map(test => {
    const mesures = MESURES.flatMap(m => {
      const v = m.test === test ? m.valeur(bilan) : null;
      return v === null ? [] : [{ detail: m.detail, texte: [texteMesure(m, v), precisionMesure(m, bilan)].filter(Boolean).join(' ') }];
    });
    const titre = pour === 'praticien' ? NOMS_TESTS_PARTAGE[test] : TITRES_BENEFICIAIRE[test];
    const seule = mesures.length === 1;
    return {
      test, titre,
      ...(seule ? { valeur: mesures[0].texte } : mesures.length === 0 ? { valeur: 'à terminer' } : {}),
      lignes: [
        // « Marche », « Stepper » : dit toujours ce qui a été compté.
        ...(seule ? (test === 'endurance' && mesures[0].detail ? [mesures[0].detail] : []) : mesures.map(m => (m.detail ? `${m.detail} : ${m.texte}` : m.texte))),
        ...complements(bilan, test, pour),
      ],
    };
  });
}
