import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { Exercice } from '../../../types';
import { CATEGORIE_EXERCICE_LABELS as CEL } from '../../../types';
import { useDevice } from '../../../hooks/useDevice';
import { modeDepuisNiveau, type FormExercice } from '../../../lib/programmeWizard';
import { inputStyle, btnDeleteSmall, qtyLabelStyle, qtySpanStyle, qtyInputStyle, NIVEAU_STYLE } from './communs';

export default function ExerciceForm({ ex, onChange, onDelete, libExercice }: {
  ex: FormExercice;
  onChange: (d: Partial<FormExercice>) => void;
  onDelete?: () => void;
  libExercice?: Exercice;
}) {
  const [flash, setFlash] = useState(false);

  function handleNiveauChange(n: '1' | '2' | '3') {
    const cfg = libExercice?.niveau_config?.[n];
    if (cfg) {
      const mode = modeDepuisNiveau(cfg);
      onChange({
        niveau: n,
        series: cfg.series,
        mode,
        repetitions: cfg.repetitions ?? ex.repetitions,
        dureeSecondes: cfg.duree_secondes ?? ex.dureeSecondes,
      });
      setFlash(true);
      setTimeout(() => setFlash(false), 2000);
    } else {
      onChange({ niveau: n });
    }
  }

  const niv = (ex.niveau ?? '2') as '1' | '2' | '3';
  const { isMobile } = useDevice();

  return (
    <div style={{ background: '#F8FAFA', border: '1px solid #E0EEEE', borderRadius: 10, padding: '12px 14px', marginBottom: 10 }}>
      {isMobile ? (
        // Nom + catégorie + suppression tiennent à peine côte à côte sur
        // desktop (flex:2/flex:1 + bouton) — à 390px le nom et la catégorie
        // tronquent visiblement (ex. "Équilibre unipodal" → "Équilibre
        // unipoc"). Empilé au lieu de côte à côte, jamais de troncature.
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: ex.exerciceId ? 6 : 8 }}>
          <input
            value={ex.nom}
            onChange={e => onChange({ nom: e.target.value })}
            placeholder="Nom de l'exercice *"
            style={inputStyle}
          />
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <select value={ex.categorie} onChange={e => onChange({ categorie: e.target.value })} style={{ ...inputStyle, flex: 1 }}>
              {CEL.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
            {onDelete && (
              <button onClick={onDelete} style={btnDeleteSmall} title="Supprimer">
                <Trash2 size={13} />
              </button>
            )}
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', gap: 10, marginBottom: ex.exerciceId ? 6 : 8, alignItems: 'center' }}>
          <input
            value={ex.nom}
            onChange={e => onChange({ nom: e.target.value })}
            placeholder="Nom de l'exercice *"
            style={{ ...inputStyle, flex: 2 }}
          />
          <select value={ex.categorie} onChange={e => onChange({ categorie: e.target.value })} style={{ ...inputStyle, flex: 1 }}>
            {CEL.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
          {onDelete && (
            <button onClick={onDelete} style={btnDeleteSmall} title="Supprimer">
              <Trash2 size={13} />
            </button>
          )}
        </div>
      )}
      {ex.exerciceId && (
        <div style={{ display: 'flex', gap: 5, marginBottom: 8, alignItems: 'center' }}>
          <span style={{ fontSize: 10, color: '#94A3B8', marginRight: 2 }}>Niveau :</span>
          {(['1', '2', '3'] as const).map(n => {
            const s = NIVEAU_STYLE[n];
            const active = niv === n;
            return (
              <button
                key={n}
                type="button"
                onClick={() => handleNiveauChange(n)}
                style={{
                  fontSize: 11, fontWeight: 700, padding: '3px 9px', borderRadius: 20,
                  cursor: 'pointer',
                  border: active ? `2px solid ${s.color}` : '2px solid transparent',
                  background: active ? s.bg : '#EFEFEF',
                  color: active ? s.color : '#999',
                  transition: 'all 0.15s',
                }}
              >
                {s.emoji} {s.label}
              </button>
            );
          })}
          {flash && (
            <span style={{ fontSize: 10, color: '#0F6E56', fontWeight: 600, marginLeft: 4 }}>
              ✓ Valeurs mises à jour
            </span>
          )}
        </div>
      )}
      <textarea
        value={ex.description}
        onChange={e => onChange({ description: e.target.value })}
        placeholder="Description (comment faire)"
        rows={2}
        style={{ ...inputStyle, marginBottom: 6, resize: 'vertical' }}
      />
      <input
        value={ex.conseilSecurite}
        onChange={e => onChange({ conseilSecurite: e.target.value })}
        placeholder="💡 Conseil sécurité (optionnel)"
        style={{ ...inputStyle, marginBottom: 8 }}
      />
      {/* Mode quantité */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 6 }}>
        {(['reps', 'duree', 'total'] as const).map(m => (
          <label key={m} style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, cursor: 'pointer', color: ex.mode === m ? 'var(--color-teal)' : '#6B7280' }}>
            <input type="radio" checked={ex.mode === m} onChange={() => onChange({ mode: m })} style={{ accentColor: 'var(--color-teal)' }} />
            {m === 'reps' ? 'Séries × Rép.' : m === 'duree' ? 'Séries × Durée' : 'Durée totale'}
          </label>
        ))}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {ex.mode !== 'total' && (
          <label style={qtyLabelStyle}>
            <span style={qtySpanStyle}>Séries</span>
            <input type="number" min={1} value={ex.series} onChange={e => onChange({ series: +e.target.value })} style={qtyInputStyle} />
          </label>
        )}
        {ex.mode === 'reps' && (
          <label style={qtyLabelStyle}>
            <span style={qtySpanStyle}>Répétitions</span>
            <input type="number" min={1} value={ex.repetitions} onChange={e => onChange({ repetitions: +e.target.value })} style={qtyInputStyle} />
          </label>
        )}
        {(ex.mode === 'duree' || ex.mode === 'total') && (
          <label style={qtyLabelStyle}>
            <span style={qtySpanStyle}>Durée (sec)</span>
            <input type="number" min={1} value={ex.dureeSecondes} onChange={e => onChange({ dureeSecondes: +e.target.value })} style={qtyInputStyle} />
          </label>
        )}
        <label style={{ ...qtyLabelStyle, flex: '1 1 120px' }}>
          <span style={qtySpanStyle}>Charge (facultatif)</span>
          <input value={ex.charge ?? ''} maxLength={60} placeholder="2 kg, élastique rouge" onChange={e => onChange({ charge: e.target.value })} style={{ ...qtyInputStyle, width: '100%', boxSizing: 'border-box', textAlign: 'left' }} />
        </label>
        <label style={qtyLabelStyle}>
          <span style={qtySpanStyle}>Repos (sec)</span>
          <input type="number" min={0} max={3600} step={5} value={ex.recuperationSecondes ?? ''} placeholder="—"
            onChange={e => onChange({ recuperationSecondes: e.target.value ? Math.min(3600, Math.max(0, Math.round(+e.target.value))) : undefined })} style={qtyInputStyle} />
        </label>
      </div>
    </div>
  );
}
