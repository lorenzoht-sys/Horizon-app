import { describe, expect, it } from 'vitest';
import { FORME_JETON, empreinteJeton, evaluerLien, nomEmetteur, nomFichier, type EnvoiLu, type FactureLue } from './lien';
import { FORME_JETON as FORME_ENVOI, empreinteJeton as empreinteEnvoi, genererJeton } from '../facturation-envoi/envoi';

// Données entièrement fictives.
const MAINTENANT = new Date('2026-12-03T10:00:00Z');
const envoi = (s: Partial<EnvoiLu> = {}): EnvoiLu => ({ facture_id: 'f1', resultat: 'envoye', lien_expire_le: '2027-01-02T10:00:00Z', ...s });
const facture = (s: Partial<FactureLue> = {}): FactureLue => ({
  numero: '2026-0008', type: 'facture', statut: 'envoyee', periode: '2026-11-01', total: '200.00', echeance: '2026-12-20',
  pdf_path: 'praticien/2026-0008.pdf', snapshot_emetteur: { prenom: 'Alex', nom: 'Exemple', societe: "Mouv'APA", siret: '12345678900042' }, ...s,
});

describe('lien personnel d\'une facture', () => {
  it('même jeton et même empreinte que l\'envoi (deux fonctions déployées séparément)', async () => {
    const j = genererJeton();
    expect(j).toMatch(FORME_JETON);
    expect(String(FORME_JETON)).toBe(String(FORME_ENVOI));
    expect(await empreinteJeton(j)).toBe(await empreinteEnvoi(j));
    expect(await empreinteJeton(j)).toMatch(/^[0-9a-f]{64}$/);
    expect(genererJeton()).not.toBe(j);
  });

  it('lien valable : le document, l\'émetteur, la fin de validité ; jamais le chemin ni le SIRET dans la réponse publique', () => {
    const v = evaluerLien(envoi(), facture(), MAINTENANT);
    expect(v).toMatchObject({ ok: true, pdfPath: 'praticien/2026-0008.pdf' });
    if (!v.ok) return;
    expect(v.facture).toEqual({
      type: 'facture', numero: '2026-0008', periode: '2026-11-01', total: 200, echeance: '2026-12-20',
      annulee: false, emetteur: "Alex Exemple — Mouv'APA", expireLe: '2027-01-02T10:00:00Z',
    });
    expect(JSON.stringify(v.facture)).not.toMatch(/praticien\/|12345678900042/);
  });

  it('inconnu, envoi en échec, brouillon ou facture absente : le même 404 ; expiré : 410 ; PDF absent : 409', () => {
    for (const [e, f] of [[null, null], [envoi({ resultat: 'echec' }), facture()], [envoi(), null], [envoi(), facture({ statut: 'brouillon', numero: null })]] as const) {
      expect(evaluerLien(e, f, MAINTENANT)).toMatchObject({ ok: false, statut: 404, motif: 'introuvable' });
    }
    expect(evaluerLien(envoi({ lien_expire_le: '2026-12-03T10:00:00Z' }), facture(), MAINTENANT)).toMatchObject({ ok: false, statut: 410 });
    expect(evaluerLien(envoi(), facture({ pdf_path: null }), MAINTENANT)).toMatchObject({ ok: false, statut: 409 });
  });

  it('facture annulée après l\'envoi : encore lisible, signalée annulée ; avoir reconnu', () => {
    const v = evaluerLien(envoi(), facture({ statut: 'annulee' }), MAINTENANT);
    expect(v.ok && v.facture.annulee).toBe(true);
    const a = evaluerLien(envoi(), facture({ type: 'avoir', echeance: null }), MAINTENANT);
    expect(a.ok && a.facture.type).toBe('avoir');
  });

  it('nom de l\'émetteur et nom de fichier non nominatif', () => {
    expect(nomEmetteur({ societe: "Mouv'APA" })).toBe("Mouv'APA");
    expect(nomEmetteur({ prenom: 'Alex', nom: 'Exemple', societe: 'Alex Exemple' })).toBe('Alex Exemple');
    expect(nomEmetteur(null)).toBe('Votre praticien');
    expect(nomFichier({ type: 'facture', numero: '2026-0008' })).toBe('Facture-2026-0008.pdf');
    expect(nomFichier({ type: 'avoir', numero: '2026/00../9' })).toBe('Avoir-2026009.pdf');
  });
});
