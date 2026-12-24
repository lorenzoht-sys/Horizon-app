import { describe, expect, it } from 'vitest';
import { memoProgramme, type MemoProgramme } from './memoProgramme';
import type { Bilan, Participant } from '../types';

const bilan = (extra: object): Bilan => ({
  id: 'b', participantId: 'p', date: '2026-12-01', type: 'initial', equilibre: { droite: null, gauche: null }, chairStand30: null,
  handGrip: { droite: null, gauche: null }, tug3m: null, souplesse: { methode: 'debout', valeur: null }, tm6: { distanceMetres: null },
  memoire: { scoreImmediat: null, scoreDiffere: null }, notesProfessionnelles: '', objectifsSuivants: '', pointsVigilance: '', ...extra,
} as unknown as Bilan);
const personne = (extra: object = {}): Participant => ({ id: 'p', nom: 'N', prenom: 'P', bilans: [], ...extra } as unknown as Participant);
const rubrique = (m: MemoProgramme, titre: string) => m.rubriques.find(r => r.titre.startsWith(titre))?.lignes;

describe('memoProgramme', () => {
  it('fiche vide : dit ce qui manque, sans laisser croire « rien à signaler »', () => {
    expect(memoProgramme(personne(), null, null)).toEqual({
      rubriques: [], nonRenseigne: ['contre-indications', 'objectifs', 'pathologies et antécédents', 'bilan', 'matériel'],
    });
    expect(rubrique(memoProgramme(personne({ anamnese: { contreIndications: 'non' } }), [], []), 'Précautions')).toEqual([{ terme: 'Contre-indications', texte: 'aucune' }]);
  });

  it('précautions en alerte, objectifs dans l’ordre de priorité', () => {
    const m = memoProgramme(personne({
      objectifsPatient: ['Marcher', 'Dormir', 'Jardiner', 'Voyager'],
      anamnese: {
        contreIndications: 'oui', contreIndicationsDetail: 'Pas de saut', douleurQuotidienne: 6, chutes: { aChutes: 'oui', chutesDetail: [{ id: 'c' }] },
        pathologiesActuelles: [{ id: 'x', nom: 'Arthrose', precautions: 'Éviter les escaliers', limitations: 'Genou droit' }],
      },
    }), null, null);
    expect(rubrique(m, 'Précautions')?.filter(l => l.ton === 'alerte').map(l => l.texte)).toEqual(['Pas de saut', 'Éviter les escaliers', '6/10 au quotidien', '1 déclarée']);
    expect(rubrique(m, 'Objectifs')?.map(l => l.texte)).toEqual(['Marcher', 'Dormir', 'Jardiner', 'Voyager (secondaire)']);
  });

  it('dernier bilan seulement, chaque résultat lu avec la norme de la fiche', () => {
    const m = memoProgramme(personne({ bilans: [bilan({ id: 'recent', date: '2026-12-10', tug3m: 25, chairStand30: 20, pointsVigilance: 'Vertiges' }), bilan({ tug3m: 7 })] }), null, null);
    expect(rubrique(m, 'Dernier bilan, 10')).toEqual([
      { terme: 'Lever de chaise 30 s', texte: '20 rép.', ton: 'bon' }, { terme: 'TUG 3 m', texte: '25 s', ton: 'alerte' },
    ]);
    expect(rubrique(m, 'Précautions')).toContainEqual({ terme: 'Vigilance (dernier bilan)', texte: 'Vertiges', ton: 'alerte' });
  });

  it('ses retours : la douleur ressort', () => {
    const m = memoProgramme(personne(), [{
      id: 's', seanceId: 'x', programmeId: 'y', dateSeance: '2026-12-20', statut: 'partielle', raison: null, commentairePatient: 'Bien', dureeMinutes: null, nbRealises: 1, nbTotal: 2,
      remarques: [{ exercice: 'Squat', realise: false, raison: null, texte: 'mal au genou' }, { exercice: 'Marche', realise: false, raison: 'trop_difficile', texte: '' }],
    }], [{ date: '2026-12-20', borgRpe: 9, bienEtre: 3, commentaire: null } as never]);
    expect(rubrique(m, 'Ses derniers')).toEqual([
      { terme: '20 déc.', texte: 'Squat (passé) : «\u00a0mal au genou\u00a0»', ton: 'alerte' },
      { terme: '20 déc.', texte: 'Marche (passé, trop difficile)' },
      { terme: '20 déc.', texte: '«\u00a0Bien\u00a0»' },
      { terme: 'Dernier effort ressenti', texte: '9/10, le 20 déc.', ton: 'alerte' },
    ]);
  });
});
