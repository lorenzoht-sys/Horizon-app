import { useState } from 'react';
import type { ProgrammeV2 } from '../../types';
import { TitreSection } from './Elements';
import { C, fmt, type SeancePatientRecord } from './communs';

const EN_BREF = 5;

function resultat(sp: SeancePatientRecord): { texte: string; couleur: string } {
  if (sp.statut === 'non_realisee') return { texte: 'Pas faite', couleur: C.muted };
  if (sp.nbTotal > 0 && sp.nbRealises < sp.nbTotal) return { texte: `${sp.nbRealises} exercice${sp.nbRealises > 1 ? 's' : ''} sur ${sp.nbTotal}`, couleur: C.muted };
  return { texte: 'Faite', couleur: C.action };
}

/** Ce que le bénéficiaire a fait chez lui. Dans « Progrès » depuis le 24/12/2026 : c'est aussi un progrès, visible sans attendre un bilan. */
export function DernieresSeances({ historique, programmes }: { historique: readonly SeancePatientRecord[]; programmes: readonly ProgrammeV2[] }) {
  const [tout, setTout] = useState(false);
  if (historique.length === 0) return null;
  return (
    <section style={{ background: 'white', border: `1px solid ${C.border}`, borderRadius: 18, padding: 16 }}>
      <TitreSection>Mes dernières séances à la maison</TitreSection>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {(tout ? historique : historique.slice(0, EN_BREF)).map((sp, i) => {
          const seance = programmes.find(p => p.id === sp.programmeId)?.seances.find(s => s.id === sp.seanceId);
          const r = resultat(sp);
          return (
            <li key={sp.id} style={{ borderTop: i ? `1px solid ${C.border}` : 'none', padding: '10px 0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                <span style={{ fontSize: 15, fontWeight: 600, color: C.dark }}>{seance?.nom ?? 'Séance'}</span>
                <span style={{ fontSize: 14, fontWeight: 700, color: r.couleur, whiteSpace: 'nowrap' }}>{r.texte}</span>
              </div>
              <div style={{ fontSize: 14, color: C.muted, marginTop: 2 }}>{fmt(sp.dateSeance.slice(0, 10))}</div>
              {sp.commentairePatient && <div style={{ fontSize: 14, color: C.text, fontStyle: 'italic', marginTop: 4, lineHeight: 1.5 }}>« {sp.commentairePatient} »</div>}
            </li>
          );
        })}
      </ul>
      {historique.length > EN_BREF && (
        <button type="button" onClick={() => setTout(t => !t)} style={{ width: '100%', minHeight: 44, background: 'none', border: 'none', fontSize: 15, fontWeight: 700, color: C.action, cursor: 'pointer', fontFamily: 'inherit' }}>
          {tout ? 'Voir moins' : 'Voir les séances plus anciennes'}
        </button>
      )}
    </section>
  );
}
