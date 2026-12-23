import { Link } from 'react-router-dom';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import type { RetourSeance, SeancePatientStat } from '../../lib/suiviBeneficiaire';
import { LIBELLE_RAISON } from '../../lib/raisonsPatient';
import { labelBorg, labelBienEtre, labelBorgPraticien, retourDuJour, couleurTaux, statsAssiduite } from '../../lib/assiduiteBeneficiaire';

// Onglet « Assiduité » : séances faites par le bénéficiaire dans son espace et ressentis après séance.
export function OngletAssiduite({ seancesStats, retours, lienProgramme }: {
  seancesStats: SeancePatientStat[];
  retours: RetourSeance[];
  /** Page Programme, pour retirer ou alléger l'exercice douloureux. */
  lienProgramme?: string;
}) {
  if (seancesStats.length === 0) return (
    <div className="text-center py-12 text-gray-400">
      <div className="text-4xl mb-3">📊</div>
      <p className="font-medium">Aucune séance enregistrée</p>
      <p className="text-sm mt-1">Les séances faites par le bénéficiaire via l'espace bénéficiaire apparaîtront ici.</p>
    </div>
  );

  const {
    nbFaites, nonFaites30, seances30, totalRealises30, totalEx30, taux30, taux14, joursInactivite,
    alerteDouleur, alerteEffort, alerteBienEtre, chartData,
  } = statsAssiduite(seancesStats, retours, new Date());

  return (
    <div className="space-y-5">
      {(joursInactivite !== null && joursInactivite >= 5 || alerteDouleur || (taux14 !== null && taux14 < 50) || alerteEffort || alerteBienEtre) && (
        <div className="space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-400">À surveiller</div>
          {joursInactivite !== null && joursInactivite >= 5 && (
            <div className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium" style={{ background: '#FFF7E6', color: '#B45309' }}>
              ⏰ Inactivité : {joursInactivite} jours sans séance
            </div>
          )}
          {alerteDouleur && (
            <div className="flex items-start gap-2.5 rounded-lg px-3 py-2.5 text-sm" style={{ background: '#FCEBEB', color: '#A32D2D' }}>
              <span className="font-bold flex-shrink-0">⚠️</span>
              <div className="flex-1 min-w-0">
                <div className="font-semibold">Douleur signalée</div>
                <div className="text-[12px] mt-0.5 opacity-80">
                  Le {new Date(alerteDouleur.date + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}, {alerteDouleur.texte}
                </div>
                {lienProgramme && <Link to={lienProgramme} className="inline-flex items-center min-h-11 lg:min-h-0 lg:mt-1 font-bold underline">Adapter le programme</Link>}
              </div>
            </div>
          )}
          {taux14 !== null && taux14 < 50 && (
            <div className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium" style={{ background: '#FCEBEB', color: '#A32D2D' }}>
              📉 Taux de réalisation faible sur 14 jours : {taux14}%
            </div>
          )}
          {alerteEffort && (
            <div className="rounded-lg px-3 py-2.5 text-sm" style={{ background: '#FEF3C7', color: '#92400E' }}>
              <span className="font-semibold">Effort élevé répété</span>
              {' '}— Borg ≥ 8 sur les 3 dernières séances.
              Envisager d'adapter la charge lors de la prochaine séance.
            </div>
          )}
          {alerteBienEtre && (
            <div className="rounded-lg px-3 py-2.5 text-sm" style={{ background: '#FEE2E2', color: '#991B1B' }}>
              <span className="font-semibold">Bien-être dégradé répété</span>
              {' '}— Fatigué ou épuisé sur les 3 dernières séances.
              Vérifier la récupération et la charge globale.
            </div>
          )}
        </div>
      )}

      <div>
        <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-400 mb-3">Statistiques</div>
        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-xl border border-gray-200/70 p-3 text-center">
            <div className="text-2xl font-bold" style={{ color: couleurTaux(taux30) }}>
              {taux30 !== null ? `${taux30}%` : '—'}
            </div>
            <div className="text-[11px] text-gray-400 mt-0.5">Taux 30j</div>
          </div>
          <div className="rounded-xl border border-gray-200/70 p-3 text-center">
            <div className="text-2xl font-bold text-gray-800">{seances30}</div>
            <div className="text-[11px] text-gray-400 mt-0.5">Séances 30j</div>
          </div>
          <div className="rounded-xl border border-gray-200/70 p-3 text-center">
            <div className="text-2xl font-bold text-gray-800">{nbFaites}</div>
            <div className="text-[11px] text-gray-400 mt-0.5">Total</div>
          </div>
        </div>
        {nonFaites30 > 0 && (
          <p className="m-0 mt-2 text-[12px] text-gray-600">{nonFaites30} séance{nonFaites30 > 1 ? 's' : ''} notée{nonFaites30 > 1 ? 's' : ''} « pas faite{nonFaites30 > 1 ? 's' : ''} » sur 30 jours</p>
        )}
        {taux30 !== null && (
          <div className="mt-3">
            <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${taux30}%`,
                  background: couleurTaux(taux30),
                }}
              />
            </div>
            <div className="text-[11px] text-gray-400 mt-1 text-right">{totalRealises30}/{totalEx30} exercices réalisés sur 30j</div>
          </div>
        )}
      </div>

      {/* Courbe d'évolution des ressentis — double axe Y */}
      {chartData.length >= 2 && (
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-400 mb-3">
            Évolution ressentis ({chartData.length} retours)
          </div>
          <ResponsiveContainer width="100%" height={200}>
            <LineChart data={chartData} margin={{ top: 4, right: 20, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#F0F0F0" />
              <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#9CA3AF' }} tickLine={false} />
              {/* Axe gauche : Effort (Borg 1-10) */}
              <YAxis
                yAxisId="left"
                domain={[0, 10]}
                ticks={[2, 4, 6, 8, 10]}
                tick={{ fontSize: 11, fill: '#1A5F9E' }}
                tickLine={false}
                axisLine={false}
                label={{ value: 'Effort', angle: -90, position: 'insideLeft', offset: 10, fontSize: 11, fill: '#1A5F9E' }}
              />
              {/* Axe droit : Bien-être (1-5, 1=Très bien 5=Épuisé) */}
              <YAxis
                yAxisId="right"
                orientation="right"
                domain={[0, 5]}
                ticks={[1, 2, 3, 4, 5]}
                tick={{ fontSize: 11, fill: '#EA580C' }}
                tickLine={false}
                axisLine={false}
                label={{ value: 'Bien-être', angle: 90, position: 'insideRight', offset: 10, fontSize: 11, fill: '#EA580C' }}
              />
              <Tooltip
                contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid #E5E7EB' }}
                formatter={(value, name) => {
                  const v = Number(value);
                  if (name === 'Effort') return [`${v} — ${labelBorg(v)}`, 'Effort'];
                  return [`${v} — ${labelBienEtre(v)}`, 'Bien-être'];
                }}
              />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Line
                yAxisId="left"
                type="monotone"
                dataKey="Effort"
                stroke="#1A5F9E"
                strokeWidth={2}
                dot={{ r: 3, fill: '#1A5F9E' }}
                activeDot={{ r: 5 }}
              />
              <Line
                yAxisId="right"
                type="monotone"
                dataKey="Bien-être"
                stroke="#EA580C"
                strokeWidth={2}
                dot={{ r: 3, fill: '#EA580C' }}
                activeDot={{ r: 5 }}
              />
            </LineChart>
          </ResponsiveContainer>
          <div className="text-[10px] text-gray-400 mt-1 text-right">
            Effort (axe gauche, 2=très facile 10=très difficile) ·
            Bien-être (axe droit, 1=très bien 5=épuisé)
          </div>
        </div>
      )}

      <div>
        <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-400 mb-3">Détail des séances</div>
        <div className="space-y-2">
          {seancesStats.slice(0, 15).map(sp => {
            const emoji = sp.statut === 'terminee' ? '✅' : sp.statut === 'partielle' ? '⚠️' : sp.statut === 'non_realisee' ? '⏸️' : '🔄';
            const dateLabel = new Date(sp.dateSeance + 'T12:00').toLocaleDateString('fr-FR', {
              weekday: 'short', day: 'numeric', month: 'short',
            });
            const retour = retourDuJour(retours, sp.dateSeance);
            return (
              <div key={sp.id} className="flex items-start gap-2.5 rounded-lg border border-gray-100 px-3 py-2.5">
                <span className="text-sm flex-shrink-0 mt-0.5">{emoji}</span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[13px] font-semibold text-gray-800">{dateLabel}</span>
                    {sp.statut === 'non_realisee' && (
                      <span className="text-[12px] text-gray-600">pas faite{sp.raison ? ` : ${LIBELLE_RAISON[sp.raison]}` : ''}</span>
                    )}
                    {sp.nbTotal > 0 && (
                      <span className="text-[12px] font-medium px-1.5 py-0.5 rounded-full"
                        style={{
                          background: sp.nbRealises === sp.nbTotal ? '#DCFCE7' : '#FEF3C7',
                          color: sp.nbRealises === sp.nbTotal ? '#16A34A' : '#B45309',
                        }}>
                        {sp.nbRealises}/{sp.nbTotal} ex.
                      </span>
                    )}
                    {sp.dureeMinutes && (
                      <span className="text-[11px] text-gray-400">{sp.dureeMinutes} min</span>
                    )}
                  </div>
                  {sp.commentairePatient && (
                    <div className="text-[12px] text-gray-600 italic mt-0.5 break-words">« {sp.commentairePatient} »</div>
                  )}
                  {sp.remarques.map((r, i) => (
                    <div key={i} className="text-[12px] text-gray-600 mt-0.5 break-words">
                      <span className="font-semibold">{r.exercice}</span>{r.realise ? '' : r.raison ? ` (passé, ${LIBELLE_RAISON[r.raison]})` : ' (passé)'}{r.texte && <> : <span className="italic">« {r.texte} »</span></>}
                    </div>
                  ))}
                  {retour && (
                    <div className="text-[12px] mt-0.5" style={{ color: retour.borgRpe >= 8 || retour.bienEtre >= 4 ? '#B45309' : '#6B7280' }}>
                      Effort : {labelBorgPraticien(retour.borgRpe)} · Ressenti : {labelBienEtre(retour.bienEtre)}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
