import {
  Radar,
  RadarChart as ReRadarChart,
  PolarGrid,
  PolarAngleAxis,
  ResponsiveContainer,
  Legend,
  Tooltip,
} from 'recharts';
import type { Bilan, TestKey } from '../../types';
import { useNormalize } from '../../hooks/useNormalize';
import { TEST_RADAR_LABELS } from '../../data/profiles';
import { planRadar } from '../../lib/radarBilan';
import { computeBergScore } from '../../data/berg';
import { distanceTm6 } from '../../lib/tm6';

interface Props {
  initial: Bilan | null;
  current: Bilan;
}

function moyenneMesuree(valeurs: (number | null | undefined)[]): number {
  const mesurees = valeurs.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  return mesurees.length > 0 ? mesurees.reduce((a, b) => a + b, 0) / mesurees.length : 0;
}

function bilanAxisValue(key: TestKey, bilan: Bilan, normalize: ReturnType<typeof useNormalize>): number {
  switch (key) {
    // Moyenne des côtés MESURÉS (21/12/2026) : un seul côté saisi divisait le score par deux.
    case 'equilibre': return normalize.equilibre(moyenneMesuree([bilan.equilibre.droite, bilan.equilibre.gauche]));
    case 'chairStand': return normalize.chairStand30(bilan.chairStand30 ?? 0);
    case 'handGrip': return normalize.handGrip(moyenneMesuree([bilan.handGrip.droite, bilan.handGrip.gauche]));
    case 'tug':       return normalize.tug3m(bilan.tug3m ?? 20);
    case 'souplesse': return normalize.souplesse(bilan.souplesse.valeur ?? -20);
    case 'tm6':       return normalize.tm6(distanceTm6(bilan.tm6) ?? 0);
    case 'memoire': {
      const mis = bilan.memoire.dubois?.scoreMIS;
      if (mis != null) return Math.round((mis / 10) * 100);
      return normalize.memoire(moyenneMesuree([bilan.memoire.scoreImmediat, bilan.memoire.scoreDiffere]));
    }
    case 'apley':
      return bilan.apley?.score != null ? Math.round((bilan.apley.score / 4) * 100) : 0;
    case 'tinetti':
      return 0;
    case 'eva':
      return 0;
    case 'berg': {
      const score = computeBergScore(bilan.berg);
      return score !== null ? Math.round((score / 56) * 100) : 0;
    }
    case 'moca':
      return bilan.mocaScore != null ? Math.round((bilan.mocaScore / 30) * 100) : 0;
    case 'marche10m': {
      const h = bilan.marche10m?.habituel;
      if (!h || h <= 0) return 0;
      return Math.min(100, Math.round(((10 / h) / 2.0) * 100));
    }
    case 'adl': {
      const adlScore = bilan.adl ? Object.values(bilan.adl).filter(Boolean).length : 0;
      const iadlScore = bilan.iadl ? Object.values(bilan.iadl).filter(Boolean).length : 0;
      return Math.round(((adlScore + iadlScore) / 14) * 100);
    }
  }
}

