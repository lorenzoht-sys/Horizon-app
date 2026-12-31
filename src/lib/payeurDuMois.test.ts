import { describe, expect, it } from 'vitest';
import { correspondAuFiltre, filtresPayeur, payeursDuMois, structuresACompleter } from './payeurDuMois';
import { lireLigneReleve } from './releveMois';

const ligne = (id: string, plus: Record<string, unknown> = {}) => lireLigneReleve({
  contrat_id: id, participant_id: `p-${id}`, reglement: 'facture', nb_seances: 1, montant_calcule: 50, facture_id: `f-${id}`, facture_statut: 'brouillon', ...plus,
});
const structure = { id: 's1', nom: 'Résidence A', raison_sociale: 'Association A', facturation_rue: '1 rue B', facturation_code_postal: '00000', facturation_ville: 'C' };
const contrats = [
  { id: 'a', payeur_type: 'beneficiaire' },
  { id: 'b', payeur_type: 'structure', payeur_structure_id: 's1' },
  { id: 'c', payeur_type: 'proche', payeur_nom: 'Proche Test' },
];

describe('payeursDuMois', () => {
  it('distingue le bénéficiaire, le proche et la structure', () => {
    const p = payeursDuMois([ligne('a'), ligne('b'), ligne('c')], contrats, [structure], new Map());
    expect([...p.values()].map(x => [x.type, x.nom])).toEqual([['beneficiaire', ''], ['structure', 'Association A'], ['proche', 'Proche Test']]);
  });
  it('une facture émise garde son destinataire, même si le payeur a changé depuis', () => {
    const p = payeursDuMois([ligne('a', { facture_statut: 'validee' }), ligne('b', { facture_statut: 'validee' })], contrats, [structure],
      new Map([['f-a', { role: 'structure', nom: 'Ancienne' }], ['f-b', { role: 'beneficiaire', nom: 'X' }]]));
    expect(p.get('a')).toMatchObject({ type: 'structure', nom: 'Ancienne', structureId: null });
    expect(p.get('b')?.type).toBe('beneficiaire');
  });
  it('signale une fois la structure sans adresse, seulement s’il reste une facture à valider', () => {
    const sans = { ...structure, facturation_ville: null };
    const deux = [...contrats, { id: 'd', payeur_type: 'structure', payeur_structure_id: 's1' }];
    const lignes = [ligne('b'), ligne('d')];
    expect(structuresACompleter(lignes, payeursDuMois(lignes, deux, [sans], new Map()))).toEqual([{ id: 's1', nom: 'Association A' }]);
    const emise = [ligne('b', { facture_statut: 'validee' })];
    expect(structuresACompleter(emise, payeursDuMois(emise, deux, [sans], new Map()))).toEqual([]);
  });
});

describe('filtresPayeur', () => {
  const lignes = [ligne('a', { beneficiaire_sap: true }), ligne('b', { beneficiaire_sap: true }), ligne('c'), ligne('e', { reglement: 'cesu_declaratif' })];
  const payeurs = payeursDuMois(lignes, contrats, [structure], new Map());
  it('un groupe par ligne : une structure qui paie passe avant le SAP', () => {
    expect(filtresPayeur(lignes, payeurs)).toEqual([
      { cle: 'sap', libelle: 'Particuliers SAP', nb: 1 }, { cle: 'hors_sap', libelle: 'Particuliers hors SAP', nb: 1 },
      { cle: 'cesu', libelle: 'CESU', nb: 1 }, { cle: 'structure:s1', libelle: 'Association A', nb: 1 },
    ]);
  });
  it('filtre par structure, et rien à filtrer s’il n’y a qu’un groupe', () => {
    expect(lignes.filter(l => correspondAuFiltre(l, payeurs, 'structure:s1')).map(l => l.contratId)).toEqual(['b']);
    expect(lignes.filter(l => correspondAuFiltre(l, payeurs, null))).toHaveLength(4);
    expect(filtresPayeur([lignes[0]], payeurs)).toEqual([]);
  });
});
