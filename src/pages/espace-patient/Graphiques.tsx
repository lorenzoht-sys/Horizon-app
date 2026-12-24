import type { Bilan } from '../../types';
import { AXES_BENEFICIAIRE, planRadar, sommetsRadar, valeurAxe } from '../../lib/radarBilan';
import type { LigneResultat } from '../../lib/resultatsBeneficiaire';
import { C } from './communs';

// Dessins de l'onglet « Progrès » (24/12/2026). En SVG, sans la bibliothèque de graphiques des écrans du praticien :
// l'espace du bénéficiaire reste léger, et tout ce qu'un dessin montre est aussi écrit.

// Plus large que haut : les noms de part et d'autre du dessin y tiennent en entier.
const CENTRE = 180, RAYON = 100, CADRE = `0 ${CENTRE - RAYON - 34} ${2 * CENTRE} ${2 * RAYON + 72}`;
const chemin = (pts: { x: number; y: number }[]) => pts.map(p => `${p.x},${p.y}`).join(' ');

/** Profil du dernier bilan, comparé au premier. Rien sous trois domaines : un radar ne serait qu'un trait. */
export function RadarBeneficiaire({ premier, dernier }: { premier: Bilan | null; dernier: Bilan }) {
  const plan = planRadar(dernier, premier);
  if (plan.mode !== 'radar') return null;
  const compare = plan.superposerInitial && premier !== null;
  const trace = (b: Bilan) => chemin(sommetsRadar(plan.axes.map(k => valeurAxe(k, b)), CENTRE, RAYON));
  const plein = plan.axes.map(() => 100);
  return (
    <figure style={{ margin: 0 }}>
      <svg viewBox={CADRE} role="img" style={{ display: 'block', width: '100%', maxWidth: 420, margin: '0 auto' }}
        aria-label={`Votre profil sur ${plan.axes.length} domaines : ${plan.axes.map(k => AXES_BENEFICIAIRE[k]).join(', ')}`}>
        {[25, 50, 75, 100].map(n => <polygon key={n} points={chemin(sommetsRadar(plein.map(() => n), CENTRE, RAYON))} fill="none" stroke={C.border} />)}
        {sommetsRadar(plein, CENTRE, RAYON).map((p, i) => <line key={plan.axes[i]} x1={CENTRE} y1={CENTRE} x2={p.x} y2={p.y} stroke={C.border} />)}
        {compare && <polygon points={trace(premier)} fill="none" stroke="#64748B" strokeWidth={2} strokeDasharray="5 4" />}
        <polygon points={trace(dernier)} fill={C.action} fillOpacity={0.18} stroke={C.action} strokeWidth={2.5} strokeLinejoin="round" />
        {sommetsRadar(plan.axes.map(k => valeurAxe(k, dernier)), CENTRE, RAYON).map((p, i) => <circle key={plan.axes[i]} cx={p.x} cy={p.y} r={4} fill={C.action} stroke="white" strokeWidth={2} />)}
        {sommetsRadar(plein, CENTRE, RAYON + 16).map((p, i) => {
          const cote = p.x - CENTRE;
          return (
            <text key={plan.axes[i]} x={p.x} y={p.y + 4} fontSize={13} fontWeight={600} fill="var(--encre)" textAnchor={Math.abs(cote) < 12 ? 'middle' : cote > 0 ? 'start' : 'end'}>
              {(AXES_BENEFICIAIRE[plan.axes[i]] ?? '').split(', ').map((mot, j) => <tspan key={mot} x={p.x} dy={j === 0 ? 0 : 14}>{mot}</tspan>)}
            </text>
          );
        })}
      </svg>
      <figcaption style={{ fontSize: 14, color: C.muted, lineHeight: 1.5, textAlign: 'center' }}>
        {compare && (
          <span style={{ display: 'flex', justifyContent: 'center', flexWrap: 'wrap', gap: '4px 18px', marginBottom: 4 }}>
            <span><Trait /> Dernier bilan</span><span><Trait pointille /> Premier bilan</span>
          </span>
        )}
        Plus le tracé s’éloigne du centre, mieux c’est.
      </figcaption>
    </figure>
  );
}

function Trait({ pointille }: { pointille?: boolean }) {
  return <span aria-hidden style={{ display: 'inline-block', width: 22, verticalAlign: 'middle', marginRight: 4, borderTop: pointille ? '2px dashed #64748B' : `3px solid ${C.action}` }} />;
}

const L = 320, H = 110, MARGE = 34;
const jour = (iso: string) => new Date(`${iso}T12:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: '2-digit' });

/** Tous les relevés d'une mesure. `bornes` communes aux deux côtés d'un test : ils se comparent d'un coup d'œil. */
export function CourbeReleves({ ligne, bornes }: { ligne: LigneResultat; bornes: [number, number] }) {
  const { releves } = ligne;
  const [bas, haut] = bornes;
  const points = releves.map((r, i) => ({
    r,
    x: MARGE + ((L - 2 * MARGE) * i) / Math.max(1, releves.length - 1),
    y: haut === bas ? 56 : 82 - ((r.valeur - bas) / (haut - bas)) * 52,
  }));
  // Au-delà de cinq bilans, les chiffres se chevauchent : le premier et le dernier, les autres sont listés dessous.
  const ecrit = (i: number) => releves.length <= 5 || i === 0 || i === releves.length - 1;
  return (
    <>
      <svg viewBox={`0 0 ${L} ${H}`} role="img" style={{ display: 'block', width: '100%', maxWidth: 420 }}
        aria-label={releves.map(r => `${jour(r.date)} : ${r.texte}`).join(', ')}>
        <polyline points={chemin(points)} fill="none" stroke={C.action} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
        {points.map(({ r, x, y }, i) => (
          <g key={r.bilanId}>
            <circle cx={x} cy={y} r={5} fill={C.action} stroke="white" strokeWidth={2} />
            {ecrit(i) && <text x={x} y={y - 12} fontSize={13} fontWeight={700} fill="var(--encre)" textAnchor="middle">{r.texte}</text>}
            {ecrit(i) && <text x={x} y={H - 4} fontSize={11.5} fill="var(--encre-2)" textAnchor="middle">{jour(r.date)}</text>}
          </g>
        ))}
      </svg>
      {releves.length > 5 && (
        <p style={{ fontSize: 14, color: C.muted, lineHeight: 1.6, margin: '4px 0 0' }}>{releves.map(r => `${jour(r.date)} : ${r.texte}`).join(' · ')}</p>
      )}
    </>
  );
}
