import { describe, it, expect } from 'vitest';
import { champsModifies } from './champsModifies';
import { bilanToDb, dbToBilan, dbToParticipant, dbToSeance, participantToDb, seanceToDb } from './mappers';

// Données fictives.
const fiche = {
  id: 'p1', nom: 'Exemple', prenom: 'Alix', date_naissance: '1950-01-01', date_creation: '2026-01-01', telephone: '0600000000',
  allergies: 'aucune', traitements: [{ nom: 'A' }], anamnese: { organisation: {} }, archive: false,
};

describe('champsModifies', () => {
  it('ne garde que ce qui change, valeurs vides comprises', () => {
    expect(champsModifies({ a: 1, b: 'x', c: null, d: [1] }, { a: 1, b: 'y', c: null, d: [1] })).toEqual({ b: 'y' });
    expect(champsModifies({ a: 'x' }, { a: null })).toEqual({ a: null });
    expect(champsModifies({ a: undefined }, { a: null })).toEqual({});
    expect(champsModifies({ a: 0, b: false }, { a: null, b: null })).toEqual({ a: null, b: null });
  });

  it('fiche : changer le téléphone n’écrit que le téléphone', () => {
    const p = dbToParticipant(fiche);
    expect(champsModifies(participantToDb(p), participantToDb({ ...p, telephone: '0611111111' }))).toEqual({ telephone: '0611111111' });
  });

  it('fiche : archiver n’écrit que l’archivage', () => {
    const p = dbToParticipant(fiche);
    expect(champsModifies(participantToDb(p), participantToDb({ ...p, archive: true, dateArchivage: '2026-12-22' })))
      .toEqual({ archive: true, date_archivage: '2026-12-22' });
  });

  it('fiche : une donnée non lue n’est jamais effacée', () => {
    const p = dbToParticipant({ ...fiche, traitements: undefined, anamnese: undefined });
    expect(champsModifies(participantToDb(p), participantToDb({ ...p, email: 'a@exemple.fr' }))).toEqual({ email: 'a@exemple.fr' });
  });

  it('bilan : partager un résultat n’écrit que le partage', () => {
    const b = dbToBilan({ id: 'b1', date: '2026-12-01', type: 'initial', chair_stand_30: 12, notes_professionnelles: 'note', bilan_initial_data: { formulaireFlat: { data: { fatigueScore: 3 } } } });
    expect(champsModifies(bilanToDb('p1', b), bilanToDb('p1', { ...b, visibleBeneficiaire: { force: true } })))
      .toEqual({ visible_beneficiaire: { force: true } });
  });

  it('séance : la déplacer n’écrit que le créneau', () => {
    const s = dbToSeance({ id: 's1', participant_id: 'p1', date: '2026-12-22', heure_debut: '10:00', heure_fin: '11:00', duree_minutes: 60, type: 'seance', statut: 'planifiee', notes: 'ok' });
    expect(champsModifies(seanceToDb(s), seanceToDb({ ...s, heureDebut: '14:00', heureFin: '15:00' }))).toEqual({ heure_debut: '14:00', heure_fin: '15:00' });
  });
});
