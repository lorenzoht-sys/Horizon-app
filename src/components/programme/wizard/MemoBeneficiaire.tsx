import type { LigneMemo, MemoProgramme } from '../../../lib/memoProgramme';

const COULEUR: Record<NonNullable<LigneMemo['ton']>, string> = { alerte: '#B42318', moyen: '#8A5300', bon: '#147A64' };

/** « À savoir » sur la personne, en lecture seule, à côté du programme. */
export default function MemoBeneficiaire({ memo, prenom }: { memo: MemoProgramme; prenom: string }) {
  return (
    <div data-testid="memo-beneficiaire" style={{ padding: '18px 18px 22px' }}>
      <h2 style={{ fontSize: 15, fontWeight: 800, color: '#0D2B2B', margin: '0 0 12px' }}>À savoir sur {prenom}</h2>
      {memo.rubriques.map(r => (
        <section key={r.titre} style={{ marginBottom: 16 }}>
          <h3 style={{ fontSize: 12, fontWeight: 700, color: '#5B6B79', margin: '0 0 6px' }}>{r.titre}</h3>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 5 }}>
            {r.lignes.map((l, i) => (
              <li key={i} style={{ fontSize: 13, lineHeight: 1.45, color: l.ton ? COULEUR[l.ton] : '#3D4C5A', overflowWrap: 'anywhere' }}>
                {l.terme && <strong style={{ color: l.ton ? 'inherit' : '#0D2B2B' }}>{l.terme} : </strong>}{l.texte}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {memo.nonRenseigne.length > 0 && (
        <p style={{ fontSize: 12, lineHeight: 1.5, color: '#5B6B79', margin: 0, paddingTop: 10, borderTop: '1px solid #E0EEEE' }}>
          Pas renseigné dans la fiche : {memo.nonRenseigne.join(', ')}.
        </p>
      )}
    </div>
  );
}
