import { Plus } from 'lucide-react';
import { JOURS_PROGRAMME as JP } from '../../../types';
import { seancesSansJour, type WizardData } from '../../../lib/programmeWizard';
import { refsDuJour, SEANCES_PAR_JOUR_MAX } from '../../../lib/planningSemaine';
import { inputStyle, JOUR_COURT, btnSecondary } from './communs';

export default function EtapePlanning({ data, onChange }: {
  data: WizardData;
  onChange: (d: Partial<WizardData>) => void;
}) {
  const jourActifs = JP.filter(j => refsDuJour(data.planning, j).length > 0);
  const totalSeances = jourActifs.reduce((n, j) => n + refsDuJour(data.planning, j).length, 0);
  const sansJour = seancesSansJour(data);

  return (
    <div>
      {data.seances.length === 0 && (
        <div style={{ background: '#FEF3C7', border: '1px solid #FDE68A', borderRadius: 10, padding: '12px 16px', marginBottom: 16, fontSize: 13, color: '#92400E' }}>
          ⚠️ Créez au moins un bloc de séance à l'étape 2 pour planifier votre semaine.
        </div>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 20 }}>
        {JP.map(jour => {
          const refs = refsDuJour(data.planning, jour);
          const choisir = (rang: number, ref: string) => {
            const suite = [...refs];
            if (ref) suite[rang] = ref; else suite.splice(rang, 1);
            onChange({ planning: { ...data.planning, [jour]: suite } });
          };
          return (
            <div key={jour} style={{ display: 'flex', alignItems: 'flex-start', gap: 14 }}>
              <span style={{ width: 80, paddingTop: 9, fontSize: 14, fontWeight: 600, color: '#0D2B2B', textTransform: 'capitalize' }}>{jour}</span>
              <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
                {(refs.length > 0 ? refs : ['']).map((ref, rang) => (
                  <select
                    key={rang}
                    aria-label={refs.length > 1 ? `${jour}, séance ${rang + 1}` : jour}
                    value={ref}
                    onChange={e => choisir(rang, e.target.value)}
                    style={inputStyle}
                    disabled={data.seances.length === 0}
                  >
                    <option value="">{refs.length > 1 ? 'Retirer cette séance' : 'Repos'}</option>
                    {data.seances.map(s => (
                      <option key={s.tempId} value={s.tempId}>{s.nom || '(Sans nom)'}</option>
                    ))}
                  </select>
                ))}
              </div>
              {/* Deux séances le même jour (Pierre, 24/12/2026) : la même ou une autre, sans heure à fixer. */}
              <button type="button" onClick={() => choisir(refs.length, refs[refs.length - 1])} disabled={refs.length === 0 || refs.length >= SEANCES_PAR_JOUR_MAX}
                aria-label={`Ajouter une séance le ${jour}`} title="Ajouter une séance ce jour-là"
                style={{ ...btnSecondary, minHeight: 40, visibility: refs.length === 0 || refs.length >= SEANCES_PAR_JOUR_MAX ? 'hidden' : 'visible' }}>
                <Plus size={14} aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
      {totalSeances > 0 && (
        <div style={{ background: '#F0F9F9', border: '1px solid rgba(43,191,191,0.25)', borderRadius: 10, padding: '12px 16px', fontSize: 13, color: 'var(--color-ink)' }}>
          ✅ <strong>{totalSeances} séance{totalSeances > 1 ? 's' : ''}/semaine</strong>
          {' · '}
          {jourActifs.map(j => JOUR_COURT[j]).join(' · ')}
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
