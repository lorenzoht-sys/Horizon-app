// tests/db/programme-enregistrement.spec.ts
//
// Enregistrement atomique d'un programme modifié (migration 20261214100000, lot Q-51) contre une VRAIE pile
// Supabase locale. L'appel est celui de l'écran : enregistrerModificationProgramme (src/lib/acces/
// programmesV2.ts) avec le client et le jeton du praticien.
//   - séances et exercices conservés gardent leur identifiant : l'historique du bénéficiaire reste ;
//   - une séance ou un exercice déjà réalisé quitte le programme sans être effacé (retire_le, 20261230100000) ;
//   - une erreur en cours de route annule tout (plus d'état « partiel ») ;
//   - un autre praticien ne peut rien ;
//   - concurrence : une validation du bénéficiaire en cours pendant l'enregistrement n'est jamais effacée.
//
// ⚠️ BASE LOCALE UNIQUEMENT (voir fixtures-facturation.ts).
//   supabase start && supabase db reset && npm run test:db

import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import {
  creerProgramme, enregistrerModificationProgramme, type ClientProgrammes, type ProgrammeAEnregistrer,
} from '../../src/lib/acces/programmesV2.js';
import { API_URL, DB_URL, clesLocales, creerPraticien, pg, pileDisponible, type Praticien } from './fixtures-facturation.js';

const DISPONIBLE = await pileDisponible();
const decrire = describe.skipIf(!DISPONIBLE);

interface Programme { id: string; participantId: string; sA: string; sB: string; eA1: string; eA2: string; eB1: string; spA: string }

