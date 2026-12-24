import { useState, type ReactNode } from 'react';
import { ChevronDown, Check } from 'lucide-react';
import type { ProgrammeExerciceV2 } from '../../types';
import { dosageEnClair } from '../../lib/dosage';
import { reglagesExercice } from '../../lib/reglagesExercice';
import type { JourSemaine } from '../../lib/semainePatient';
import { C } from './communs';

// Briques communes de l'espace bénéficiaire (24/12/2026).

export function TitreSection({ children }: { children: ReactNode }) {
  return <h2 style={{ fontSize: 16, fontWeight: 800, color: C.dark, margin: '0 0 10px' }}>{children}</h2>;
}

/** Une ligne par exercice ; la consigne s'ouvre au toucher, au lieu d'une page de six écrans de haut. */
function LigneExercice({ ex, numero }: { ex: ProgrammeExerciceV2; numero: number }) {
  const [ouvert, setOuvert] = useState(false);
  const detail = Boolean(ex.description || ex.conseilSecurite);
  return (
    <li style={{ borderTop: numero > 1 ? `1px solid ${C.border}` : 'none' }}>
      <button type="button" onClick={() => setOuvert(o => !o)} disabled={!detail} aria-expanded={detail ? ouvert : undefined}
        style={{ width: '100%', minHeight: 56, display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', background: 'none', border: 'none', textAlign: 'left', cursor: detail ? 'pointer' : 'default', fontFamily: 'inherit' }}>
        <span aria-hidden style={{ width: 28, height: 28, borderRadius: '50%', background: 'var(--color-teal-light)', color: C.action, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 800, flexShrink: 0 }}>{numero}</span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'block', fontSize: 15, fontWeight: 700, color: C.dark }}>{ex.nom}</span>
          <span style={{ display: 'block', fontSize: 14, color: C.muted, marginTop: 1 }}>{[dosageEnClair(ex), ...reglagesExercice(ex)].filter(Boolean).join(' · ')}</span>
        </span>
        {detail && <ChevronDown aria-hidden size={20} color="var(--encre-2)" style={{ flexShrink: 0, transform: ouvert ? 'rotate(180deg)' : undefined }} />}
      </button>
      {ouvert && <div style={{ padding: '0 0 14px 40px' }}><ConsignesExercice ex={ex} taille={15} /></div>}
    </li>
  );
}

export function ConsignesExercice({ ex, taille }: { ex: ProgrammeExerciceV2; taille: number }) {
  return (
    <>
      {ex.description && <div style={{ fontSize: taille, color: C.text, lineHeight: 1.6 }}>{ex.description}</div>}
      {ex.conseilSecurite && (
        <div style={{ marginTop: 10, background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: 12, padding: '12px 14px', fontSize: taille, color: '#92400E', lineHeight: 1.5 }}>
          <strong>À respecter :</strong> {ex.conseilSecurite}
        </div>
      )}
    </>
  );
}

export function ListeExercices({ exercices }: { exercices: readonly ProgrammeExerciceV2[] }) {
  return (
    <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
      {[...exercices].sort((a, b) => a.ordre - b.ordre).map((ex, i) => <LigneExercice key={ex.id} ex={ex} numero={i + 1} />)}
    </ol>
  );
}

const ETATS = { fait: 'séance faite', prevu: 'séance prévue', libre: 'pas de séance' } as const;

export function MaSemaine({ jours }: { jours: readonly JourSemaine[] }) {
  const faits = jours.filter(j => j.etat === 'fait').length;
  return (
    <section style={{ background: 'white', border: `1px solid ${C.border}`, borderRadius: 18, padding: '16px' }}>
      <TitreSection>Ma semaine</TitreSection>
      <ul style={{ display: 'flex', gap: 4, listStyle: 'none', margin: 0, padding: 0 }}>
        {jours.map(j => (
          <li key={j.jour} aria-label={`${j.jour} : ${ETATS[j.etat]}`} style={{ flex: 1, textAlign: 'center' }}>
            <div aria-hidden style={{ fontSize: 13, marginBottom: 6, textTransform: 'capitalize', color: j.aujourdhui ? C.action : C.muted, fontWeight: j.aujourdhui ? 800 : 500 }}>{j.jour.slice(0, 3)}</div>
            <div aria-hidden style={{
              width: 34, height: 34, margin: '0 auto', borderRadius: '50%', boxSizing: 'border-box', display: 'flex', alignItems: 'center', justifyContent: 'center',
              background: j.etat === 'fait' ? C.action : 'transparent',
              border: j.etat === 'fait' ? 'none' : j.etat === 'prevu' ? `2px solid ${C.action}` : `2px solid ${C.border}`,
            }}>
              {j.etat === 'fait' && <Check size={18} color="white" strokeWidth={3} />}
            </div>
          </li>
        ))}
      </ul>
      <p style={{ fontSize: 14, color: C.muted, margin: '12px 0 0' }}>
        {faits > 0 ? `${faits} jour${faits > 1 ? 's' : ''} actif${faits > 1 ? 's' : ''} cette semaine, bravo !` : 'Les jours cerclés de vert sont vos prochains jours de séance.'}
      </p>
    </section>
  );
}
