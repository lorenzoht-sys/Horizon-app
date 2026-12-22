// tests/db/modele-enregistrement.spec.ts
//
// Enregistrement atomique d'un modèle de programme (migration 20261216100000, lot Q-51 second volet) contre
// une VRAIE pile Supabase locale. L'appel est celui de l'écran : enregistrerModele (src/lib/acces/
// modelesProgramme.ts) avec le client et le jeton du praticien. Depuis 20261223100000, tout le modèle tient
// dans programmes_modeles.contenu.
//   - création et modification écrivent séances, exercices et planning dans l'ordre du formulaire ;
//   - une erreur en cours de route annule tout : le modèle reste tel qu'avant (ou n'est pas créé) ;
//   - un autre praticien ne peut ni modifier ni lire le modèle ;
//   - la fonction n'est exécutable que par authenticated.
//
// ⚠️ BASE LOCALE UNIQUEMENT (voir fixtures-facturation.ts).
//   supabase start && supabase db reset && npm run test:db

import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import {
  enregistrerModele, type ClientModeles, type ModeleAEnregistrer,
} from '../../src/lib/acces/modelesProgramme.js';
import { API_URL, clesLocales, creerPraticien, pg, pileDisponible, type Praticien } from './fixtures-facturation.js';

const DISPONIBLE = await pileDisponible();
const decrire = describe.skipIf(!DISPONIBLE);

