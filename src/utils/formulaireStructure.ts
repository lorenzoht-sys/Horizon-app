// Formulaire PDF d'une structure (EHPAD, association…) rempli par le praticien : l'identité est inscrite d'office, le
// reste se saisit avec le résumé du dossier sous les yeux. Jusqu'au 30/12/2026, une IA proposait toutes les valeurs ;
// elle a été retirée de l'application (données de santé envoyées hors de l'hébergement HDS).
import type { Bilan, Contrat, Participant, ProgrammeV2 } from '../types';
import { computeTinettiScores, tinettiRisque } from '../data/tinetti';
import type { ChampFormulaire } from './detecterTypeTemplate';
import { libelleAge } from '../lib/age';
import { distanceTm6, resultatTm6 } from '../lib/tm6';
import type { ProgressionContrat } from '../lib/progressionContrat';

function fmtDate(d: string): string {
  return new Date(d + (d.includes('T') ? '' : 'T12:00')).toLocaleDateString('fr-FR', {
    day: 'numeric', month: 'long', year: 'numeric',
  });
}

function buildBilanText(bilan: Bilan): string {
  const lines: string[] = [];
  if (bilan.tug3m != null)              lines.push(`TUG 3m : ${bilan.tug3m}s`);
  if (bilan.chairStand30 != null)       lines.push(`Chair Stand 30s : ${bilan.chairStand30} rép.`);
  if (bilan.handGrip.droite != null)    lines.push(`HandGrip D : ${bilan.handGrip.droite} kg`);
  if (bilan.handGrip.gauche != null)    lines.push(`HandGrip G : ${bilan.handGrip.gauche} kg`);
  if (bilan.equilibre.droite != null)   lines.push(`Équilibre unipodal D : ${bilan.equilibre.droite}s`);
  if (bilan.equilibre.gauche != null)   lines.push(`Équilibre unipodal G : ${bilan.equilibre.gauche}s`);
  if (bilan.souplesse.valeur != null)   lines.push(`Souplesse : ${bilan.souplesse.valeur}cm`);
  if (resultatTm6(bilan.tm6).valeur != null) lines.push(`Test de marche 6 minutes (${resultatTm6(bilan.tm6).modeLabel}) : ${resultatTm6(bilan.tm6).texte}`);
  const tinetti = computeTinettiScores(bilan.tinetti);
  if (tinetti?.complet) lines.push(`Tinetti POMA : ${tinetti.scoreTotal}/28 — ${tinettiRisque(tinetti.scoreTotal).label}`);
  if (bilan.memoire.scoreImmediat != null) lines.push(`Mémoire immédiate : ${bilan.memoire.scoreImmediat}/5`);
  if (bilan.memoire.scoreDiffere != null)  lines.push(`Mémoire différée : ${bilan.memoire.scoreDiffere}/5`);
  if (bilan.interpretationIA?.textePro)    lines.push(`Interprétation : ${bilan.interpretationIA.textePro}`);
  return lines.join('\n') || 'Aucun score renseigné';
}

function buildEvolution(ancien: Bilan, recent: Bilan): string {
  const lines: string[] = [];
  function cmp(label: string, a: number | null, b: number | null, lowerIsBetter = false) {
    if (a == null || b == null) return;
    const diff = b - a;
    const improved = lowerIsBetter ? diff < 0 : diff > 0;
    lines.push(`${label} : ${a} → ${b} (${diff > 0 ? '+' : ''}${diff}, ${improved ? 'favorable' : diff === 0 ? 'stable' : 'à surveiller'})`);
  }
  cmp('TUG 3m', ancien.tug3m, recent.tug3m, true);
  cmp('Chair Stand', ancien.chairStand30, recent.chairStand30);
  cmp('HandGrip D', ancien.handGrip.droite, recent.handGrip.droite);
  cmp('Équilibre D', ancien.equilibre.droite, recent.equilibre.droite);
  cmp('Souplesse', ancien.souplesse.valeur, recent.souplesse.valeur);
  cmp('TM6', distanceTm6(ancien.tm6), distanceTm6(recent.tm6));
  return lines.join('\n') || 'Données insuffisantes pour calculer une évolution';
}

function buildProgrammesText(programmes: readonly ProgrammeV2[]): string {
  return programmes.map(buildProgrammeText).join('\n\n') || 'Aucun programme actif';
}

function buildProgrammeText(programme: ProgrammeV2): string {
  const exercices = programme.seances.flatMap(s => s.exercices.map(e => e.nom));
  return [
    `Titre : ${programme.nom}`,
    `Objectif : ${programme.objectif || 'non renseigné'}`,
    exercices.length ? `Exercices principaux : ${exercices.join(', ')}` : null,
  ].filter(Boolean).join('\n');
}

