import { describe, it, expect } from 'vitest';
import { enregistrerSeanceFaite, identifiantSeance, type LigneSeanceFaite } from './seanceFaite.js';

const ID = '3f2b8c1e-5a7d-4e9f-8b1c-2d3e4f5a6b7c';
const LIGNE: LigneSeanceFaite = {
  id: ID, participant_id: 'p1', programme_id: 'g1', seance_id: 's1', date_seance: '2026-12-24', passage: 1,
  statut: 'terminee', commentaire_patient: null, duree_minutes: 20,
};
const EX = [
  { exercice_id: 'e1', realise: true, raison: null, commentaire: null },
  { exercice_id: 'e2', realise: false, raison: 'douleur', commentaire: null },
];

/** Petite base en mémoire : la contrainte d'unicité, la suppression en cascade, et des pannes à la demande. */
function base(pannes: { exercices?: number } = {}) {
  const seances: Record<string, unknown>[] = [];
  const exercices: Record<string, unknown>[] = [];
  let insertions = 0;
  const client = {
    from: (table: string) => ({
      delete: () => {
        const filtres: [string, unknown][] = [];
        const requete = {
          eq: (c: string, v: unknown) => { filtres.push([c, v]); return requete; },
          then: (suite: (r: { error: null }) => unknown) => {
            for (const s of seances.filter(l => filtres.every(([c, v]) => l[c] === v))) {
              seances.splice(seances.indexOf(s), 1);
              for (const e of exercices.filter(x => x.seance_patient_id === s.id)) exercices.splice(exercices.indexOf(e), 1);
            }
            return Promise.resolve({ error: null }).then(suite);
          },
        };
        return requete;
      },
      insert: (l: Record<string, unknown> | Record<string, unknown>[]) => {
        if (table === 'exercices_realises') {
          insertions++;
          if (insertions <= (pannes.exercices ?? 0)) return Promise.resolve({ error: { message: 'panne' } });
          exercices.push(...(l as Record<string, unknown>[]));
          return Promise.resolve({ error: null });
        }
        const ligne = { id: `auto-${seances.length}`, ...(l as Record<string, unknown>) };
        const cle = (s: Record<string, unknown>) => [s.participant_id, s.seance_id, s.date_seance, s.passage].join();
        const double = seances.some(s => s.id === ligne.id || cle(s) === cle(ligne));
        if (!double) seances.push(ligne);
        return { select: () => ({ single: async () => (double ? { data: null, error: { code: '23505' } } : { data: { id: ligne.id }, error: null }) }) };
      },
    }),
  };
  return { client: client as unknown as Parameters<typeof enregistrerSeanceFaite>[0], seances, exercices };
}

describe('enregistrerSeanceFaite', () => {
  it('écrit la séance avec ses exercices', async () => {
    const b = base();
    expect(await enregistrerSeanceFaite(b.client, LIGNE, EX)).toEqual({ ok: true, id: ID });
    expect(b.exercices).toHaveLength(2);
  });

  it('exercices refusés : aucune séance vide ne reste, et le nouvel essai passe', async () => {
    const b = base({ exercices: 1 });
    expect(await enregistrerSeanceFaite(b.client, LIGNE, EX)).toEqual({ ok: false, motif: 'erreur' });
    expect(b.seances).toHaveLength(0);
    expect((await enregistrerSeanceFaite(b.client, LIGNE, EX)).ok).toBe(true);
  });

  it('réponse perdue puis nouvel essai : une seule séance, avec les dernières réponses', async () => {
    const b = base();
    await enregistrerSeanceFaite(b.client, LIGNE, EX);
    expect((await enregistrerSeanceFaite(b.client, { ...LIGNE, statut: 'partielle' }, EX.slice(0, 1))).ok).toBe(true);
    expect(b.seances).toEqual([{ ...LIGNE, statut: 'partielle' }]);
    expect(b.exercices).toHaveLength(1);
  });

  it('même séance validée depuis un autre appareil : refusée, l’autre est gardée', async () => {
    const b = base();
    await enregistrerSeanceFaite(b.client, LIGNE, EX);
    expect(await enregistrerSeanceFaite(b.client, { ...LIGNE, id: ID.replace('3f', '4f') }, EX)).toEqual({ ok: false, motif: 'deja_validee' });
    expect(b.exercices).toHaveLength(2);
  });

  it('l’identifiant d’une séance d’un autre bénéficiaire n’y touche pas', async () => {
    const b = base();
    await enregistrerSeanceFaite(b.client, LIGNE, EX);
    expect((await enregistrerSeanceFaite(b.client, { ...LIGNE, participant_id: 'p2' }, EX)).ok).toBe(false);
    expect(b.seances).toEqual([LIGNE]);
  });

  it('un identifiant illisible est ignoré', () => {
    expect(identifiantSeance(ID.toUpperCase())).toBe(ID);
    for (const v of [undefined, null, 12, '', 'abc', `${ID}'`, { id: ID }]) expect(identifiantSeance(v)).toBeUndefined();
  });
});
