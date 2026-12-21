export function formatDateLong(d: Date) {
  return d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
}

// « 12 janv. » : copie identique regroupée dans lib/dates.ts (lot Q-30) ; le nom reste exporté ici pour les écrans.
export { jourMoisAbrege as formatDateCourt } from '../../../lib/dates';

export const C = { // colors
  dark:    'var(--color-ink)',
  primary: 'var(--color-teal)',
  green:   '#1ca48c',
  bg:      'var(--color-bg)',
  border:  '#E0EEEE',
  text:    '#032c28',
  muted:   '#8FA8A8',
};

export const card: React.CSSProperties = {
  background: 'white', borderRadius: 12,
  border: `1px solid ${C.border}`, padding: '12px 14px', marginBottom: 8,
};

// ── Écrans de routage ─────────────────────────────────────────────────────────

export function EcranChargement({ loading, texteIntrouvable, onBack }: { loading: boolean; texteIntrouvable: string; onBack: () => void }) {
  return (
    <div style={{ paddingTop: 'calc(env(safe-area-inset-top, 44px) + 48px)', paddingLeft: 24, paddingRight: 24, textAlign: 'center', color: C.muted, fontSize: 14 }}>
      <div style={{ marginBottom: 16 }}>{loading ? 'Chargement…' : texteIntrouvable}</div>
      {!loading && (
        <button onClick={onBack} style={{ padding: '10px 18px', background: 'white', border: `1.5px solid ${C.primary}`, color: C.primary, borderRadius: 12, fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>
          ← Retour
        </button>
      )}
    </div>
  );
}