/** Ce que le dossier contient d'utile pour remplir le formulaire, à relire et recopier. */
export function resumeDossier(
  patient: Participant,
  contratActif: Contrat | null,
  programmes: readonly ProgrammeV2[],
  progression?: ProgressionContrat,
): string {
  const sortedBilans = [...patient.bilans].sort((a, b) => b.date.localeCompare(a.date));
  const dernierBilan = sortedBilans[0] ?? null;
  const bilanInitial = sortedBilans.length > 1 ? sortedBilans[sortedBilans.length - 1] : null;

  const objectifs = [
    patient.objectifsPatient
      ? `Objectifs patient : ${Array.isArray(patient.objectifsPatient) ? patient.objectifsPatient.join(', ') : patient.objectifsPatient}`
      : null,
    dernierBilan?.objectifsSuivants ? `Objectifs suivants (dernier bilan) : ${dernierBilan.objectifsSuivants}` : null,
  ].filter(Boolean).join('\n') || 'Non renseigné';

  return `Âge : ${libelleAge(patient.dateNaissance)}
Pathologie principale : ${patient.pathologie || 'non renseignée'}

${dernierBilan ? `DERNIER BILAN — ${fmtDate(dernierBilan.date)} (${dernierBilan.type === 'initial' ? 'initial' : `T${dernierBilan.trimestre}`})
${buildBilanText(dernierBilan)}` : 'Aucun bilan enregistré.'}

${bilanInitial && dernierBilan ? `PROGRESSION (${fmtDate(bilanInitial.date)} → ${fmtDate(dernierBilan.date)})
${buildEvolution(bilanInitial, dernierBilan)}` : 'Progression non disponible (un seul bilan ou moins).'}

SÉANCES
${contratActif
  ? `Séances réalisées : ${progression ? `${progression.realisees} (${progression.aVenir} encore planifiée${progression.aVenir > 1 ? 's' : ''})` : 'non disponible'}
Période : du ${fmtDate(contratActif.dateDebut)}${contratActif.dureeIndeterminee ? '' : ` au ${fmtDate(contratActif.dateFin)}`}
Fréquence : ${contratActif.nbSeancesSemaine} séance${contratActif.nbSeancesSemaine > 1 ? 's' : ''}/semaine · ${contratActif.dureeMinutes} minutes par séance`
  : 'Non renseigné — aucun contrat de suivi actif.'}

OBJECTIFS
${objectifs}

PROGRAMME EN COURS
${buildProgrammesText(programmes)}`;
}

const sansAccent = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const PERSONNE = ['beneficiaire', 'patient', 'patiente', 'usager', 'resident', 'residente', 'adherent', 'participant'];
const LIAISON = ['du', 'de', 'la', 'le', 'l', 'd', 'et', 'famille', 'usage', 'champ', 'texte', 'text', 'nee'];

/**
 * Valeurs de départ, par nom de champ. Seulement l'identité, et seulement quand le nom du champ ne laisse pas de doute :
 * « Nom du médecin » ou « Nom de la structure » restent vides. Un champ vide se remplit, une erreur ne se voit pas.
 */
export function valeursDeDepart(champs: readonly ChampFormulaire[], patient: Pick<Participant, 'nom' | 'prenom' | 'dateNaissance'>): Record<string, string> {
  const naissance = patient.dateNaissance ? patient.dateNaissance.slice(0, 10).split('-').reverse().join('/') : '';
  return Object.fromEntries(champs.map(({ nom, type }) => {
    if (type !== 'text') return [nom, ''];
    // « NomPrenom », « nom_prenom », « Nom / Prénom » : mêmes mots.
    const mots = sansAccent(nom.replace(/([a-zà-ÿ])([A-ZÀ-Ý])/g, '$1 $2')).split(/[^a-z]+/).filter(Boolean);
    const utiles = [...new Set(mots.filter(m => !LIAISON.includes(m) && !PERSONNE.includes(m)))].sort().join(' ');
    if (utiles === 'nom') return [nom, patient.nom];
    if (utiles === 'prenom') return [nom, patient.prenom];
    if (utiles === 'nom prenom') return [nom, `${patient.nom} ${patient.prenom}`];
    if (utiles === 'date naissance' || utiles === 'date ne') return [nom, naissance];
    return [nom, utiles === '' && mots.some(m => PERSONNE.includes(m)) ? `${patient.nom} ${patient.prenom}` : ''];
  }));
}
