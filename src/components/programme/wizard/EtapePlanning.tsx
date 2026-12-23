import { JOURS_PROGRAMME as JP } from '../../../types';
import { seancesSansJour, type WizardData } from '../../../lib/programmeWizard';
import { inputStyle, JOUR_COURT } from './communs';

export default function EtapePlanning({ data, onChange }: {
  data: WizardData;
  onChange: (d: Partial<WizardData>) => void;
}) {
  const jourActifs = JP.filter(j => data.planning[j]);
  const totalSeances = jourActifs.length;
  const sansJour = seancesSansJour(data);

  return (
    <div>
      {data.seances.length === 0 && (
        <div style={{ background: '#FEF3C7', border: '1px solid #FDE68A', borderRadius: 10, padding: '12px 16px', marginBottom: 16, fontSize: 13, color: '#92400E' }}>
          ⚠️ Créez au moins un bloc de séance à l'étape 2 pour planifier votre semaine.
        </div>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 20 }}>
        {JP.map(jour => (
          <div key={jour} style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <span style={{ width: 80, fontSize: 14, fontWeight: 600, color: '#0D2B2B', textTransform: 'capitalize' }}>{jour}</span>
            <select
              value={data.planning[jour] ?? ''}
              onChange={e => onChange({ planning: { ...data.planning, [jour]: e.target.value || null } })}
              style={{ ...inputStyle, flex: 1 }}
              disabled={data.seances.length === 0}
            >
              <option value="">Repos</option>
              {data.seances.map(s => (
                <option key={s.tempId} value={s.tempId}>{s.nom || '(Sans nom)'}</option>
              ))}
            </select>
          </div>
        ))}
      </div>
      {totalSeances > 0 && (
        <div style={{ background: '#F0F9F9', border: '1px solid rgba(43,191,191,0.25)', borderRadius: 10, padding: '12px 16px', fontSize: 13, color: 'var(--color-ink)' }}>
          ✅ <strong>{totalSeances} séance{totalSeances > 1 ? 's' : ''}/semaine</strong>
          {' · '}
          {JP.filter(j => data.planning[j]).map(j => JOUR_COURT[j]).join(' · ')}
        </div>
      )}
      {sansJour.length > 0 && (
        <p style={{ margin: '12px 0 0', background: '#FEF3C7', border: '1px solid #FDE68A', borderRadius: 10, padding: '12px 16px', fontSize: 13, color: '#92400E' }}>
          Sans jour : <strong>{sansJour.map(s => s.nom || 'Sans nom').join(', ')}</strong>. Le bénéficiaire pourra lire les exercices, mais la séance ne lui sera jamais proposée.
        </p>
      )}
    </div>
  );
}