decrire('Enregistrement atomique d\'un modèle de programme (enregistrer_modele)', () => {
  const { service, anon } = clesLocales() ?? { service: 'absente', anon: 'absente' };
  const serviceClient = createClient(API_URL, service, { auth: { persistSession: false }, realtime: { transport: class {} as unknown as typeof WebSocket } });
  const pro = () => creerPraticien(serviceClient, anon, true);

  const clientDe = (p: Praticien): ClientModeles => ({
    rpc: async (fonction, args) => {
      const { data, error } = await p.client.rpc(fonction, args);
      return { data, error };
    },
  });
  const enregistrer = (p: Praticien, id: string | null, data: ModeleAEnregistrer) =>
    enregistrerModele(clientDe(p), id, data);

  const modeleDeDepart = (): ModeleAEnregistrer => ({
    nom: 'Équilibre',
    objectif: 'Prévenir les chutes',
    objectifSeancesAutonomes: 3,
    type: 'domicile',
    seances: [
      { tempId: 'tmp-a', nom: 'Séance A', exercices: [
        { nom: 'Squat', series: 3, repetitions: 10 },
        { nom: 'Fente', series: 2, repetitions: 8, conseilSecurite: 'Dos droit' },
      ] },
      { tempId: 'tmp-b', nom: 'Séance B', exercices: [{ nom: 'Marche', dureeSecondes: 600 }] },
    ],
    planning: { lundi: 'tmp-a', jeudi: 'tmp-b', mardi: null },
  });

  /** Photographie complète d'un modèle (identifiants de séances remplacés par leur nom, stables). */
  const etat = (id: string) => pg(async c => {
    const q = async (sql: string) => (await c.query(sql, [id])).rows;
    return {
      modele: (await q(`SELECT praticien_id, nom, objectif, objectif_seances_autonomes, message_motivation, type FROM public.programmes_modeles WHERE id = $1`))[0],
      seances: await q(`SELECT s ->> 'nom' AS nom, s ->> 'description' AS description, o::int AS ordre
                          FROM public.programmes_modeles m, jsonb_array_elements(m.contenu -> 'seances') WITH ORDINALITY AS t(s, o)
                         WHERE m.id = $1 ORDER BY o`),
      exercices: await q(`SELECT s ->> 'nom' AS seance, e ->> 'nom' AS nom, oe::int AS ordre, (e ->> 'series')::int AS series,
                                 (e ->> 'repetitions')::int AS repetitions, (e ->> 'duree_secondes')::int AS duree_secondes, e ->> 'conseil_securite' AS conseil_securite
                            FROM public.programmes_modeles m, jsonb_array_elements(m.contenu -> 'seances') WITH ORDINALITY AS t(s, o),
                                 jsonb_array_elements(s -> 'exercices') WITH ORDINALITY AS x(e, oe)
                           WHERE m.id = $1 ORDER BY o, oe`),
      planning: await q(`SELECT p ->> 'jour' AS jour, s ->> 'nom' AS seance
                           FROM public.programmes_modeles m, jsonb_array_elements(m.contenu -> 'planning') p, jsonb_array_elements(m.contenu -> 'seances') s
                          WHERE m.id = $1 AND s ->> 'id' = p ->> 'seance_id' ORDER BY 1`),
    };
  });
  const nbModeles = (p: Praticien) =>
    pg(async c => Number((await c.query(`SELECT count(*) FROM public.programmes_modeles WHERE praticien_id = $1`, [p.id])).rows[0].count));

  it('crée le modèle complet, au nom du praticien connecté, et renvoie son identifiant', async () => {
    const p = await pro();
    const id = await enregistrer(p, null, modeleDeDepart());
    expect(id).toMatch(/^[0-9a-f-]{36}$/);

    expect(await etat(id!)).toEqual({
      modele: { praticien_id: p.id, nom: 'Équilibre', objectif: 'Prévenir les chutes', objectif_seances_autonomes: 3, message_motivation: null, type: 'domicile' },
      seances: [
        { nom: 'Séance A', description: null, ordre: 1 },
        { nom: 'Séance B', description: null, ordre: 2 },
      ],
      exercices: [
        { seance: 'Séance A', nom: 'Squat', ordre: 1, series: 3, repetitions: 10, duree_secondes: null, conseil_securite: null },
        { seance: 'Séance A', nom: 'Fente', ordre: 2, series: 2, repetitions: 8, duree_secondes: null, conseil_securite: 'Dos droit' },
        { seance: 'Séance B', nom: 'Marche', ordre: 1, series: null, repetitions: null, duree_secondes: 600, conseil_securite: null },
      ],
      planning: [{ jour: 'jeudi', seance: 'Séance B' }, { jour: 'lundi', seance: 'Séance A' }],
    });
  });

  it('modifie le modèle en place : même identifiant, contenu remplacé dans l\'ordre du formulaire', async () => {
    const p = await pro();
    const id = (await enregistrer(p, null, modeleDeDepart()))!;
    const modif: ModeleAEnregistrer = {
      nom: 'Équilibre 2', type: 'quotidien', messageMotivation: 'Courage',
      seances: [
        { tempId: 'x', nom: 'Séance C', description: 'Douce', exercices: [{ nom: 'Pont', series: 2, repetitions: 12 }] },
        { tempId: 'y', nom: 'Séance A', exercices: [] },
      ],
      planning: { mercredi: 'x', samedi: 'y', dimanche: 'inconnue' },
    };

    expect(await enregistrer(p, id, modif)).toBe(id);
    expect(await etat(id)).toEqual({
      modele: { praticien_id: p.id, nom: 'Équilibre 2', objectif: null, objectif_seances_autonomes: null, message_motivation: 'Courage', type: 'quotidien' },
      seances: [
        { nom: 'Séance C', description: 'Douce', ordre: 1 },
        { nom: 'Séance A', description: null, ordre: 2 },
      ],
      exercices: [
        { seance: 'Séance C', nom: 'Pont', ordre: 1, series: 2, repetitions: 12, duree_secondes: null, conseil_securite: null },
      ],
      planning: [{ jour: 'mercredi', seance: 'Séance C' }, { jour: 'samedi', seance: 'Séance A' }],
    });
  });

  it('une erreur au milieu d\'une modification annule tout : le modèle reste intact', async () => {
    const p = await pro();
    const id = (await enregistrer(p, null, modeleDeDepart()))!;
    const avant = await etat(id);
    const casse = modeleDeDepart();
    casse.nom = 'Ne doit pas rester';
    // Nombre de séries non entier : refusé par la base (conversion en integer) dans la 2e séance, donc après
    // la suppression des anciennes séances et l'insertion de la 1re.
    casse.seances[1].exercices.push({ nom: 'Gainage', series: 1.5 });

    expect(await enregistrer(p, id, casse)).toBeNull();
    expect(await etat(id)).toEqual(avant);
  });

  it('une erreur à la création ne laisse aucun modèle à moitié créé', async () => {
    const p = await pro();
    const casse = modeleDeDepart();
    casse.seances[1].exercices.push({ nom: 'Gainage', series: 1.5 });

    expect(await enregistrer(p, null, casse)).toBeNull();
    expect(await nbModeles(p)).toBe(0);
  });

  it('refuse des références de séance en double, sans rien écrire', async () => {
    const p = await pro();
    const id = (await enregistrer(p, null, modeleDeDepart()))!;
    const avant = await etat(id);
    const doublon = modeleDeDepart();
    doublon.seances[1].tempId = 'tmp-a';

    expect(await enregistrer(p, id, doublon)).toBeNull();
    expect(await etat(id)).toEqual(avant);
  });

  it('refuse un contenu démesuré (plus de 100 séances), sans rien écrire', async () => {
    const p = await pro();
    const id = (await enregistrer(p, null, modeleDeDepart()))!;
    const avant = await etat(id);
    const enorme = modeleDeDepart();
    enorme.seances = Array.from({ length: 101 }, (_, i) => ({ tempId: `t${i}`, nom: `S${i}`, exercices: [] }));

    expect(await enregistrer(p, id, enorme)).toBeNull();
    expect(await etat(id)).toEqual(avant);
  });

  it('un autre praticien ne peut ni modifier ni voir le modèle', async () => {
    const a = await pro();
    const b = await pro();
    const id = (await enregistrer(a, null, modeleDeDepart()))!;
    const avant = await etat(id);
    const intrus = modeleDeDepart();
    intrus.nom = 'Piraté';
    intrus.seances = [];

    expect(await enregistrer(b, id, intrus)).toBeNull();
    expect(await etat(id)).toEqual(avant);
    const { data } = await b.client.from('programmes_modeles').select('id').eq('id', id);
    expect(data).toEqual([]);
  });

  it('privilèges : exécutable par authenticated seulement', async () => {
    const droits = await pg(async c => (await c.query(
      `SELECT has_function_privilege('anon', 'public.enregistrer_modele(uuid, jsonb)', 'EXECUTE') AS anon,
              has_function_privilege('authenticated', 'public.enregistrer_modele(uuid, jsonb)', 'EXECUTE') AS authenticated,
              has_function_privilege('service_role', 'public.enregistrer_modele(uuid, jsonb)', 'EXECUTE') AS service_role`,
    )).rows[0]);
    expect(droits).toEqual({ anon: false, authenticated: true, service_role: false });
  });
});
