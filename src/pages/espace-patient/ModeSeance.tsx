import { reglagesExercice } from '../../lib/reglagesExercice';
import { useEffect, useState } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { toast } from 'sonner';
import type { ProgrammeSeanceV2 } from '../../types';
import { patientSauvegarderSeance, patientEnvoyerRetour } from '../../lib/patientApi';
import { dateCivileParis } from '../../lib/tarifsContrats';
import { CONSIGNE_DOULEUR, RAISONS_EXERCICE, type RaisonExercice } from '../../lib/raisonsPatient';
import { garderSeanceEnCours, lireSeanceEnCours, oublierSeanceEnCours } from '../../lib/seanceEnCours';
import { dosageEnClair } from '../../lib/dosage';
import { AideSeries } from './AideSeries';
import { ConsignesExercice } from './Elements';
import { C } from './communs';

// ── Mode séance ──────────────────────────────────────────────────────────────

export interface SeanceActive {
  seance: ProgrammeSeanceV2;
  progId: string;
  progNom: string;
  /** 1 la première fois ce jour-là, 2 quand on la refait. */
  passage: number;
}

interface SeanceEnregistree {
  id: string;
  dateSeance: string;
  statut: 'terminee' | 'partielle';
  commentaire: string | null;
  nbRealises: number;
  nbTotal: number;
}

/** Garde l'écran allumé pendant la séance : les mains sont prises, et le chrono doit rester visible. */
function useEcranAllume() {
  useEffect(() => {
    let verrou: WakeLockSentinel | null = null;
    let fini = false;
    const demander = () => {
      if (document.visibilityState !== 'visible' || !navigator.wakeLock) return;
      navigator.wakeLock.request('screen').then(v => { if (fini) void v.release(); else verrou = v; }).catch(() => undefined);
    };
    demander();
    document.addEventListener('visibilitychange', demander);
    return () => { fini = true; document.removeEventListener('visibilitychange', demander); void verrou?.release().catch(() => undefined); };
  }, []);
}

interface ExState {
  id: string;
  realise: boolean | null;
  commentaire: string;
  raison?: RaisonExercice;
}

