import type { Bilan, Contrat, Participant, Programme, ProgrammeV2, Structure } from '../types';
import { EXERCICES_BASE } from '../data/exercices';
import { programmeV2Actif } from '../lib/programmeActifV2';
import { computeTinettiScores, tinettiRisque } from '../data/tinetti';
import type { ChampFormulaire } from './detecterTypeTemplate';
import { MARQUEURS, identiteDe, libelleAgeIA, masquerIdentiteConnue, versParticipantIA, type ParticipantIA } from './pseudonymiserIA';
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

function buildProgrammeText(programme: Programme | null, programmesV2: ProgrammeV2[]): string {
  if (!programme) return 'Aucun programme actif';
  // Un programme créé via V2 (ProgrammePage.tsx, seul chemin de création
  // actuel) laisse `programme.exercices` (V1) vide — voir
  // lib/programmeActifV2.ts. Les noms d'exercices V2 sont déjà portés par
  // chaque exercice de séance, aucun catalogue à consulter pour eux.
  const progV2 = programmeV2Actif(programme, programmesV2);
  const exercices = progV2
    ? progV2.seances.flatMap(s => s.exercices.map(e => e.nom))
    : programme.exercices
        .map(e => EXERCICES_BASE.find(ex => ex.id === e.exerciceId)?.nom)
        .filter((nom): nom is string => !!nom);
  return [
    `Titre : ${programme.titre}`,
    `Objectif : ${programme.objectif || 'non renseigné'}`,
    exercices.length ? `Exercices principaux : ${exercices.join(', ')}` : null,
  ].filter(Boolean).join('\n');
}

interface ApercuDonneesPatient {
  nbBilans: number;
  dernierBilanDate: string | null;
  aProgression: boolean;
  nbSeancesRealisees: number | null;
  aObjectifs: boolean;
  aProgrammeActif: boolean;
  avertissements: string[];
}

export function analyserDonneesDisponibles(
  patient: Participant,
  contratActif: Contrat | null,
  programmeActif: Programme | null,
  progression?: ProgressionContrat,
): ApercuDonneesPatient {
  const sortedBilans = [...patient.bilans].sort((a, b) => b.date.localeCompare(a.date));
  const dernierBilan = sortedBilans[0] ?? null;
  const aObjectifs = !!(patient.objectifsPatient && (Array.isArray(patient.objectifsPatient) ? patient.objectifsPatient.length > 0 : patient.objectifsPatient.trim().length > 0))
    || !!dernierBilan?.objectifsSuivants?.trim();

  const avertissements: string[] = [];
  if (sortedBilans.length === 0) avertissements.push('Aucun bilan enregistré — le compte rendu sera incomplet.');
  if (!contratActif) avertissements.push('Aucun contrat de suivi actif — assiduité et organisation des séances non disponibles.');
  if (!programmeActif) avertissements.push('Aucun programme d\'exercices actif.');
  if (!aObjectifs) avertissements.push('Aucun objectif renseigné pour ce bénéficiaire.');

  return {
    nbBilans: sortedBilans.length,
    dernierBilanDate: dernierBilan?.date ?? null,
    aProgression: sortedBilans.length >= 2,
    nbSeancesRealisees: contratActif && progression ? progression.realisees : null,
    aObjectifs,
    aProgrammeActif: !!programmeActif,
    avertissements,
  };
}

function buildDonneesPatientText(
  patient: ParticipantIA,
  contratActif: Contrat | null,
  programmeActif: Programme | null,
  programmesV2: ProgrammeV2[],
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

  return `Identité : non transmise (voir la règle IDENTITÉ ci-dessus), ${libelleAgeIA(patient.age)}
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
${buildProgrammeText(programmeActif, programmesV2)}`;
}