decrire('Enregistrement atomique d\'un programme (enregistrer_programme)', () => {
  const { service, anon } = clesLocales() ?? { service: 'absente', anon: 'absente' };
  const serviceClient = createClient(API_URL, service, { auth: { persistSession: false }, realtime: { transport: class {} as unknown as typeof WebSocket } });
  const pro = () => creerPraticien(serviceClient, anon, true);

  const clientDe = (p: Praticien): ClientProgrammes => ({
    rpc: async (fonction, args) => {
      const { data, error } = await p.client.rpc(fonction, args);
      return { data, error };
    },
  });
  const enregistrer = (p: Praticien, id: string, data: ProgrammeAEnregistrer) =>
    enregistrerModificationProgramme(clientDe(p), id, data);

  /** Programme de deux séances ; le bénéficiaire a réalisé la séance A (deux exercices) et laissé un retour. */
  async function programmeAvecHistorique(p: Praticien): Promise<Programme> {
    const r: Programme = {
      id: randomUUID(), participantId: randomUUID(), sA: randomUUID(), sB: randomUUID(),
      eA1: randomUUID(), eA2: randomUUID(), eB1: randomUUID(), spA: randomUUID(),
    };
    await pg(async c => {
      await c.query(`INSERT INTO public.participants (id, praticien_id, nom, prenom, rgpd) VALUES ($1, $2, 'BenefProg', 'Alice', '{"consentementObtenu": true}'::jsonb)`, [r.participantId, p.id]);
      await c.query(`INSERT INTO public.programmes (id, participant_id, praticien_id, nom, titre, type, date_debut) VALUES ($1, $2, $3, 'Programme', 'Programme', 'domicile', CURRENT_DATE)`, [r.id, r.participantId, p.id]);
      await c.query(`INSERT INTO public.programme_seances (id, programme_id, nom, ordre) VALUES ($1, $3, 'Séance A', 1), ($2, $3, 'Séance B', 2)`, [r.sA, r.sB, r.id]);
      await c.query(`INSERT INTO public.programme_exercices (id, seance_id, nom, ordre) VALUES ($1, $4, 'Squat', 1), ($2, $4, 'Fente', 2), ($3, $5, 'Marche', 1)`, [r.eA1, r.eA2, r.eB1, r.sA, r.sB]);
      await c.query(`INSERT INTO public.programme_planning (programme_id, seance_id, jour) VALUES ($1, $2, 'lundi'), ($1, $3, 'jeudi')`, [r.id, r.sA, r.sB]);
      await c.query(`INSERT INTO public.seances_patient (id, participant_id, programme_id, seance_id, statut) VALUES ($1, $2, $3, $4, 'terminee')`, [r.spA, r.participantId, r.id, r.sA]);
      await c.query(`INSERT INTO public.exercices_realises (seance_patient_id, exercice_id, realise) VALUES ($1, $2, true), ($1, $3, false)`, [r.spA, r.eA1, r.eA2]);
      await c.query(`INSERT INTO public.retours_seance (participant_id, seance_id, praticien_id, date, borg_rpe, bien_etre) VALUES ($1, $2, $3, CURRENT_DATE, 5, 4)`, [r.participantId, r.spA, p.id]);
    });
    return r;
  }

  /** Payload tel que ProgrammePage le construit depuis le programme chargé (tempId = identifiant en base). */
  const payloadInchange = (r: Programme): ProgrammeAEnregistrer => ({
    nom: 'Programme',
    type: 'domicile',
    seances: [
      { tempId: r.sA, nom: 'Séance A', exercices: [
        { tempId: r.eA1, nom: 'Squat', series: 3, repetitions: 10 },
        { tempId: r.eA2, nom: 'Fente', series: 3, repetitions: 10 },
      ] },
      { tempId: r.sB, nom: 'Séance B', exercices: [{ tempId: r.eB1, nom: 'Marche', dureeSecondes: 600 }] },
    ],
    planning: { lundi: r.sA, jeudi: r.sB },
  });

  /** Photographie de tout ce que l'enregistrement peut toucher. */
  const etat = (r: Programme) => pg(async c => {
    const q = async (sql: string) => (await c.query(sql, [r.id])).rows;
    return {
      programme: (await q(`SELECT nom, titre, objectif FROM public.programmes WHERE id = $1`))[0],
      seances: await q(`SELECT id, nom, ordre FROM public.programme_seances WHERE programme_id = $1 ORDER BY ordre, id`),
      exercices: await q(`SELECT pe.id, pe.seance_id, pe.nom, pe.ordre, pe.series, pe.repetitions, pe.duree_secondes
                            FROM public.programme_exercices pe JOIN public.programme_seances ps ON ps.id = pe.seance_id
                           WHERE ps.programme_id = $1 ORDER BY ps.ordre, pe.ordre, pe.id`),
      planning: await q(`SELECT jour, seance_id FROM public.programme_planning WHERE programme_id = $1 ORDER BY jour`),
      seancesPatient: await q(`SELECT id, seance_id FROM public.seances_patient WHERE programme_id = $1 ORDER BY id`),
      exercicesRealises: await q(`SELECT er.exercice_id FROM public.exercices_realises er JOIN public.seances_patient sp ON sp.id = er.seance_patient_id
                                   WHERE sp.programme_id = $1 ORDER BY er.exercice_id`),
      retours: await q(`SELECT rs.seance_id FROM public.retours_seance rs JOIN public.seances_patient sp ON sp.id = rs.seance_id WHERE sp.programme_id = $1`),
    };
  });

  it('modifier une séance réalisée conserve identifiants, séances réalisées, exercices réalisés et retours', async () => {
    const p = await pro();
    const r = await programmeAvecHistorique(p);
    const avant = await etat(r);
    const payload = payloadInchange(r);
    payload.seances[0].nom = 'Séance A bis';
    payload.seances[0].exercices[0].repetitions = 12;

    expect(await enregistrer(p, r.id, payload)).toEqual({ ok: true });

    const apres = await etat(r);
    expect(apres.seances.map(s => s.id)).toEqual([r.sA, r.sB]);
    expect(apres.exercices.map(e => e.id)).toEqual([r.eA1, r.eA2, r.eB1]);
    expect(apres.seances[0]).toMatchObject({ nom: 'Séance A bis', ordre: 1 });
    expect(apres.exercices[0]).toMatchObject({ repetitions: 12, series: 3, ordre: 1 });
    expect(apres.exercices[2]).toMatchObject({ duree_secondes: 600, series: null });
    expect(apres.seancesPatient).toEqual(avant.seancesPatient);
    expect(apres.exercicesRealises).toEqual(avant.exercicesRealises);
    expect(apres.retours).toEqual([{ seance_id: r.spA }]);
  });

  const retires = (r: Programme) => pg(async c => (await c.query(
    `SELECT id FROM public.programme_seances WHERE programme_id = $1 AND retire_le IS NOT NULL
     UNION ALL SELECT pe.id FROM public.programme_exercices pe JOIN public.programme_seances ps ON ps.id = pe.seance_id
      WHERE ps.programme_id = $1 AND pe.retire_le IS NOT NULL`, [r.id])).rows.map(x => x.id as string).sort());

  it('retirer une séance déjà réalisée l\'archive avec ses exercices, historique intact', async () => {
    const p = await pro();
    const r = await programmeAvecHistorique(p);
    const avant = await etat(r);
    const payload = payloadInchange(r);
    payload.seances = [payload.seances[1]];
    payload.planning = { jeudi: r.sB };

    expect(await enregistrer(p, r.id, payload)).toEqual({ ok: true });
    expect(await retires(r)).toEqual([r.sA, r.eA1, r.eA2].sort());
    const apres = await etat(r);
    expect(apres.seancesPatient).toEqual(avant.seancesPatient);
    expect(apres.exercicesRealises).toEqual(avant.exercicesRealises);
    expect(apres.retours).toEqual(avant.retours);
    expect(apres.planning).toEqual([{ jour: 'jeudi', seance_id: r.sB }]);
  });

  it('retirer un exercice déjà réalisé l\'archive ; un écran resté ouvert qui le renvoie le réactive', async () => {
    const p = await pro();
    const r = await programmeAvecHistorique(p);
    const avant = await etat(r);
    const payload = payloadInchange(r);
    payload.seances[0].exercices = [payload.seances[0].exercices[1]];

    expect(await enregistrer(p, r.id, payload)).toEqual({ ok: true });
    expect(await retires(r)).toEqual([r.eA1]);
    expect((await etat(r)).exercicesRealises).toEqual(avant.exercicesRealises);

    // Enregistrer de nouveau sans lui ne l'efface pas.
    expect(await enregistrer(p, r.id, payload)).toEqual({ ok: true });
    expect(await retires(r)).toEqual([r.eA1]);

    expect(await enregistrer(p, r.id, payloadInchange(r))).toEqual({ ok: true });
    expect(await retires(r)).toEqual([]);
  });

  it('plusieurs séances un même jour, dans l\'ordre ; charge, récupération, bibliothèque et niveau gardés', async () => {
    const p = await pro();
    const r = await programmeAvecHistorique(p);
    const payload = payloadInchange(r);
    payload.planning = { lundi: [r.sB, r.sA, r.sB], mardi: r.sA, jeudi: null };
    Object.assign(payload.seances[0].exercices[0], { charge: ' 2 kg ', recuperationSecondes: 45, exerciceId: 'eq-unipodal', niveau: '2' });

    expect(await enregistrer(p, r.id, payload)).toEqual({ ok: true });
    const lu = await pg(async c => ({
      planning: (await c.query(`SELECT jour, ordre, seance_id FROM public.programme_planning WHERE programme_id = $1 ORDER BY jour, ordre`, [r.id])).rows,
      exercice: (await c.query(`SELECT charge, recuperation_secondes, bibliotheque_id, niveau FROM public.programme_exercices WHERE id = $1`, [r.eA1])).rows[0],
    }));
    expect(lu.planning).toEqual([
      { jour: 'lundi', ordre: 1, seance_id: r.sB }, { jour: 'lundi', ordre: 2, seance_id: r.sA }, { jour: 'lundi', ordre: 3, seance_id: r.sB },
      { jour: 'mardi', ordre: 1, seance_id: r.sA },
    ]);
    expect(lu.exercice).toEqual({ charge: '2 kg', recuperation_secondes: 45, bibliotheque_id: 'eq-unipodal', niveau: '2' });
  });

  it('refaire une séance le même jour : un passage de plus, jamais deux fois le même', async () => {
    const p = await pro();
    const r = await programmeAvecHistorique(p);
    const faire = (passage: number) => pg(async c => {
      try {
        await c.query(`INSERT INTO public.seances_patient (participant_id, programme_id, seance_id, date_seance, statut, passage) VALUES ($1, $2, $3, '2099-03-01', 'terminee', $4)`, [r.participantId, r.id, r.sB, passage]);
        return 'ok';
      } catch (e) { return (e as { constraint?: string }).constraint; }
    });
    expect(await faire(1)).toBe('ok');
    expect(await faire(1)).toBe('seances_patient_passage_unique_idx');
    expect(await faire(2)).toBe('ok');
    expect(await faire(11)).toBe('seances_patient_passage_valide');
  });

  it('raison : seulement pour un exercice passé ou une séance non faite', async () => {
    const p = await pro();
    const r = await programmeAvecHistorique(p);
    const essai = (sql: string, v: unknown[]) => pg(async c => { try { await c.query(sql, v); return 'ok'; } catch (e) { return (e as { constraint?: string }).constraint; } });
    const exercice = `INSERT INTO public.exercices_realises (seance_patient_id, exercice_id, realise, raison) VALUES ($1, $2, $3, $4)`;
    expect(await essai(exercice, [r.spA, r.eB1, false, 'douleur'])).toBe('ok');
    expect(await essai(exercice, [r.spA, r.eB1, true, 'douleur'])).toBe('exercices_realises_raison_connue');
    expect(await essai(exercice, [r.spA, r.eB1, false, 'inconnue'])).toBe('exercices_realises_raison_connue');
    const seance = `INSERT INTO public.seances_patient (participant_id, programme_id, seance_id, date_seance, statut, raison) VALUES ($1, $2, $3, $4, $5, $6)`;
    expect(await essai(seance, [r.participantId, r.id, r.sB, '2099-02-01', 'non_realisee', 'fatigue'])).toBe('ok');
    expect(await essai(seance, [r.participantId, r.id, r.sB, '2099-02-02', 'terminee', 'fatigue'])).toBe('seances_patient_raison_connue');
  });

  it('retire séance et exercice sans historique, ajoute les nouveaux, recrée le planning', async () => {
    const p = await pro();
    const r = await programmeAvecHistorique(p);
    const payload = payloadInchange(r);
    payload.seances[1] = { tempId: 'tmp-c', nom: 'Séance C', exercices: [{ tempId: 'tmp-x', nom: 'Gainage' }] };
    payload.seances[0].exercices.push({ tempId: 'tmp-y', nom: 'Pont' });
    payload.planning = { lundi: r.sA, vendredi: 'tmp-c' };

    expect(await enregistrer(p, r.id, payload)).toEqual({ ok: true });

    const apres = await etat(r);
    expect(apres.seances.map(s => s.nom)).toEqual(['Séance A', 'Séance C']);
    expect(apres.seances[0].id).toBe(r.sA);
    const sC = apres.seances[1].id as string;
    expect(apres.exercices.map(e => [e.nom, e.seance_id, e.ordre])).toEqual([
      ['Squat', r.sA, 1], ['Fente', r.sA, 2], ['Pont', r.sA, 3], ['Gainage', sC, 1],
    ]);
    expect(apres.exercices.slice(0, 2).map(e => e.id)).toEqual([r.eA1, r.eA2]);
    expect(apres.planning).toEqual([{ jour: 'lundi', seance_id: r.sA }, { jour: 'vendredi', seance_id: sC }]);
    expect(apres.seancesPatient.map(s => s.id)).toEqual([r.spA]);
  });

  it('une erreur en cours de route annule tout : aucun état partiel', async () => {
    const p = await pro();
    const r = await programmeAvecHistorique(p);
    const avant = await etat(r);
    const payload = payloadInchange(r);
    payload.nom = 'Nouveau nom';
    payload.seances[0].nom = 'Séance A bis';
    payload.seances[1].exercices = [];   // l'exercice Marche, sans historique, serait supprimé
    // Dernier exercice avec un nombre de séries non entier : '1.5'::integer échoue dans la fonction, après
    // les premières écritures (programme, séances A et B, séance D).
    payload.seances.push({ tempId: 'tmp-d', nom: 'Séance D', exercices: [{ nom: 'Gainage', series: 1.5 }] });

    expect(await enregistrer(p, r.id, payload)).toEqual({ ok: false, message: 'Erreur lors de la mise à jour' });
    expect(await etat(r)).toEqual(avant);
  });

  it('des identifiants d\'un autre programme (du même praticien ou d\'un autre) deviennent de nouvelles lignes', async () => {
    // F-13/F-14 : les `ref` viennent du navigateur. Une séance ou un exercice d'un autre programme ne doit être
    // ni modifié, ni déplacé, ni supprimé : seul ce qui appartient au programme enregistré est conservé.
    const p = await pro();
    const autre = await pro();
    const r = await programmeAvecHistorique(p);
    const memePraticien = await programmeAvecHistorique(p);
    const autrePraticien = await programmeAvecHistorique(autre);
    const avantMeme = await etat(memePraticien);
    const avantAutre = await etat(autrePraticien);
    const payload = payloadInchange(r);
    // Exercice d'un autre programme glissé dans une séance conservée.
    payload.seances[0].exercices.push({ tempId: memePraticien.eB1, nom: 'Intrus exercice même praticien' });
    // Séances d'autres programmes, dont l'une porte un exercice d'un autre praticien.
    payload.seances.push(
      { tempId: memePraticien.sB, nom: 'Intrus séance même praticien', exercices: [{ tempId: autrePraticien.eB1, nom: 'Intrus exercice autre praticien' }] },
      { tempId: autrePraticien.sB, nom: 'Intrus séance autre praticien', exercices: [] },
    );
    payload.planning = { lundi: r.sA, jeudi: r.sB, vendredi: autrePraticien.sB };

    expect(await enregistrer(p, r.id, payload)).toEqual({ ok: true });

    // Les autres programmes sont strictement intacts (rien de modifié, déplacé ni supprimé).
    expect(await etat(memePraticien)).toEqual(avantMeme);
    expect(await etat(autrePraticien)).toEqual(avantAutre);

    const apres = await etat(r);
    const idsEtrangers = [memePraticien.sB, memePraticien.eB1, autrePraticien.sB, autrePraticien.eB1];
    expect(apres.seances.map(s => s.nom)).toEqual(['Séance A', 'Séance B', 'Intrus séance même praticien', 'Intrus séance autre praticien']);
    expect(apres.seances.slice(0, 2).map(s => s.id)).toEqual([r.sA, r.sB]);
    const nouvellesSeances = apres.seances.slice(2).map(s => s.id as string);
    const nouveauxExercices = apres.exercices.filter(e => String(e.nom).startsWith('Intrus')).map(e => e.id as string);
    expect(nouveauxExercices).toHaveLength(2);
    for (const id of [...nouvellesSeances, ...nouveauxExercices]) expect(idsEtrangers).not.toContain(id);
    expect(apres.exercices.find(e => e.nom === 'Intrus exercice même praticien')?.seance_id).toBe(r.sA);
    expect(apres.exercices.find(e => e.nom === 'Intrus exercice autre praticien')?.seance_id).toBe(nouvellesSeances[0]);
    expect(apres.planning).toEqual([
      { jour: 'jeudi', seance_id: r.sB }, { jour: 'lundi', seance_id: r.sA }, { jour: 'vendredi', seance_id: nouvellesSeances[1] },
    ]);
  });

  it('un autre praticien ne peut ni modifier ni vider le programme', async () => {
    const p = await pro();
    const autre = await pro();
    const r = await programmeAvecHistorique(p);
    const avant = await etat(r);
    const payload = payloadInchange(r);
    payload.nom = 'Pris par un autre';
    payload.seances = [];

    expect(await enregistrer(autre, r.id, payload)).toEqual({ ok: false, message: 'Erreur lors de la mise à jour' });
    const { error } = await autre.client.rpc('enregistrer_programme', { p_programme_id: r.id, p_contenu: { nom: 'x', type: 'domicile', seances: [], planning: {} } });
    expect(error?.message).toBe('Programme introuvable');
    expect(await etat(r)).toEqual(avant);
  });

  it('anon ne peut pas appeler la fonction', async () => {
    const p = await pro();
    const r = await programmeAvecHistorique(p);
    const anonyme = createClient(API_URL, anon, { auth: { persistSession: false }, realtime: { transport: class {} as unknown as typeof WebSocket } });
    const { error } = await anonyme.rpc('enregistrer_programme', { p_programme_id: r.id, p_contenu: { nom: 'x', type: 'domicile', seances: [], planning: {} } });
    expect(error?.message).toMatch(/permission denied/);
    expect((await etat(r)).seances).toHaveLength(2);
  });

  it('concurrence : une validation en cours de la séance retirée est attendue, puis la séance est archivée, jamais effacée', async () => {
    const p = await pro();
    const r = await programmeAvecHistorique(p);
    const payload = payloadInchange(r);
    payload.seances = [payload.seances[0]];
    payload.planning = { lundi: r.sA };

    // Le bénéficiaire valide la séance B (api/patient/seance.ts), transaction pas encore validée.
    const patient = new Client({ connectionString: DB_URL });
    await patient.connect();
    try {
      await patient.query('BEGIN');
      await patient.query(`INSERT INTO public.seances_patient (participant_id, programme_id, seance_id, statut) VALUES ($1, $2, $3, 'terminee')`, [r.participantId, r.id, r.sB]);

      let fini = false;
      const enCours = enregistrer(p, r.id, payload).then(res => { fini = true; return res; });
      await new Promise(attente => setTimeout(attente, 800));
      expect(fini).toBe(false);   // l'enregistrement attend le verrou

      await patient.query('COMMIT');
      expect(await enCours).toEqual({ ok: true });
      expect(await retires(r)).toEqual([r.sB]);
    } finally {
      await patient.end();
    }
    expect((await etat(r)).seancesPatient.map(s => s.seance_id).sort()).toEqual([r.sA, r.sB].sort());
  });

  it('concurrence : une validation qui arrive pendant l\'enregistrement attend, puis est refusée, jamais effacée en silence', async () => {
    const p = await pro();
    const r = await programmeAvecHistorique(p);

    // L'enregistrement du praticien, ouvert et pas encore validé (même appel, même rôle que PostgREST).
    const praticien = new Client({ connectionString: DB_URL });
    const patient = new Client({ connectionString: DB_URL });
    await praticien.connect();
    await patient.connect();
    try {
      await praticien.query('BEGIN');
      await praticien.query('SET LOCAL ROLE authenticated');
      await praticien.query(`SELECT set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: p.id, role: 'authenticated' })]);
      const { rows } = await praticien.query(`SELECT public.enregistrer_programme($1, $2::jsonb) AS r`, [r.id, JSON.stringify({
        nom: 'Programme', type: 'domicile', planning: { lundi: r.sA },
        seances: [{ ref: r.sA, nom: 'Séance A', exercices: [{ ref: r.eA1, nom: 'Squat' }, { ref: r.eA2, nom: 'Fente' }] }],
      })]);
      expect(rows).toHaveLength(1);

      const suivi: { issue?: Error | null } = {};
      const validation = patient.query(
        `INSERT INTO public.seances_patient (participant_id, programme_id, seance_id, statut) VALUES ($1, $2, $3, 'terminee')`,
        [r.participantId, r.id, r.sB],
      ).then(() => { suivi.issue = null; }, (e: Error) => { suivi.issue = e; });
      await new Promise(attente => setTimeout(attente, 800));
      expect(suivi.issue).toBeUndefined();   // la validation attend la fin de l'enregistrement

      await praticien.query('COMMIT');
      await validation;
      expect(suivi.issue?.message).toMatch(/foreign key/);   // refusée : la séance n'existe plus
    } finally {
      await praticien.end();
      await patient.end();
    }
    const apres = await etat(r);
    expect(apres.seances.map(s => s.id)).toEqual([r.sA]);
    expect(apres.seancesPatient.map(s => s.id)).toEqual([r.spA]);   // l'historique d'avant est intact
  });

  // ── Création (creer_programme, migration 20261226100000) ─────────────────
  const nouveau = (): ProgrammeAEnregistrer => ({
    nom: 'Nouveau', objectif: 'Marcher', objectifSeancesAutonomes: 3, type: 'domicile',
    seances: [
      { tempId: 'a', nom: 'Jambes', exercices: [{ nom: 'Squat', series: 3, repetitions: 10 }, { nom: 'Fente' }] },
      { tempId: 'b', nom: 'Marche', exercices: [{ nom: 'Marche', dureeSecondes: 600 }] },
    ],
    planning: { lundi: 'a', jeudi: 'a', vendredi: 'b' },
  });
  const programmesDe = (participantId: string) => pg(async c => (await c.query(
    `SELECT id, praticien_id, nom, titre, objectif, objectif_seances_autonomes, type, actif FROM public.programmes WHERE participant_id = $1 AND nom = 'Nouveau'`, [participantId])).rows);

  it('création : programme, séances, exercices et planning écrits ensemble, au nom du praticien', async () => {
    const p = await pro();
    const r = await programmeAvecHistorique(p);
    expect(await creerProgramme(clientDe(p), r.participantId, nouveau())).toBe(true);
    const [cree, ...autres] = await programmesDe(r.participantId);
    expect(autres).toEqual([]);
    expect(cree).toMatchObject({ praticien_id: p.id, titre: 'Nouveau', objectif: 'Marcher', objectif_seances_autonomes: 3, type: 'domicile', actif: true });
    const e = await etat({ ...r, id: cree.id as string });
    expect(e.seances.map(s => [s.nom, s.ordre])).toEqual([['Jambes', 1], ['Marche', 2]]);
    expect(e.exercices.map(x => [x.nom, x.ordre])).toEqual([['Squat', 1], ['Fente', 2], ['Marche', 1]]);
    expect(e.planning.map(x => x.jour)).toEqual(['jeudi', 'lundi', 'vendredi']);
  });

  it('création : un seul exercice refusé et rien n\'est créé', async () => {
    const p = await pro();
    const r = await programmeAvecHistorique(p);
    const payload = nouveau();
    payload.seances[1].exercices.push({ nom: 'Gainage', series: 1.5 });   // '1.5'::integer échoue en dernier
    expect(await creerProgramme(clientDe(p), r.participantId, payload)).toBe(false);
    expect(await programmesDe(r.participantId)).toEqual([]);
  });

  it('création : impossible pour le bénéficiaire d\'un autre praticien, ou sans connexion', async () => {
    const p = await pro();
    const autre = await pro();
    const r = await programmeAvecHistorique(p);
    expect(await creerProgramme(clientDe(autre), r.participantId, nouveau())).toBe(false);
    const anonyme = createClient(API_URL, anon, { auth: { persistSession: false }, realtime: { transport: class {} as unknown as typeof WebSocket } });
    const { error } = await anonyme.rpc('creer_programme', { p_participant_id: r.participantId, p_contenu: { nom: 'Nouveau', type: 'domicile', seances: [], planning: {} } });
    expect(error?.message).toMatch(/permission denied/);
    expect(await programmesDe(r.participantId)).toEqual([]);
  });

  it('un programme a toujours un type : sans lui, l\'application le cacherait (20261227100000)', async () => {
    const p = await pro();
    const r = await programmeAvecHistorique(p);
    const ligne = { participant_id: r.participantId, titre: 'Sans type', date_debut: '2099-01-01' };
    const cree = await p.client.from('programmes').insert(ligne).select('type').single();
    expect(cree.data?.type).toBe('domicile');
    expect((await p.client.from('programmes').insert({ ...ligne, type: null })).error?.code).toBe('23502');
    expect((await p.client.from('programmes').insert({ ...ligne, type: 'inconnu' })).error?.code).toBe('23514');
  });
});
