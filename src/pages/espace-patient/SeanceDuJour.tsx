import { useState } from 'react';
import type { ProgrammeSeanceV2 } from '../../types';
import { patientSauvegarderSeance } from '../../lib/patientApi';
import { dateCivileParis } from '../../lib/tarifsContrats';
import { CONSIGNE_DOULEUR, RAISONS_SEANCE, type RaisonSeance } from '../../lib/raisonsPatient';
import type { CarteDuJour } from '../../lib/seancesDuJour';
import { ChevronDown, Play } from 'lucide-react';
import { ListeExercices } from './Elements';
import { C } from './communs';

const BOUTON_DISCRET: React.CSSProperties = {
  width: '100%', minHeight: 44, background: 'none', border: 'none', fontSize: 15, color: C.muted, cursor: 'pointer',
};

/**
 * Séance prévue aujourd'hui : la faire, ou dire simplement qu'on ne la fera pas. Avant le 23/12/2026, une séance
 * sautée ne se distinguait pas d'une séance oubliée, et la carte proposait de recommencer une séance déjà faite.
 */
export function SeanceDuJour({ carte, token, aReprendre, plusTard, montrerProgramme, onCommencer, onNonFaite }: {
  carte: CarteDuJour<ProgrammeSeanceV2 & { progId: string; progNom: string }>;
  token: string;
  /** Commencée plus tôt aujourd'hui et interrompue. */
  aReprendre: boolean;
  onCommencer: (passage: number) => void;
  /** Deuxième fois de la journée, la première n'étant pas faite : une ligne suffit. */
  plusTard: boolean;
  /** Nom du programme : utile seulement quand il y en a plusieurs. */
  montrerProgramme: boolean;
  onNonFaite: (raison: RaisonSeance) => void;
}) {
  const { seance, passage, prevues, etat, refaire, nbFaites } = carte;
  const [liste, setListe] = useState(false);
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
    onNonFaite(raison);
  }

  const n = seance.exercices.length;
  if (plusTard) {
    return (
      <div style={{ background: 'white', border: `1px solid ${C.border}`, borderRadius: 18, padding: '12px 16px', fontSize: 15, color: C.muted }}>
        <strong style={{ color: C.dark }}>{seance.nom}</strong> · à refaire plus tard dans la journée ({passage}e fois sur {prevues})
      </div>
    );
  }
  return (
    <div style={{ background: 'white', border: `1px solid ${C.border}`, borderRadius: 18, padding: 16 }}>
      <div style={{ marginBottom: 14 }}>
        <h3 style={{ fontSize: 18, fontWeight: 800, color: C.dark, margin: 0 }}>{seance.nom}</h3>
        <div style={{ fontSize: 14, color: C.muted, marginTop: 3 }}>{prevues > 1 && `${passage === 1 ? '1re' : `${passage}e`} fois sur ${prevues} · `}{n} exercice{n > 1 ? 's' : ''} · environ {n * 5} min{montrerProgramme && ` · ${seance.progNom}`}</div>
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
              style={{ width: '100%', minHeight: 56, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, background: C.action, color: 'white', border: 'none', borderRadius: 14, fontSize: 17, fontWeight: 800, cursor: 'pointer', marginBottom: 6, fontFamily: 'inherit' }}>
              <Play aria-hidden size={20} fill="currentColor" /> {aReprendre ? 'Reprendre la séance' : etat === 'non_realisee' ? 'La faire finalement' : 'Commencer la séance'}
            </button>
          )}
          {/* Refaire est un choix, pas une invitation : bouton discret (Pierre, 24/12/2026). */}
          {refaire !== null && (
            <button onClick={() => onCommencer(refaire)}
              style={{ width: '100%', minHeight: 48, marginBottom: 8, background: 'white', border: `1.5px solid ${C.action}`, borderRadius: 12, fontSize: 15, fontWeight: 700, color: C.dark, cursor: 'pointer' }}>
              {aReprendre ? 'Reprendre la séance' : 'Refaire cette séance'}
            </button>
          )}
          <button onClick={() => setListe(l => !l)} aria-expanded={liste}
            style={{ width: '100%', minHeight: 48, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, background: 'none', border: 'none', fontSize: 15, fontWeight: 700, color: C.action, cursor: 'pointer', fontFamily: 'inherit' }}>
            {liste ? 'Masquer les exercices' : 'Voir les exercices'} <ChevronDown aria-hidden size={18} style={{ transform: liste ? 'rotate(180deg)' : undefined }} />
          </button>
          {liste && <ListeExercices exercices={seance.exercices} />}
          {etat === null && <button onClick={() => setDemande(true)} style={BOUTON_DISCRET}>Je ne la ferai pas aujourd’hui</button>}
        </>
      )}
    </div>
  );
}
