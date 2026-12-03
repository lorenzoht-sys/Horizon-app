import { describe, expect, it } from 'vitest';
import { DUREE_LIEN_JOURS, FORME_JETON, LOGO_EMAIL, composerMessage, destinataire, emailValide, emetteurComplet, empreinteJeton, erreurCourte, finDeValidite, genererJeton, html, nomAffiche, nomExpediteur, sujet, texte, urlLien, type FactureEnvoi, type LienFacture } from './envoi';

// Données entièrement fictives.
const f = (s: Partial<FactureEnvoi> = {}): FactureEnvoi => ({
  numero: '2026-0008', type: 'facture', periode: '2026-09-01', total: 242, echeance: '2026-11-20',
  emetteur: { societe: "Mouv'APA", prenom: 'Alex', nom: 'Exemple', email: 'praticien@example.com' },
  destinataire: { email: 'destinataire@example.com' }, ...s,
});
const L: LienFacture = { url: 'https://app.horizon-suivi.fr/facture/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCdE', expireLe: '2027-01-02' };

describe('envoi d\'une facture : composition', () => {
  it('expéditeur : nom commercial, sinon prénom + nom ; caractères dangereux retirés', () => {
    expect(nomExpediteur(f().emetteur)).toBe("Mouv'APA");
    expect(nomExpediteur({ societe: '  ', prenom: 'Alex', nom: 'Exemple' })).toBe('Alex Exemple');
    expect(nomExpediteur({ societe: 'A "B" <c>\r\nBcc: x' })).toBe('A B c Bcc: x');
    expect(nomExpediteur({})).toBe('Horizon');
  });
  it('destinataire : saisie prioritaire si valide ; sinon adresse figée ; sinon manquant', () => {
    expect(destinataire(f(), 'autre@example.com')).toEqual({ email: 'autre@example.com' });
    expect(destinataire(f(), 'pas une adresse')).toEqual({ invalide: true });
    expect(destinataire(f())).toEqual({ email: 'destinataire@example.com' });
    expect(destinataire(f({ destinataire: { email: null } }))).toEqual({ manquant: true });
    expect(destinataire(f({ destinataire: { email: 'invalide' } }), '  ')).toEqual({ manquant: true });
  });
  it('sujet et corps : numéro, période, montant, échéance, lien et sa fin de validité', () => {
    expect(sujet(f())).toBe('Facture n° 2026-0008 — septembre 2026');
    expect(sujet(f({ type: 'avoir' }))).toBe('Avoir n° 2026-0008 — septembre 2026');
    expect(texte(f(), L)).toContain("d'un montant de 242,00 €, est disponible.");
    expect(texte(f(), L)).toContain('Échéance de paiement : 20/11/2026.');
    expect(texte(f(), L)).toContain(`\n${L.url}\n`);
    expect(texte(f(), L)).toContain("valable jusqu'au 02/01/2027");
    expect(texte(f({ type: 'avoir' }), L)).not.toContain('Échéance');
    expect(texte(f(), L)).toContain("Cordialement,\nMouv'APA");
    expect(texte(f(), L)).not.toMatch(/ci-joint/);
  });
  it('message Resend : From entre guillemets, Répondre à = e-mail du praticien, AUCUNE pièce jointe (décision du 2026-11-18)', () => {
    const m = composerMessage(f(), 'destinataire@example.com', L, 'factures@horizon-suivi.fr');
    expect(m).toMatchObject({ from: '"Mouv\'APA via Horizon" <factures@horizon-suivi.fr>', to: ['destinataire@example.com'], reply_to: 'praticien@example.com' });
    expect(m).not.toHaveProperty('attachments');
    expect(composerMessage(f({ emetteur: { prenom: 'A', email: null } }), 'd@example.com', L, 'f@h.fr')).not.toHaveProperty('reply_to');
  });
  it('jeton : 256 bits en base64url, jamais deux fois le même ; empreinte SHA-256 ; lien sur l\'origine de l\'envoi', async () => {
    const j = genererJeton();
    expect(j).toMatch(FORME_JETON);
    expect(new Set(Array.from({ length: 50 }, genererJeton)).size).toBe(50);
    expect(await empreinteJeton('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(urlLien('https://app.horizon-suivi.fr/', j)).toBe(`https://app.horizon-suivi.fr/facture/${j}`);
  });
  it('fin de validité : 30 jours, date civile de Paris', () => {
    expect(DUREE_LIEN_JOURS).toBe(30);
    expect(finDeValidite(new Date('2026-12-03T23:30:00Z'))).toEqual({ instant: '2027-01-02T23:30:00.000Z', date: '2027-01-03' });
  });
  it('formes d\'adresse et erreurs courtes', () => {
    expect(emailValide('a@b.fr')).toBe(true);
    for (const v of ['a@b', 'a b@c.fr', '', null, `${'a'.repeat(250)}@b.fr`]) expect(emailValide(v)).toBe(false);
    expect(erreurCourte('x'.repeat(900))).toHaveLength(500);
    expect(erreurCourte(new Error('boom'))).toBe('boom');
  });

  it('« via Horizon » : nom affiché et émetteur complet (prénom nom — nom commercial)', () => {
    expect(nomAffiche(f().emetteur)).toBe("Mouv'APA via Horizon");
    expect(nomAffiche({ prenom: 'Alex', nom: 'Exemple' })).toBe('Alex Exemple via Horizon');
    expect(nomAffiche({})).toBe('Horizon');
    expect(emetteurComplet(f().emetteur)).toBe("Alex Exemple — Mouv'APA");
    expect(emetteurComplet({ prenom: 'Alex', nom: 'Exemple' })).toBe('Alex Exemple');
    expect(emetteurComplet({ societe: "Mouv'APA" })).toBe("Mouv'APA");
    expect(emetteurComplet({})).toBe('votre praticien');
  });
  it('corps HTML : logo Horizon, « de la part de », montant et échéance ; tout texte du profil échappé ; aucune autre image', () => {
    const h = html(f(), L);
    expect(h).toContain(`src="${LOGO_EMAIL}"`);
    expect(h).toContain('alt="Horizon"');
    // Mode sombre : logo sur un bloc à fond blanc fixe ; e-mail déclaré en thème clair.
    expect(h).toMatch(/<td bgcolor="#FFFFFF" style="background-color:#FFFFFF;[^"]*padding:8px 10px;">\s*<img /);
    expect(h).toContain('<meta name="color-scheme" content="light only">');
    expect(h).toContain('Facture de la part de <strong style="color:#1A2332;">Alex Exemple — Mouv&#39;APA</strong>');
    expect(h).toContain('242,00 €');
    expect(h).toContain('20/11/2026');
    expect(h.match(/<img /g)).toHaveLength(1);
    // Un seul lien : le bouton vers la facture ; aucune autre URL (ni suivi, ni pièce jointe annoncée).
    expect(h.match(/<a /g)).toHaveLength(1);
    expect(h).toContain(`href="${L.url}"`);
    expect(h).toContain('Voir la facture');
    expect(h).not.toMatch(/joint/);
    const piege = html(f({ emetteur: { societe: '<script>alert(1)</script>', prenom: 'A&B' } }), { url: 'https://x.fr/facture/"><b>', expireLe: '2027-01-02' });
    expect(piege).toContain('href="https://x.fr/facture/&quot;&gt;&lt;b&gt;"');
    expect(piege).not.toContain('<script>');
    expect(piege).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(piege).toContain('A&amp;B');
    const av = html(f({ type: 'avoir' }), L);
    expect(av).toContain("Voir l&#39;avoir");
    expect(av).toContain('Avoir de la part de');
    expect(av).toContain("Montant de l&#39;avoir".replace('&#39;', "'"));
    expect(av).not.toContain('Échéance');
  });
  it('message Resend : HTML et texte envoyés ensemble ; le texte signale « via Horizon »', () => {
    const m = composerMessage(f(), 'destinataire@example.com', L, 'factures@horizon-suivi.fr');
    expect(m.html).toContain('<!doctype html>');
    expect(m.text).toContain('Envoyé via Horizon');
  });
});
