// « À savoir » sur le bénéficiaire pendant qu'on construit son programme (Pierre, 24/12/2026) : il fallait quitter la
// page et retourner dans la fiche. Rien de nouveau à saisir : la fiche, le dernier bilan et ses retours de séance.

import type { Participant } from '../types';
import { calculerNote, NORMES_SCORING } from '../data/norms';
import { getAntecedentSousLigne, getAntecedentTitre, getContreIndications } from './anamnese';
import { parleDeDouleur } from './douleurSignalee';
import { aidesMobiliteDepuis, sansEmoji } from './formulaireBeneficiaire';
import { resumeActivites } from './profilSanteActivites';
import type { RetourSeance, SeancePatientStat } from './suiviBeneficiaire';
import { LIBELLE_RAISON, seanceFaite } from './raisonsPatient';
import { texteMesure } from './mesuresBilan';
import { TESTS_TABLEAU } from './testsFonctionnels';

export interface LigneMemo {
  terme?: string;
  texte: string;
  /** alerte : à respecter ou à surveiller. */
  ton?: 'alerte' | 'moyen' | 'bon';
}
export interface RubriqueMemo { titre: string; lignes: LigneMemo[] }
export interface MemoProgramme {
  rubriques: RubriqueMemo[];
  /** Ce que la fiche ne dit pas. « Rien d'écrit » ne veut pas dire « rien à signaler ». */
  nonRenseigne: string[];
}