// Axes : ceux du bilan affiché, comparés au bilan initial sur les dimensions communes (planRadar).
export default function RadarChart({ initial, current }: Props) {
  const normalize = useNormalize();
  const plan = planRadar(current, initial);

  if (plan.mode === 'vide') {
    return <p className="text-sm text-gray-400 py-6 text-center">Aucun test de ce bilan ne se représente sur le radar.</p>;
  }

  // Dimensions du bilan affiché hors de la comparaison : données à part avec leur score, et la
  // raison (TM6 mesuré en pas au bilan initial, ou test non fait au bilan initial).
  const horsComparaison = plan.horsComparaison.filter(k => !(k === 'tm6' && plan.tm6EnPasInitial));
  const score = (k: TestKey, b: Bilan) => Math.round(bilanAxisValue(k, b, normalize));
  // Radar non superposé faute de 3 dimensions communes : les quelques dimensions communes sont
  // comparées en texte. En barres, la valeur initiale est sur la barre elle-même.
  const radarSeul = plan.mode === 'radar' && !plan.superposerInitial;
  const lignes: string[] = [];
  if (initial && radarSeul) {
    lignes.push(plan.communs.length === 0
      ? 'Aucun test en commun avec le bilan initial : ce bilan est affiché seul.'
      : `Moins de trois tests en commun avec le bilan initial : radar de ce bilan seul. Comparaison : ${plan.communs.map(k => `${TEST_RADAR_LABELS[k]} ${score(k, initial)} → ${score(k, current)}/100`).join(', ')}.`);
  }
  if (initial && plan.mode === 'barres' && plan.communs.length === 0) {
    lignes.push('Aucun test en commun avec le bilan initial.');
  }
  if (initial && horsComparaison.length > 0) {
    lignes.push(`Non évalué au bilan initial, donc hors comparaison : ${horsComparaison.map(k => `${TEST_RADAR_LABELS[k]} ${score(k, current)}/100`).join(', ')}.`);
  }
  // En barres et en radar seul, l'endurance est déjà dessinée : la note ne donne que la raison.
  if (initial && plan.tm6EnPasInitial) {
    lignes.push(plan.superposerInitial
      ? `Endurance ${score('tm6', current)}/100 : le test de marche du bilan initial a été mesuré en pas ou en tours, il ne se compare pas à une distance.`
      : 'Endurance : le test de marche du bilan initial a été mesuré en pas ou en tours, il ne se compare pas à une distance.');
  }
  const noteInitial = lignes.length > 0 ? (
    <div className="text-xs text-gray-500 mt-2 space-y-1">
      {lignes.map(l => <p key={l}>{l}</p>)}
    </div>
  ) : null;

  if (plan.mode === 'barres') {
    // Moins de 3 dimensions : un radar ne dessinerait qu'un trait. Barres à la place (même échelle 0-100).
    return (
      <div className="space-y-3 py-2">
        {plan.axes.map(key => {
          const actuel = Math.round(bilanAxisValue(key, current, normalize));
          const init = initial && plan.communs.includes(key) ? score(key, initial) : null;
          return (
            <div key={key}>
              <div className="flex justify-between text-xs text-gray-600 mb-1">
                <span className="font-medium">{TEST_RADAR_LABELS[key]}</span>
                <span>{init !== null ? `${init} → ` : ''}{actuel}/100</span>
              </div>
              <div className="h-2 bg-gray-100 rounded-full overflow-hidden relative">
                {init !== null && <div className="absolute inset-y-0 left-0 bg-slate-300" style={{ width: `${init}%` }} />}
                <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${actuel}%`, background: '#1A5F9E', opacity: 0.85 }} />
              </div>
            </div>
          );
        })}
        <p className="text-xs text-gray-400">Moins de trois dimensions évaluées dans ce bilan : affichage en barres plutôt qu'en radar.</p>
        {noteInitial}
      </div>
    );
  }

  const data = plan.axes.map(key => ({
    subject: TEST_RADAR_LABELS[key]!,
    Actuel: Math.round(bilanAxisValue(key, current, normalize)),
    ...(plan.superposerInitial && initial ? { Initial: Math.round(bilanAxisValue(key, initial, normalize)) } : {}),
  }));
  const superposer = plan.superposerInitial && initial != null;

  return (
    <>
    <ResponsiveContainer width="100%" height={300}>
      {/* outerRadius réduit (défaut recharts : 80%) : à 390px de large, les
          labels des axes de bord (« Force Mains »…) débordaient de la carte
          — vérifié par capture d'écran réelle. Sans effet perceptible en
          desktop, où la carte a largement la place. */}
      <ReRadarChart data={data} outerRadius="65%">
        <PolarGrid stroke="#E5E7EB" />
        <PolarAngleAxis dataKey="subject" tick={{ fontSize: 11, fill: '#6B7280' }} />
        <Tooltip
          content={({ active, payload, label }) => {
            if (!active || !payload?.length) return null;
            return (
              <div style={{ background: 'white', border: '1px solid #E5E7EB', borderRadius: 8, padding: '8px 12px', fontSize: 11, boxShadow: '0 2px 8px rgba(0,0,0,0.12)' }}>
                <div style={{ fontWeight: 700, color: '#374151', marginBottom: 4 }}>{label}</div>
                {(payload as unknown as Array<{ name: string; value: number; color: string }>).map(p => (
                  <div key={p.name} style={{ color: p.color, fontWeight: 600 }}>
                    {p.name} : {p.value}/100
                  </div>
                ))}
              </div>
            );
          }}
        />
        {superposer && (
          <Radar name="Initial" dataKey="Initial"
            stroke="#94A3B8" fill="#94A3B8" fillOpacity={0.15} strokeDasharray="4 2" />
        )}
        <Radar name="Actuel" dataKey="Actuel"
          stroke="#1A5F9E" fill="#1A5F9E" fillOpacity={0.3} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
      </ReRadarChart>
    </ResponsiveContainer>
    {noteInitial}
    </>
  );
}
