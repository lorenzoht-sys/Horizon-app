import { useState } from 'react';
import type { ProgrammeSeanceV2 } from '../../types';
import { patientSauvegarderSeance } from '../../lib/patientApi';
import { dateCivileParis } from '../../lib/tarifsContrats';
import { CONSIGNE_DOULEUR, RAISONS_SEANCE, type RaisonSeance } from '../../lib/raisonsPatient';
import type { CarteDuJour } from '../../lib/seancesDuJour';
import { C } from './communs';

const BOUTON_DISCRET: React.CSSProperties = {
  width: '100%', minHeight: 44, background: 'none', border: 'none', fontSize: 15, color: '#4A6080', cursor: 'pointer',
};

/**
 * Séance prévue aujourd'hui : la faire, ou dire simplement qu'on ne la fera pas. Avant le 23/12/2026, une séance
 * sautée ne se distinguait pas d'une séance oubliée, et la carte proposait de recommencer une séance déjà faite.
 */
export function SeanceDuJour({ carte, token, onCommencer, onVoir, onNonFaite }: {
  carte: CarteDuJour<ProgrammeSeanceV2 & { progId: string; progNom: string }>;
  token: string;
  onCommencer: (passage: number) => void;
  onVoir: () => void;
  onNonFaite: () => void;
}) {
  const { seance, passage, prevues, etat, refaire, nbFaites } = carte;
  const [demande, setDemande] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [douleur, setDouleur] = useState(false);

  async function noterNonFaite(raison: RaisonSeance) {
    setEnvoi(true);
    setErreur(null);
    const r = await patientSauvegarderSeance(token, {
      programmeId: seance.progId, seanceId: seance.id, dateSeance: dateCivileParis(new Date()), passage,
      statut: 'non_realisee', raison, exercices: [],
    });
    setEnvoi(false);
    if (!r.ok) { setErreur(r.error ?? 'L’enregistrement a échoué. Vérifiez votre connexion et réessayez.'); return; }
    setDouleur(raison === 'douleur');
    setDemande(false);
    onNonFaite();
  }

  const n = seance.exercices.length;
  return (
    <div style={{ background: 'white', border: '2px solid rgba(43,191,191,0.35)', borderRadius: 18, padding: '18px 16px', marginBottom: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
        <span style={{ fontSize: 22 }}>🏋️</span>
        <div>
          <div style={{ fontSize: 15, fontWeight: 700, color: C.dark }}>{seance.nom} · {seance.progNom}</div>
          <div style={{ fontSize: 13, color: '#4A6080', marginTop: 2 }}>{prevues > 1 && `${passage} sur ${prevues} aujourd’hui · `}{n} exercice{n > 1 ? 's' : ''} · ~{n * 5} min</div>
        </div>
      </div>

      {etat === 'faite' && (
        <div role="status" style={{ background: '#E8F8F8', borderRadius: 14, padding: '14px', fontSize: 15, fontWeight: 700, color: C.dark, textAlign: 'center', marginBottom: 10 }}>
          ✅ Séance faite {refaire !== null && nbFaites > 1 ? `${nbFaites} fois ` : ''}aujourd’hui, bravo&nbsp;!
        </div>
      )}
      {etat === 'non_realisee' && (
        <div role="status" style={{ background: '#F5F9FB', borderRadius: 14, padding: '14px', fontSize: 14, lineHeight: 1.5, color: C.dark, marginBottom: 10 }}>
          C’est noté : séance pas faite aujourd’hui.{douleur && ` ${CONSIGNE_DOULEUR}`}
        </div>
      )}

      {demande ? (
        <div role="group" aria-label="Pourquoi pas aujourd’hui ?" style={{ marginBottom: 6 }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: C.dark, marginBottom: 10 }}>Pourquoi pas aujourd’hui ?</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            {RAISONS_SEANCE.map(r => (
              <button key={r.valeur} disabled={envoi} onClick={() => noterNonFaite(r.valeur)}
                style={{ minHeight: 52, padding: '10px 8px', background: 'white', border: `1.5px solid ${C.border}`, borderRadius: 14, fontSize: 15, fontWeight: 700, color: C.dark, cursor: 'pointer', opacity: envoi ? 0.6 : 1 }}>
                {r.label}
              </button>
            ))}
          </div>
          {erreur && <div role="alert" style={{ marginTop: 10, fontSize: 13, lineHeight: 1.5, color: '#B91C1C' }}>{erreur}</div>}
          <button onClick={() => setDemande(false)} disabled={envoi} style={BOUTON_DISCRET}>Annuler</button>
        </div>
      ) : (
        <>
          {etat !== 'faite' && (
            <button onClick={() => onCommencer(passage)}
              style={{ width: '100%', padding: '16px', background: C.teal, color: 'white', border: 'none', borderRadius: 14, fontSize: 15, fontWeight: 800, cursor: 'pointer', marginBottom: 10 }}>
              {etat === 'non_realisee' ? 'La faire finalement' : '▶️ COMMENCER LA SÉANCE'}
            </button>
          )}
          {/* Refaire est un choix, pas une invitation : bouton discret (Pierre, 24/12/2026). */}
          {refaire !== null && (
            <button onClick={() => onCommencer(refaire)}
              style={{ width: '100%', minHeight: 48, marginBottom: 8, background: 'white', border: `1.5px solid ${C.teal}`, borderRadius: 12, fontSize: 15, fontWeight: 700, color: C.dark, cursor: 'pointer' }}>
              Refaire cette séance
            </button>
          )}
          <button onClick={onVoir}
            style={{ width: '100%', minHeight: 44, background: 'none', border: `1px solid ${C.border}`, borderRadius: 12, fontSize: 15, color: '#4A6080', cursor: 'pointer' }}>
            Voir les exercices
          </button>
          {etat === null && <button onClick={() => setDemande(true)} style={BOUTON_DISCRET}>Je ne la ferai pas aujourd’hui</button>}
        </>
      )}
    </div>
  );
}
