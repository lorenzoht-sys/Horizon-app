// Espace patient ouvert par le praticien : consultation seule (décision du 2026-12-17, audit du
// 2026-12-09, F202).
//
// Avant, « Voir l'espace patient » remettait au praticien un jeton identique à celui du
// bénéficiaire : ce qu'il y faisait était enregistré comme fait par le bénéficiaire. Ces tests
// figent la nouvelle règle : le jeton délégué porte `consultation`, toutes les routes d'écriture
// le refusent (403) avant d'ouvrir la base, et seule la lecture d'un PDF de facture passe.
import { randomBytes } from 'node:crypto';
import { describe, it, expect, vi, beforeAll } from 'vitest';

const ouvertureBase = vi.fn(() => { throw new Error('base ouverte'); });
vi.mock('../_lib/patientAuth.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../_lib/patientAuth.js')>();
  return { ...original, getServiceClient: () => ouvertureBase() };
});

const { signPatientToken, lireJetonPatient, MESSAGE_CONSULTATION_SEULE } = await import('../_lib/patientAuth.js');
// Les routes ne lisent que method, headers et body : des objets réduits suffisent.
type Route = (req: object, res: object) => Promise<unknown>;
const routes = {
  'retour-seance': (await import('./retour-seance.js')).default as Route,
  seance: (await import('./seance.js')).default as Route,
  'push-subscribe': (await import('./push-subscribe.js')).default as Route,
  activite: (await import('./activite.js')).default as Route,
};

// Secret tiré à chaque exécution : pas de littéral pris pour une clé par gitleaks.
beforeAll(() => { process.env.PATIENT_SESSION_SECRET = randomBytes(32).toString('hex'); });

function reponse() {
  const res = { statut: 0, corps: undefined as unknown, status(s: number) { res.statut = s; return res; }, json(c: unknown) { res.corps = c; return res; } };
  return res;
}

function requete(jeton: string, corps: unknown, method = 'POST') {
  return { method, headers: { authorization: `Bearer ${jeton}` }, body: corps };
}

describe('jeton patient : marque consultation', () => {
  it('le jeton du bénéficiaire ne porte pas la marque', async () => {
    const jeton = await signPatientToken('participant-1');
    expect(await lireJetonPatient(jeton)).toMatchObject({ participantId: 'participant-1', consultation: false });
  });

  it('le jeton délégué au praticien porte la marque', async () => {
    const jeton = await signPatientToken('participant-1', { consultation: true });
    expect(await lireJetonPatient(jeton)).toMatchObject({ participantId: 'participant-1', consultation: true });
  });

  it('le jeton de consultation expire en 8 h, celui du bénéficiaire en 30 jours', async () => {
    const duree = (jeton: string) => {
      const charge = JSON.parse(Buffer.from(jeton.split('.')[1], 'base64url').toString()) as { iat: number; exp: number };
      return charge.exp - charge.iat;
    };
    expect(duree(await signPatientToken('p', { consultation: true }))).toBe(8 * 3600);
    expect(duree(await signPatientToken('p'))).toBe(30 * 24 * 3600);
  });
});

describe("routes d'écriture : 403 pour un jeton de consultation, sans ouvrir la base", () => {
  const cas: Array<[keyof typeof routes, unknown, string?]> = [
    ['retour-seance', { seanceId: 's1' }],
    ['seance', { exercices: [] }],
    ['push-subscribe', { endpoint: 'https://fcm.googleapis.com/x' }],
    ['push-subscribe', { endpoint: 'https://fcm.googleapis.com/x' }, 'DELETE'],
    ['activite', { type: 'test-etalon' }],
    ['activite', { type: 'exercice-libre' }],
    ['activite', { type: 'cours-presence' }],
    ['activite', { type: 'seance-absence' }],
  ];

  it.each(cas)('%s %j', async (route, corps, methode) => {
    ouvertureBase.mockClear();
    const jeton = await signPatientToken('participant-1', { consultation: true });
    const res = reponse();
    await routes[route](requete(jeton, corps, methode), res);
    expect(res.statut).toBe(403);
    expect(res.corps).toEqual({ error: MESSAGE_CONSULTATION_SEULE });
    expect(ouvertureBase).not.toHaveBeenCalled();
  });

  it('activite facture-pdf (lecture) reste permise au praticien en consultation', async () => {
    ouvertureBase.mockClear();
    const jeton = await signPatientToken('participant-1', { consultation: true });
    const res = reponse();
    await routes.activite(requete(jeton, { type: 'facture-pdf', factureId: 'f1' }), res).catch(() => undefined);
    expect(res.statut).not.toBe(403);
    expect(ouvertureBase).toHaveBeenCalled();
  });

  it('le jeton du bénéficiaire passe le contrôle (la route va jusqu’à la base)', async () => {
    ouvertureBase.mockClear();
    const jeton = await signPatientToken('participant-1');
    const res = reponse();
    await routes.activite(requete(jeton, { type: 'exercice-libre' }), res).catch(() => undefined);
    expect(res.statut).not.toBe(403);
    expect(ouvertureBase).toHaveBeenCalled();
  });
});
