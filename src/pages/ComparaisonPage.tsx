import { dePrenom } from '../lib/elision';
import { useState } from 'react';
import { chargerSettingsPraticien } from '../lib/settingsPraticien';
import { useParams, Link } from 'react-router-dom';
import { differenceInMonths } from 'date-fns';
import {
  LineChart, Line, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer,
} from 'recharts';
import { ArrowLeft, FileDown, TrendingUp, TrendingDown, Minus } from 'lucide-react';
import { useDossier } from '../hooks/useParticipants';
import PageWrapper from '../components/layout/PageWrapper';
import type { Bilan, TestKey } from '../types';
import { toast } from 'sonner';
import { axeEvalue, valeurAxe } from '../lib/radarBilan';
import { exportRapportEvolutionPDF } from '../components/export/pdfALaDemande';
import { ecartPrecedent, libellePeriode } from '../lib/evolutionBilans';
import { mesuresPresentes, precisionMesure, texteMesure } from '../lib/mesuresBilan';

// ── Helpers ───────────────────────────────────────────────────────────────────

function formatDateFR(date: string): string {
  return new Date(date + 'T12:00').toLocaleDateString('fr-FR', {
    day: '2-digit', month: '2-digit', year: '2-digit',
  });
}

// ── TableauComparaison ────────────────────────────────────────────────────────