export function ModeSeance({
  seanceActive,
  token,
  participantId,
  objectifSeancesAutonomes,
  seancesAutonomesRealisees,
  onTermine,
}: {
  seanceActive: SeanceActive;
  token: string;
  /** null : le praticien consulte cet espace, rien n'est gardé sur son appareil. */
  participantId: string | null;
  objectifSeancesAutonomes?: number;
  seancesAutonomesRealisees: number;
  /** null : quittée sans enregistrer. */
  onTermine: (resultat: SeanceEnregistree | null) => void;
}) {
  const { seance, progId } = seanceActive;
  const exercices = [...seance.exercices].sort((a, b) => a.ordre - b.ordre);

  useEcranAllume();
  // Séance commencée plus tôt aujourd'hui et interrompue : on reprend au même exercice (src/lib/seanceEnCours.ts).
  const [reprise] = useState(() => {
    const s = participantId ? lireSeanceEnCours<ExState>(participantId, dateCivileParis(new Date())) : null;
    return s?.seanceId === seance.id && s.passage === seanceActive.passage ? s : null;
  });
  const [envoiId] = useState(() => reprise?.id ?? uuidv4());
  const [idx, setIdx] = useState(Math.min(reprise?.idx ?? 0, exercices.length - 1));
  const [quitter, setQuitter] = useState(false);
  const [states, setStates] = useState<ExState[]>(
    exercices.map(ex => reprise?.exercices.find(e => e.id === ex.id) ?? { id: ex.id, realise: null, commentaire: '' })
  );
  const [showComment, setShowComment] = useState(false);
  const [demandeRaison, setDemandeRaison] = useState(false);
  const [showFin, setShowFin] = useState(reprise?.fin ?? false);
  const [commentaireGlobal, setCommentaireGlobal] = useState(reprise?.commentaire ?? '');
  const [saving, setSaving] = useState(false);
  const [erreurSauvegarde, setErreurSauvegarde] = useState<string | null>(null);
  const [startTime] = useState(() => Date.now() - (reprise?.ecouleMs ?? 0));
  const [showRetour, setShowRetour] = useState(false);
  const [enregistree, setEnregistree] = useState<SeanceEnregistree | null>(null);
  const [seanceId, setSeanceId] = useState<string | null>(null);
  const [borgRpe, setBorgRpe] = useState<number | null>(null);
  const [bienEtre, setBienEtre] = useState<number | null>(null);
  const [sendingRetour, setSendingRetour] = useState(false);
  const [erreurRetour, setErreurRetour] = useState(false);

  const commencee = states.some(e => e.realise !== null || e.commentaire.trim());
  useEffect(() => {
    if (!participantId || !commencee || enregistree) return;
    garderSeanceEnCours({
      id: envoiId, participantId, jour: dateCivileParis(new Date()), seanceId: seance.id, passage: seanceActive.passage,
      idx, exercices: states, fin: showFin, commentaire: commentaireGlobal, ecouleMs: Date.now() - startTime,
    });
  }, [participantId, commencee, enregistree, envoiId, seance.id, seanceActive.passage, idx, states, showFin, commentaireGlobal, startTime]);

  function quitterSansGarder() {
    oublierSeanceEnCours();
    onTermine(null);
  }

  const ex = exercices[idx];
  const exState = states[idx];
  const realises = states.filter(s => s.realise === true).length;
  const passes  = states.filter(s => s.realise === false).length;

  function marquer(realise: boolean, raison?: RaisonExercice) {
    const newStates = states.map((s, i) => i === idx ? { ...s, realise, raison } : s);
    setDemandeRaison(false);
    if (raison === 'douleur') toast.info(`C’est noté. ${CONSIGNE_DOULEUR}`, { duration: 6000 });
    setStates(newStates);
    setShowComment(false);
    if (idx < exercices.length - 1) {
      setIdx(idx + 1);
    } else {
      setShowFin(true);
    }
  }

  /** Revenir sur l'exercice d'avant, pour corriger un appui trop rapide. */
  function precedent() {
    setDemandeRaison(false);
    setShowComment(false);
    if (showFin) setShowFin(false); else setIdx(i => Math.max(0, i - 1));
  }

  function updateComment(c: string) {
    setStates(prev => prev.map((s, i) => i === idx ? { ...s, commentaire: c } : s));
  }

  async function sauvegarder() {
    setSaving(true);
    setErreurSauvegarde(null);
    try {
      const total = exercices.length;
      const statut = realises === total ? 'terminee' : 'partielle';
      const dureeMins = Math.max(1, Math.round((Date.now() - startTime) / 60000));

      const dateSeance = dateCivileParis(new Date());
      const result = await patientSauvegarderSeance(token, {
        id: envoiId,
        programmeId: progId,
        seanceId: seance.id,
        dateSeance,
        passage: seanceActive.passage,
        statut,
        commentairePatient: commentaireGlobal.trim() || null,
        dureeMinutes: dureeMins,
        exercices: states.map(es => ({
          id: es.id,
          realise: es.realise ?? false,
          commentaire: es.commentaire.trim() || undefined,
          raison: es.raison,
        })),
      });

      if (!result.ok) {
        setErreurSauvegarde(result.error ?? "L'enregistrement a échoué (problème de connexion). Vos réponses n'ont pas été perdues : réessayez.");
        setSaving(false);
        return;
      }
      oublierSeanceEnCours();
      if (objectifSeancesAutonomes) {
        const nb = Math.min(seancesAutonomesRealisees + 1, objectifSeancesAutonomes);
        toast.success(`Séance enregistrée : ${nb} sur ${objectifSeancesAutonomes}, continuez !`);
      }
      setEnregistree({
        id: result.seancePatientId ?? `${seance.id}-${seanceActive.passage}`, dateSeance, statut,
        commentaire: commentaireGlobal.trim() || null, nbRealises: realises, nbTotal: total,
      });
      setSeanceId(result.seancePatientId ?? null);
      setShowRetour(true); // Proposer le formulaire de ressenti — séance déjà enregistrée
    } finally {
      setSaving(false);
    }
  }

  // ── Formulaire retour post-séance (Borg RPE + bien-être) ────────────────────
  // Apparaît après la sauvegarde réussie. Optionnel : "Passer" ferme sans enregistrer.

  const NIVEAUX_EFFORT = [
    { label: 'Très facile', borg: 2,  couleur: '#16A34A' },
    { label: 'Facile',      borg: 4,  couleur: '#65A84E' },
    { label: 'Modéré',      borg: 6,  couleur: '#CA8A04' },
    { label: 'Difficile',   borg: 8,  couleur: '#EA580C' },
    { label: 'Très difficile', borg: 10, couleur: '#DC2626' },
  ] as const;

  const NIVEAUX_BIEN_ETRE = [
    { label: 'Très bien',  val: 1, couleur: '#16A34A' },
    { label: 'Bien',       val: 2, couleur: '#65A84E' },
    { label: 'Correct',    val: 3, couleur: '#CA8A04' },
    { label: 'Fatigué',    val: 4, couleur: '#EA580C' },
    { label: 'Épuisé',     val: 5, couleur: '#DC2626' },
  ] as const;

  async function soumettreRetour() {
    if (borgRpe === null || bienEtre === null) return;
    setSendingRetour(true);
    setErreurRetour(false);
    const ok = await patientEnvoyerRetour(token, { seanceId, borgRpe, bienEtre });
    setSendingRetour(false);
    if (!ok) { setErreurRetour(true); return; }
    onTermine(enregistree);
  }

  if (showRetour) {
    const btnStyle = (couleur: string, selected: boolean): React.CSSProperties => ({
      flex: '1 1 0',
      minWidth: 58,
      padding: '14px 6px',
      border: `2.5px solid ${selected ? couleur : '#E0EEEE'}`,
      borderRadius: 14,
      background: selected ? couleur + '18' : 'white',
      color: selected ? couleur : C.text,
      fontWeight: selected ? 700 : 500,
      fontSize: 13,
      lineHeight: 1.3,
      cursor: 'pointer',
      textAlign: 'center',
      transition: 'all 0.15s ease',
    });

    return (
      <div style={{
        position: 'fixed', inset: 0, background: C.bg, zIndex: 200,
        display: 'flex', flexDirection: 'column', alignItems: 'center',
        justifyContent: 'safe center', overflowY: 'auto', padding: '32px 20px',
        maxWidth: 600, margin: '0 auto', fontFamily: 'var(--font-sans)',
      }}>
        <div style={{ fontSize: 20, fontWeight: 800, color: C.dark, marginBottom: 4, textAlign: 'center' }}>
          Votre ressenti après la séance
        </div>
        <div style={{ fontSize: 13, color: C.muted, marginBottom: 32, textAlign: 'center' }}>
          Deux questions, environ 10 secondes.
        </div>

        {/* Question 1 — Effort */}
        <div style={{ width: '100%', marginBottom: 28 }}>
          <div style={{ fontSize: 17, fontWeight: 700, color: C.dark, marginBottom: 12 }}>
            Comment était l'effort ?
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            {NIVEAUX_EFFORT.map(n => (
              <button key={n.borg} onClick={() => setBorgRpe(n.borg)} style={btnStyle(n.couleur, borgRpe === n.borg)}>
                {n.label}
              </button>
            ))}
          </div>
        </div>

        {/* Question 2 — Bien-être */}
        <div style={{ width: '100%', marginBottom: 36 }}>
          <div style={{ fontSize: 17, fontWeight: 700, color: C.dark, marginBottom: 12 }}>
            Comment vous sentez-vous ?
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            {NIVEAUX_BIEN_ETRE.map(n => (
              <button key={n.val} onClick={() => setBienEtre(n.val)} style={btnStyle(n.couleur, bienEtre === n.val)}>
                {n.label}
              </button>
            ))}
          </div>
        </div>

        {erreurRetour && (
          <div style={{ width: '100%', background: '#FFF5F5', border: '1px solid #FECACA', borderRadius: 12, padding: '12px 16px', fontSize: 13, color: '#B91C1C', marginBottom: 16, lineHeight: 1.5, textAlign: 'center' }}>
            😕 L'enregistrement a échoué (problème de connexion). Réessayez.
          </div>
        )}

        <button
          onClick={soumettreRetour}
          disabled={borgRpe === null || bienEtre === null || sendingRetour}
          style={{
            width: '100%', padding: '18px',
            background: (borgRpe !== null && bienEtre !== null && !sendingRetour) ? C.action : C.gray,
            color: 'white', border: 'none', borderRadius: 16,
            fontSize: 16, fontWeight: 800,
            cursor: (borgRpe !== null && bienEtre !== null) ? 'pointer' : 'not-allowed',
            marginBottom: 12, transition: 'background 0.2s',
          }}
        >
          {sendingRetour ? 'Enregistrement…' : 'Valider'}
        </button>

        <button
          onClick={() => onTermine(enregistree)}
          style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 13, color: C.muted, padding: 8 }}
        >
          Passer
        </button>
      </div>
    );
  }

  // ── Écran de fin ────────────────────────────────────────────────────────────
  if (showFin) {
    return (
      <div style={{
        position: 'fixed', inset: 0, background: C.bg, zIndex: 200,
        display: 'flex', flexDirection: 'column', alignItems: 'center',
        justifyContent: 'safe center', overflowY: 'auto', padding: '32px 24px',
        maxWidth: 600, margin: '0 auto',
        fontFamily: 'var(--font-sans)',
      }}>
        <div style={{ fontSize: 64, marginBottom: 16 }}>🎉</div>
        <div style={{ fontSize: 24, fontWeight: 800, color: C.dark, marginBottom: 6, textAlign: 'center' }}>
          {passes === 0 && realises < exercices.length ? 'C’est déjà ça de fait !' : 'Séance terminée !'}
        </div>
        <div style={{ fontSize: 14, color: C.muted, marginBottom: 24, textAlign: 'center' }}>
          {seance.nom} · {progId && seanceActive.progNom}
        </div>

        {/* Barre de résultat */}
        <div style={{ width: '100%', marginBottom: 16 }}>
          <div style={{ height: 8, background: '#E0EEEE', borderRadius: 10, overflow: 'hidden', marginBottom: 8 }}>
            <div style={{ height: '100%', background: C.teal, borderRadius: 10, width: `${(realises / exercices.length) * 100}%`, transition: 'width 0.6s ease' }} />
          </div>
          <div style={{ textAlign: 'center', fontSize: 13, fontWeight: 600, color: C.dark }}>
            {realises}/{exercices.length} exercices réalisés
          </div>
        </div>

        {passes > 0 && (
          <div style={{ width: '100%', marginBottom: 20, display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ fontSize: 13, color: C.green }}>✅ {realises} exercice{realises > 1 ? 's' : ''} réalisé{realises > 1 ? 's' : ''}</div>
            <div style={{ fontSize: 13, color: C.orange }}>⏭️ {passes} exercice{passes > 1 ? 's' : ''} passé{passes > 1 ? 's' : ''}</div>
          </div>
        )}

        {objectifSeancesAutonomes && (
          <div style={{ width: '100%', marginBottom: 20, background: '#F0FBFB', border: '1px solid rgba(43,191,191,0.25)', borderRadius: 12, padding: '12px 14px' }}>
            <div style={{ fontSize: 13, color: C.dark }}>
              Ce sera votre séance n° <strong>{seancesAutonomesRealisees + 1}</strong> sur les {objectifSeancesAutonomes} prévues.
            </div>
          </div>
        )}

        {/* Commentaire global */}
        <div style={{ width: '100%', marginBottom: 20 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: C.dark, marginBottom: 8 }}>
            Un mot sur votre séance ? <span style={{ color: C.muted, fontWeight: 400 }}>(optionnel)</span>
          </div>
          <textarea
            value={commentaireGlobal}
            onChange={e => setCommentaireGlobal(e.target.value.slice(0, 300))}
            rows={3}
            placeholder="Comment s'est passée cette séance ?"
            style={{ width: '100%', border: `1px solid ${C.border}`, borderRadius: 12, padding: '12px 14px', fontSize: 14, resize: 'none', boxSizing: 'border-box', fontFamily: 'inherit', outline: 'none', background: 'white' }}
          />
        </div>

        {erreurSauvegarde && (
          <div style={{ width: '100%', background: '#FFF5F5', border: '1px solid #FECACA', borderRadius: 12, padding: '12px 16px', fontSize: 13, color: '#B91C1C', marginBottom: 12, lineHeight: 1.5 }}>
            😕 {erreurSauvegarde}
          </div>
        )}

        <button
          onClick={sauvegarder}
          disabled={saving}
          style={{ width: '100%', padding: '18px', background: saving ? C.muted : C.action, color: 'white', border: 'none', borderRadius: 16, fontSize: 16, fontWeight: 800, cursor: saving ? 'not-allowed' : 'pointer', marginBottom: 12 }}
        >
          {saving ? 'Enregistrement…' : 'Enregistrer ma séance'}
        </button>

        <button
          onClick={precedent}
          style={{ minHeight: 44, background: 'none', border: 'none', cursor: 'pointer', fontSize: 15, color: C.muted, padding: 8 }}
        >
          ← Revenir aux exercices
        </button>
      </div>
    );
  }

  // ── Exercice en cours ────────────────────────────────────────────────────────
  return (
    <div style={{
      position: 'fixed', inset: 0, background: C.bg, zIndex: 200,
      display: 'flex', flexDirection: 'column',
      maxWidth: 600, margin: '0 auto',
      fontFamily: 'var(--font-sans)',
    }}>
      {/* Header */}
      <div style={{ background: C.dark, padding: '14px 18px', flexShrink: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <button
            onClick={() => (commencee ? setQuitter(true) : quitterSansGarder())}
            style={{ minHeight: 44, background: 'rgba(255,255,255,0.1)', border: 'none', color: 'white', borderRadius: 8, padding: '6px 12px', cursor: 'pointer', fontSize: 13 }}
          >
            ✕ Quitter
          </button>
          <div style={{ fontSize: 14, fontWeight: 700, color: 'white', textAlign: 'center', flex: 1, padding: '0 8px' }}>{seance.nom}</div>
          <div style={{ fontSize: 14, color: C.teal, fontWeight: 700, minWidth: 60, textAlign: 'right' }}>{realises}/{exercices.length} faits</div>
        </div>
        {/* Progression */}
        <div style={{ height: 4, background: 'rgba(255,255,255,0.15)', borderRadius: 10, overflow: 'hidden' }}>
          <div style={{ height: '100%', background: C.teal, borderRadius: 10, width: `${(idx / exercices.length) * 100}%`, transition: 'width 0.3s ease' }} />
        </div>
      </div>

      {/* Corps scrollable */}
      <div key={ex.id} style={{ flex: 1, overflowY: 'auto', padding: '14px 20px 0' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, marginBottom: 6 }}>
          <span style={{ fontSize: 15, color: C.muted, fontWeight: 700 }}>Exercice {idx + 1} sur {exercices.length}</span>
          {idx > 0 && <button onClick={precedent} style={{ minHeight: 44, background: 'none', border: 'none', padding: '0 0 0 12px', fontSize: 15, fontWeight: 600, color: C.muted, cursor: 'pointer' }}>← Précédent</button>}
        </div>

        {/* Carte exercice */}
        <div style={{ background: 'white', borderRadius: 20, padding: '22px 20px', marginBottom: 16, boxShadow: '0 4px 20px rgba(13,43,43,0.07)' }}>
          <div style={{ fontSize: 22, fontWeight: 800, color: C.dark, marginBottom: 6 }}>{ex.nom}</div>
          <div style={{ fontSize: 19, fontWeight: 700, color: C.action, lineHeight: 1.4 }}>{dosageEnClair(ex)}</div>
          {reglagesExercice(ex).length > 0 && (
            <div style={{ fontSize: 16, fontWeight: 600, color: C.dark, marginTop: 2 }}>{reglagesExercice(ex).join(' · ')}</div>
          )}
          <div style={{ marginTop: 14 }}><ConsignesExercice ex={ex} taille={16} /></div>
          <AideSeries ex={ex} />
        </div>

        {/* Commentaire optionnel */}
        {showComment ? (<>
          <textarea
            autoFocus
            value={exState.commentaire}
            onChange={e => updateComment(e.target.value.slice(0, 200))}
            rows={3}
            placeholder="Comment ça s'est passé ? Douleur ? Difficulté ?"
            style={{ width: '100%', border: `1px solid ${C.border}`, borderRadius: 12, padding: '12px 14px', fontSize: 14, resize: 'none', marginBottom: 6, boxSizing: 'border-box', fontFamily: 'inherit', outline: 'none', background: 'white' }}
          />
          {/* Dit ce que devient la remarque, et qu'elle n'appelle personne (23/12/2026). */}
          <div style={{ fontSize: 13, color: C.muted, lineHeight: 1.5, marginBottom: 12 }}>
            Votre enseignant APA pourra lire votre remarque. Si vous avez mal, arrêtez l’exercice ; si la douleur est forte ou persiste, contactez votre médecin.
          </div>
        </>) : (
          <button
            onClick={() => setShowComment(true)}
            style={{ width: '100%', background: 'white', border: `1px dashed ${C.border}`, borderRadius: 12, padding: '12px 16px', fontSize: 13, color: C.muted, textAlign: 'left', cursor: 'pointer', marginBottom: 12 }}
          >
            💬 Ajouter un commentaire...
          </button>
        )}
      </div>

      {/* Boutons d'action */}
      <div style={{ padding: '14px 20px 32px', background: 'white', borderTop: `1px solid ${C.border}`, flexShrink: 0 }}>
        {quitter ? (
          <div role="group" aria-label="Quitter la séance ?">
            <div style={{ fontSize: 16, fontWeight: 700, color: C.dark, marginBottom: 12 }}>Vous arrêtez la séance ici ?</div>
            <button onClick={() => { setQuitter(false); setShowFin(true); }} style={{ width: '100%', minHeight: 54, background: C.action, color: 'white', border: 'none', borderRadius: 14, fontSize: 16, fontWeight: 800, cursor: 'pointer', marginBottom: 8 }}>Garder ce que j’ai fait</button>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <button onClick={() => setQuitter(false)} style={{ minHeight: 44, padding: '0 8px', background: 'none', border: 'none', fontSize: 15, color: C.muted, cursor: 'pointer' }}>Continuer la séance</button>
              <button onClick={quitterSansGarder} style={{ minHeight: 44, padding: '0 8px', background: 'none', border: 'none', fontSize: 15, color: C.muted, cursor: 'pointer' }}>Quitter sans garder</button>
            </div>
          </div>
        ) : demandeRaison ? (
          <div role="group" aria-label="Pourquoi passer cet exercice ?">
            <div style={{ fontSize: 15, fontWeight: 700, color: C.dark, marginBottom: 10 }}>Pourquoi le passer ?</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
              {RAISONS_EXERCICE.map(r => (
                <button key={r.valeur} onClick={() => marquer(false, r.valeur)}
                  style={{ flex: '1 1 30%', minHeight: 52, padding: '10px 8px', background: 'white', border: `1.5px solid ${C.border}`, borderRadius: 14, fontSize: 15, fontWeight: 700, color: C.dark, cursor: 'pointer' }}>
                  {r.label}
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <button onClick={() => setDemandeRaison(false)} style={{ minHeight: 44, padding: '0 8px', background: 'none', border: 'none', fontSize: 15, color: C.muted, cursor: 'pointer' }}>Revenir à l’exercice</button>
              <button onClick={() => marquer(false)} style={{ minHeight: 44, padding: '0 8px', background: 'none', border: 'none', fontSize: 15, color: C.muted, cursor: 'pointer' }}>Passer sans préciser</button>
            </div>
          </div>
        ) : (<>
        <button
          onClick={() => marquer(true)}
          style={{ width: '100%', padding: '18px', background: C.action, color: 'white', border: 'none', borderRadius: 16, fontSize: 16, fontWeight: 800, cursor: 'pointer', marginBottom: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}
        >
          J’ai fait cet exercice
        </button>
        <button
          onClick={() => setDemandeRaison(true)}
          style={{ width: '100%', padding: '13px', background: 'white', color: C.muted, border: `1px solid ${C.border}`, borderRadius: 14, fontSize: 14, fontWeight: 600, cursor: 'pointer' }}
        >
          Passer cet exercice
        </button>
        </>)}
      </div>
    </div>
  );
}
