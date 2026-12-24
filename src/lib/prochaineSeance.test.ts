import { describe, it, expect } from 'vitest';
import { seancesAVenir } from './prochaineSeance';

const s = (id: string, date: string, heureDebut: string, heureFin: string, statut = 'planifiee') => ({ id, date, heureDebut, heureFin, statut });
const LISTE = [
  s('demain', '2026-12-25', '09:00', '09:45'),
  s('cet-apres-midi', '2026-12-24', '15:00:00', '15:45:00'),
  s('ce-matin', '2026-12-24', '10:00', '10:45'),
  s('annulee', '2026-12-24', '16:00', '16:45', 'annulee'),
  s('hier', '2026-12-23', '10:00', '10:45'),
];
const ids = (heure: string, enCours?: boolean) => seancesAVenir(LISTE, '2026-12-24', heure, enCours).map(x => x.id);

describe('seancesAVenir', () => {
  it('le rendez-vous du matin ne cache plus celui de l’après-midi ni celui du lendemain', () => {
    expect(ids('08:00')).toEqual(['ce-matin', 'cet-apres-midi', 'demain']);
    expect(ids('14:00')).toEqual(['cet-apres-midi', 'demain']);
    expect(ids('18:00')).toEqual(['demain']);
  });
  it('une séance commencée reste affichée au bénéficiaire jusqu’à sa fin', () => {
    expect(ids('10:20')).toEqual(['cet-apres-midi', 'demain']);
    expect(ids('10:20', true)).toEqual(['ce-matin', 'cet-apres-midi', 'demain']);
    expect(ids('10:45', true)).toEqual(['cet-apres-midi', 'demain']);
  });
});