const NB_SEANCES_RETOUR = 5;
const NB_OBJECTIFS_PRIORITAIRES = 3;
const jour = (d: string) => new Date(`${d.slice(0, 10)}T12:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
const rempli = (s: string | null | undefined): s is string => typeof s === 'string' && s.trim() !== '';

export function memoProgramme(
  p: Participant,
  seances: readonly SeancePatientStat[] | null,
  retours: readonly RetourSeance[] | null,
): MemoProgramme {
  const a = p.anamnese;
  const bilans = [...(p.bilans ?? [])].sort((x, y) => x.date.localeCompare(y.date));
  const dernier = bilans.at(-1) ?? null;
  const profil = bilans.find(b => b.type === 'initial')?.profilEnrichi;
  const pathologies = (a?.pathologiesActuelles ?? []).filter(x => rempli(x?.nom));
  const nonRenseigne: string[] = [];

  // Précautions
  const ci = getContreIndications(p);
  const precautions: LigneMemo[] = [];
  if (ci.actif) precautions.push({ terme: 'Contre-indications', texte: ci.detail || 'oui, sans détail', ton: 'alerte' });
  else if (a?.contreIndications === 'non') precautions.push({ terme: 'Contre-indications', texte: 'aucune' });
  else nonRenseigne.push('contre-indications');
  for (const x of pathologies) {
    if (rempli(x.precautions)) precautions.push({ terme: x.nom, texte: x.precautions, ton: 'alerte' });
    if (rempli(x.limitations)) precautions.push({ terme: `${x.nom}, limitations`, texte: x.limitations });
  }
  const douleur = a?.douleurQuotidienne ?? profil?.douleursNiveau;
  if (douleur != null || rempli(profil?.douleursLocalisation)) {
    precautions.push({ terme: 'Douleur', texte: [douleur != null && `${douleur}/10 au quotidien`, profil?.douleursLocalisation].filter(Boolean).join(', '), ...((douleur ?? 0) >= 4 ? { ton: 'alerte' as const } : {}) });
  }
  if (a?.fatigueQuotidienne != null) precautions.push({ terme: 'Fatigue', texte: `${a.fatigueQuotidienne}/10 au quotidien` });
  const nbChutes = a?.chutes?.aChutes === 'oui' ? a.chutes.chutesDetail?.length ?? 0 : null;
  if (nbChutes !== null) precautions.push({ terme: 'Chutes', texte: nbChutes > 0 ? `${nbChutes} déclarée${nbChutes > 1 ? 's' : ''}` : 'oui', ton: 'alerte' });
  else if (profil?.chutes12mois) precautions.push({ terme: 'Chutes', texte: `${profil.chutes12mois} en 12 mois`, ton: 'alerte' });
  const aides = aidesMobiliteDepuis(a?.autonomie);
  if (aides.length > 0) precautions.push({ terme: 'Se déplace avec', texte: aides.join(', ') });
  if (rempli(dernier?.pointsVigilance)) precautions.push({ terme: 'Vigilance (dernier bilan)', texte: dernier.pointsVigilance, ton: 'alerte' });

  // Ses retours
  const lignesRetours = (seances ?? []).slice(0, NB_SEANCES_RETOUR).flatMap((s): LigneMemo[] => [
    ...s.remarques.map(r => ({
      terme: jour(s.dateSeance), texte: `${r.exercice}${r.realise ? '' : r.raison ? ` (passé, ${LIBELLE_RAISON[r.raison]})` : ' (passé)'}${r.texte ? ` : «\u00a0${r.texte}\u00a0»` : ''}`,
      ...(r.raison === 'douleur' || parleDeDouleur(r.texte) ? { ton: 'alerte' as const } : {}),
    })),
    ...(seanceFaite(s) ? [] : [{
      terme: jour(s.dateSeance), texte: `séance pas faite${s.raison ? `, ${LIBELLE_RAISON[s.raison]}` : ''}`, ...(s.raison === 'douleur' ? { ton: 'alerte' as const } : {}),
    }]),
    ...(rempli(s.commentairePatient) ? [{
      terme: jour(s.dateSeance), texte: `«\u00a0${s.commentairePatient}\u00a0»`, ...(parleDeDouleur(s.commentairePatient) ? { ton: 'alerte' as const } : {}),
    }] : []),
  ]);
  const retour = retours?.[0];
  if (retour) lignesRetours.push({ terme: 'Dernier effort ressenti', texte: `${retour.borgRpe}/10, le ${jour(retour.date)}`, ...(retour.borgRpe >= 8 ? { ton: 'alerte' as const } : {}) });

  // Objectifs, dans l'ordre de priorité de la fiche
  const brut = p.objectifsPatient;
  const objectifs = (Array.isArray(brut) ? brut : brut ? [brut] : []).filter(rempli).map((o, i) => ({ terme: `${i + 1}`, texte: sansEmoji(o) + (i >= NB_OBJECTIFS_PRIORITAIRES ? ' (secondaire)' : '') }));
  const lignesObjectifs: LigneMemo[] = [
    ...objectifs,
    ...(rempli(profil?.objectifsPersonnels) ? [{ terme: 'Ses mots', texte: `«\u00a0${profil.objectifsPersonnels}\u00a0»` }] : []),
    ...(rempli(dernier?.objectifsSuivants) ? [{ terme: 'Fixés au dernier bilan', texte: dernier.objectifsSuivants }] : []),
  ];
  if (lignesObjectifs.length === 0) nonRenseigne.push('objectifs');

  // Santé
  const sante: LigneMemo[] = [
    ...(rempli(p.pathologie) ? [{ texte: p.pathologie }] : []),
    ...pathologies.map(x => ({ texte: [x.nom, x.severite?.toLowerCase()].filter(Boolean).join(', ') })),
    ...(p.antecedentsMedicauxStructures ?? []).map(x => ({ terme: 'Antécédent', texte: [getAntecedentTitre(x), getAntecedentSousLigne(x), x.douleur === 'oui' && 'encore douloureux'].filter(Boolean).join(' · ') })),
    ...(rempli(p.antecedentsMedicaux) ? [{ terme: 'Antécédents', texte: p.antecedentsMedicaux }] : []),
    ...(rempli(p.antecedentsChirurgicaux) ? [{ terme: 'Chirurgie', texte: p.antecedentsChirurgicaux }] : []),
  ];
  if (sante.length === 0) nonRenseigne.push('pathologies et antécédents');

  // Dernier bilan
  const resultats: LigneMemo[] = dernier ? TESTS_TABLEAU.flatMap((t): LigneMemo[] => {
    const val = t.getVal(dernier);
    if (val == null) {
      const extra = t.getExtra?.(dernier);
      return extra ? [{ terme: t.label, texte: extra }] : [];
    }
    const norme = NORMES_SCORING[t.normeKey];
    const note = norme ? calculerNote(val, norme) : null;
    return [{ terme: t.label, texte: texteMesure(t, val), ...(note === null ? {} : { ton: note >= 4 ? 'bon' as const : note === 3 ? 'moyen' as const : 'alerte' as const }) }];
  }) : [];
  if (dernier && rempli(dernier.notesProfessionnelles)) resultats.push({ terme: 'Vos notes', texte: dernier.notesProfessionnelles });
  if (!dernier) nonRenseigne.push('bilan');

  // Matériel et goûts
  const materiel = (a?.activitePhysique?.materielDisponible ?? []).filter(rempli);
  const act = resumeActivites(a?.activitePhysique, p.activitesSouhaitees);
  const gouts: LigneMemo[] = ([
    ['Matériel', materiel], ['Préfère', act.preferees], ['Pratique', act.enCours], ['N’aime pas', act.nonAimees], ['À découvrir', act.aDecouvrir],
  ] as [string, string[]][]).filter(([, l]) => l.length > 0).map(([terme, l]) => ({ terme, texte: l.join(', ') }));
  if (materiel.length === 0) nonRenseigne.push('matériel');

  return {
    rubriques: [
      { titre: 'Précautions', lignes: precautions },
      { titre: 'Ses derniers retours', lignes: lignesRetours },
      { titre: 'Objectifs', lignes: lignesObjectifs },
      { titre: 'Santé', lignes: sante },
      { titre: dernier ? `Dernier bilan, ${new Date(`${dernier.date.slice(0, 10)}T12:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}` : 'Dernier bilan', lignes: resultats },
      { titre: 'Matériel et goûts', lignes: gouts },
    ].filter(r => r.lignes.length > 0),
    nonRenseigne,
  };
}