function TableauComparaison({ bilans }: { bilans: Bilan[] }) {
  const initial = bilans[0];

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr>
            <th className="px-3 py-3 text-left text-xs font-bold text-dark uppercase tracking-wide bg-light/60 rounded-tl-lg" style={{ minWidth: 110 }}>
              Test
            </th>
            {bilans.map((b, i) => {
              return (
                <th
                  key={b.id}
                  className="px-3 py-3 text-center font-bold text-dark"
                  style={{
                    minWidth: 120,
                    background: i === 0 ? '#E6F1FB' : i === bilans.length - 1 ? '#F0FFF4' : '#F8FAFC',
                  }}
                >
                  <div className="text-xs uppercase tracking-wide">{libellePeriode(initial.date, b.date)}</div>
                  <div className="text-xs font-normal text-gray-400 mt-0.5">{formatDateFR(b.date)}</div>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {mesuresPresentes(bilans).map(m => (
            <tr key={m.cle} className="border-b border-gray-100 hover:bg-gray-50/50 transition-colors">
              <td className="px-3 py-2.5 text-xs font-semibold text-gray-500">{m.nom}</td>
              {bilans.map((b, i) => {
                const val = m.valeur(b);
                const ecart = ecartPrecedent(m, bilans, i);
                const precision = precisionMesure(m, b);
                const Icone = ecart && { mieux: TrendingUp, stable: Minus, moins: TrendingDown }[ecart.sens];
                return (
                  <td key={b.id} className="px-3 py-2.5 text-center"
                    style={{ background: i === bilans.length - 1 ? '#F0FFF4' : 'white' }}>
                    {val === null ? <span className="text-gray-300 text-xs">—</span> : (
                      <div>
                        <div className="font-bold text-dark text-sm">{texteMesure(m, val)}</div>
                        {precision && <div className="text-xs text-gray-500">{precision}</div>}
                        {ecart && Icone && (
                          <div className={`flex items-center justify-center gap-0.5 text-xs font-semibold mt-0.5 ${ecart.sens === 'mieux' ? 'text-green-700' : ecart.sens === 'moins' ? 'text-red-600' : 'text-gray-500'}`}>
                            <Icone size={11} /> {ecart.sens === 'stable' ? 'stable' : ecart.texte}
                          </div>
                        )}
                      </div>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── GraphiqueEvolution ────────────────────────────────────────────────────────

const LIGNES_CHART: { cle: TestKey; key: string; couleur: string }[] = [
  { cle: 'equilibre',  key: 'Équilibre', couleur: '#1A5F9E' },
  { cle: 'chairStand', key: 'Force',     couleur: 'var(--color-teal)' },
  { cle: 'tug',        key: 'Mobilité',  couleur: '#F59E0B' },
  { cle: 'souplesse',  key: 'Souplesse', couleur: '#8B5CF6' },
  { cle: 'tm6',        key: 'Endurance', couleur: '#3B6D11' },
  { cle: 'memoire',    key: 'Mémoire',   couleur: '#EF4444' },
];

function GraphiqueEvolution({ bilans }: { bilans: Bilan[] }) {
  const initial = bilans[0];
  const data = bilans.map(b => ({
    name: libellePeriode(initial.date, b.date),
    ...Object.fromEntries(LIGNES_CHART.map(l => [l.key, axeEvalue(l.cle, b) ? valeurAxe(l.cle, b) : null])),
  }));
  if (!LIGNES_CHART.some(l => bilans.some(b => axeEvalue(l.cle, b)))) return null;

  return (
    <ResponsiveContainer width="100%" height={280}>
      <LineChart data={data} margin={{ top: 5, right: 20, bottom: 5, left: 0 }}>
        <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#6B7280' }} />
        <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#6B7280' }} unit="%" width={36} />
        <Tooltip formatter={(v) => typeof v === 'number' ? `${Math.round(v)}%` : ''} contentStyle={{ borderRadius: 10, fontSize: 12 }} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        {LIGNES_CHART.map(l => (
          <Line
            key={l.key}
            type="monotone"
            dataKey={l.key}
            stroke={l.couleur}
            strokeWidth={2.5}
            dot={{ r: 5, fill: l.couleur }}
            activeDot={{ r: 7 }}
            connectNulls={false}
          />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}

// ── Page principale ───────────────────────────────────────────────────────────

export default function ComparaisonPage() {
  const { id } = useParams<{ id: string }>();
  const { participant, loading: chargementParticipants } = useDossier(id);
  const [exportingPDF, setExportingPDF] = useState(false);

  if (!participant) return (
    <PageWrapper>
      <div className="text-center py-20 text-gray-400">{chargementParticipants ? 'Chargement…' : 'Participant introuvable'}</div>
    </PageWrapper>
  );

  const bilans = [...participant.bilans].sort((a, b) => a.date.localeCompare(b.date));
  if (bilans.length < 2) return (
    <PageWrapper>
      <Link to={`/participant/${id}`} className="inline-flex items-center gap-2 text-sm text-gray-500 hover:text-primary mb-6 transition-colors">
        <ArrowLeft size={15} /> Retour à la fiche
      </Link>
      <div className="bg-white rounded-2xl border border-gray-100 p-12 text-center text-gray-400">
        <TrendingUp size={48} className="mx-auto mb-4 opacity-20" />
        <p className="font-medium text-lg">Pas encore assez de bilans</p>
        <p className="text-sm mt-1">Il faut au moins 2 bilans pour afficher la comparaison d'évolution.</p>
        <Link to={`/participant/${id}/bilan/new`} className="inline-flex items-center gap-2 mt-4 bg-primary text-white px-4 py-2 rounded-xl text-sm font-semibold hover:bg-dark transition-colors">
          + Nouveau bilan
        </Link>
      </div>
    </PageWrapper>
  );

  const initial = bilans[0];
  const dernier = bilans[bilans.length - 1];
  const nbMois = differenceInMonths(new Date(dernier.date), new Date(initial.date));

  async function handleExportPDF() {
    setExportingPDF(true);
    try {
      await exportRapportEvolutionPDF(
        { participant: participant!, bilans, settings: chargerSettingsPraticien(), pour: 'praticien' },
        `Rapport_Evolution_${participant!.nom}_${participant!.prenom}.pdf`
      );
    } catch {
      toast.error("Erreur lors de la génération du PDF");
    } finally {
      setExportingPDF(false);
    }
  }

  return (
    <PageWrapper>
      {/* En-tête */}
      <Link to={`/participant/${id}`} className="inline-flex items-center gap-2 text-sm text-gray-500 hover:text-primary mb-6 transition-colors">
        <ArrowLeft size={15} /> Retour à la fiche
      </Link>

      <div className="flex items-start justify-between mb-6 flex-wrap gap-3">
        <div>
          <h1 className="font-heading font-bold text-2xl text-dark">
            📊 Évolution {dePrenom(participant.prenom)} {participant.nom}
          </h1>
          <p className="text-sm text-gray-400 mt-1">
            {bilans.length} bilans · {nbMois} mois de suivi ·{' '}
            {formatDateFR(initial.date)} → {formatDateFR(dernier.date)}
          </p>
        </div>
        <button
          onClick={handleExportPDF}
          disabled={exportingPDF}
          className="flex items-center gap-2 bg-primary text-white px-4 py-2.5 rounded-xl text-sm font-semibold hover:bg-dark transition-colors disabled:opacity-60"
        >
          <FileDown size={15} />
          {exportingPDF ? 'Génération…' : 'Rapport PDF'}
        </button>
      </div>

      {/* Tableau comparatif */}
      <div id="rapport-tableau" className="bg-white rounded-2xl border border-gray-100 p-5 shadow-sm mb-6">
        <h2 className="font-heading font-semibold text-dark mb-4">Tableau comparatif</h2>
        <TableauComparaison bilans={bilans} />
      </div>

      {/* Graphique */}
      <div id="rapport-graphique" className="bg-white rounded-2xl border border-gray-100 p-5 shadow-sm mb-6">
        <h2 className="font-heading font-semibold text-dark mb-1">Courbes d'évolution</h2>
        <p className="text-xs text-gray-400 mb-4">Scores normalisés 0-100% par rapport aux normes de référence</p>
        <GraphiqueEvolution bilans={bilans} />
      </div>
    </PageWrapper>
  );
}