const REGLES_STRICTES = `RÈGLES STRICTES :
- N'invente AUCUNE donnée. Si une information attendue n'est pas disponible dans les données patient, écris "Non renseigné" à cet endroit plutôt que de la déduire ou de l'inventer.
- Ne pose aucun diagnostic médical. Ne mentionne pas de pathologie au-delà de ce qui est explicitement indiqué dans les données patient.
- N'extrapole pas de conclusion clinique non étayée par les chiffres fournis.
- Ton sobre et professionnel, adapté à un document médico-social. Pas d'emojis.
- Cite les valeurs exactes des tests quand tu en parles.`;

function libelleTypeChamp(champ: ChampFormulaire): string {
  if (champ.type === 'checkbox') return 'case à cocher — réponds "Oui" ou "Non"';
  if (champ.type === 'radio') return `bouton radio${champ.options?.length ? ` — options possibles : ${champ.options.join(', ')}` : ''}`;
  if (champ.type === 'dropdown') return `liste déroulante${champ.options?.length ? ` — options possibles : ${champ.options.join(', ')}` : ''}`;
  if (champ.type === 'text') return 'champ texte';
  return 'champ';
}

/** Prompt pour le remplissage d'un PDF AcroForm : Claude renvoie un JSON { nomChamp: valeur }. */
export function buildChampsAcroFormPrompt(opts: {
  champs: ChampFormulaire[];
  patient: Participant;
  structure: Structure;
  contratActif: Contrat | null;
  programmeActif: Programme | null;
  programmesV2: ProgrammeV2[];
  /** Comptée dans l'agenda (src/lib/progressionContrat.ts) ; absente : « non disponible ». */
  progression?: ProgressionContrat;
}): string {
  const { champs, patient, structure, contratActif, programmeActif, programmesV2, progression } = opts;
  const listeChamps = champs.map(c => `- "${c.nom}" (${libelleTypeChamp(c)})`).join('\n');
  // Titres de programmes générés avant la pseudonymisation : ils peuvent
  // porter le prénom (« Programme Équilibre Jeanne »).
  const identite = identiteDe(patient);
  const programmeMasque = programmeActif
    ? { ...programmeActif, titre: masquerIdentiteConnue(programmeActif.titre, identite), objectif: masquerIdentiteConnue(programmeActif.objectif, identite) }
    : null;
  const programmesV2Masques = programmesV2.map(p => ({ ...p, nom: masquerIdentiteConnue(p.nom, identite) }));

  return `Tu es l'assistant d'un enseignant en Activité Physique Adaptée (APA) qui exerce en libéral et intervient auprès de structures (EHPAD, centres, associations).

On te donne la liste des champs d'un formulaire PDF utilisé par une structure, et les données réelles disponibles pour un patient suivi par cet enseignant.

Ta tâche : pour chaque champ listé ci-dessous, indiquer la valeur à y inscrire à partir des données du patient.

${REGLES_STRICTES}
- Si une donnée manque pour un champ, utilise la valeur "Non renseigné" (ou "Non" pour une case à cocher).
- IDENTITÉ : le nom, le prénom et la date de naissance du patient ne te sont pas transmis ; ils seront inscrits automatiquement à partir de marqueurs. Pour un champ qui demande le nom, réponds exactement ${MARQUEURS.nom} ; le prénom : ${MARQUEURS.prenom} ; le nom et le prénom ensemble : ${MARQUEURS.beneficiaire} ; la date de naissance : ${MARQUEURS.dateNaissance}. Dans un texte libre, écris "le bénéficiaire" ou ces marqueurs, jamais un nom inventé.
- Réponds UNIQUEMENT avec un objet JSON de la forme { "nomDuChamp": "valeur" }, une entrée pour chaque champ listé ci-dessous, rien d'autre avant ou après.

═══════════════════════════════════════
CHAMPS DU FORMULAIRE — ${structure.nom}
═══════════════════════════════════════
${listeChamps}

═══════════════════════════════════════
DONNÉES DU PATIENT
═══════════════════════════════════════
${buildDonneesPatientText(versParticipantIA(patient), contratActif, programmeMasque, programmesV2Masques, progression)}`;
}
