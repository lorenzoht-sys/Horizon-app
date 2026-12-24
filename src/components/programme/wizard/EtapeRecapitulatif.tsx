import { TYPE_PROGRAMME_LABELS as TPL, JOURS_PROGRAMME as JP } from '../../../types';
import { libelleQuantite, type WizardData } from '../../../lib/programmeWizard';
import { refsDuJour } from '../../../lib/planningSemaine';
import { NIVEAU_STYLE } from './communs';

export default function EtapeRecapitulatif({ data }: { data: WizardData }) {
  const jourActifs = JP.filter(j => refsDuJour(data.planning, j).length > 0);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Infos */}
      <div style={{ background: 'var(--color-ink)', borderRadius: 14, padding: '16px 18px', color: 'white' }}>
        <div style={{ fontSize: 18, fontWeight: 800, marginBottom: 4 }}>{data.nom || '(Sans titre)'}</div>
        <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)', marginBottom: 10 }}>{TPL[data.type]}</div>
        {data.objectif && <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.75)', marginBottom: 6 }}>🎯 {data.objectif}</div>}
        {data.messageMotivation && <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.6)', fontStyle: 'italic' }}>💬 "{data.messageMotivation}"</div>}
      </div>
      {/* Planning */}
      {jourActifs.length > 0 && (
        <div style={{ background: 'white', border: '1px solid #E0EEEE', borderRadius: 14, padding: '14px 16px' }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 10 }}>Planning</div>
          {jourActifs.map(jour => {
            const noms = refsDuJour(data.planning, jour).map(r => data.seances.find(s => s.tempId === r)?.nom).filter(Boolean);
            return (
              <div key={jour} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 5 }}>
                <span style={{ textTransform: 'capitalize', color: '#0D2B2B' }}>{jour}</span>
                <span style={{ fontWeight: 600, color: 'var(--color-teal)' }}>{noms.join(', puis ')}</span>
              </div>
            );
          })}
        </div>
      )}
      {/* Seances */}
      {data.seances.map(s => (
        <div key={s.tempId} style={{ background: 'white', border: '1px solid #E0EEEE', borderRadius: 14, padding: '14px 16px' }}>
          <div style={{ fontWeight: 700, fontSize: 14, color: '#0D2B2B', marginBottom: 8 }}>{s.nom}</div>
          {s.exercices.length === 0 ? (
            <span style={{ fontSize: 12, color: '#94A3B8' }}>Aucun exercice</span>
          ) : s.exercices.map((ex, i) => (
            <div key={ex.tempId} style={{ fontSize: 13, color: '#4A6080', marginBottom: 4 }}>
              {i + 1}. {ex.nom || '(Sans nom)'}
              {' · '}
              {libelleQuantite(ex)}
              {ex.categorie && <span style={{ marginLeft: 6, color: 'var(--color-teal)', fontSize: 11 }}>{ex.categorie}</span>}
              {ex.niveau && <span style={{ marginLeft: 6, fontSize: 10 }}>{NIVEAU_STYLE[ex.niveau as '1'|'2'|'3'].emoji}</span>}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
