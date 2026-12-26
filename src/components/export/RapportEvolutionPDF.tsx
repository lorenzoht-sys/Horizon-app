// Rapport d'évolution (24/12/2026). C'était une photo de la page web : ni logo, ni stepper, texte flou et non copiable.
// Même document pour l'enseignant et pour le bénéficiaire, à qui il arrive sans les résultats non partagés.

import { Document, Page, Text, View, StyleSheet, Svg, Polygon, Line } from '@react-pdf/renderer';
import type { Bilan, Participant } from '../../types';
import { PdfHeader, PdfFooter, type PdfPraticienSettings } from './PdfShared';
import { TEST_RADAR_LABELS } from '../../data/profiles';
import { libelleAge } from '../../lib/age';
import { bilansDuRapport, ecartPrecedent, libellePeriode } from '../../lib/evolutionBilans';
import type { Destinataire } from '../../lib/ficheBilan';
import { mesuresPresentes, precisionMesure, texteMesure, type MesureBilan } from '../../lib/mesuresBilan';
import { AXES_BENEFICIAIRE, planRadar, sommetsRadar, valeurAxe } from '../../lib/radarBilan';
import { TITRES_BENEFICIAIRE } from '../../lib/resultatsBeneficiaire';
import { moinsLisible } from '../../utils/pdfText';

const S = StyleSheet.create({
  page: { fontFamily: 'Helvetica', fontSize: 10, color: '#0D2B4B', paddingBottom: 46 },
  body: { paddingHorizontal: 26, paddingTop: 14 },
  titre: { fontSize: 20, fontFamily: 'Helvetica-Bold', color: '#1A5F9E' },
  sousTitre: { fontSize: 10, color: '#555555', marginTop: 3, marginBottom: 12 },
  section: { fontSize: 12, fontFamily: 'Helvetica-Bold', color: '#1A5F9E', marginTop: 14, marginBottom: 6 },
  ligne: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: '#E2E8F2' },
  tete: { flexDirection: 'row', backgroundColor: '#E8EDF5' },
  nom: { width: 178, paddingVertical: 4, paddingHorizontal: 6, fontSize: 9.5, color: '#333333', alignSelf: 'center' },
  case: { flex: 1, paddingVertical: 4, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' },
  caseEnLigne: { flexDirection: 'row', gap: 6 },
  periode: { fontFamily: 'Helvetica-Bold', fontSize: 9.5 },
  date: { fontSize: 8.5, color: '#555555', marginTop: 1 },
  valeur: { fontFamily: 'Helvetica-Bold', fontSize: 10.5 },
  ecart: { fontSize: 8.5 },
  note: { fontSize: 8.5, color: '#555555', marginTop: 6 },
  radar: { flexDirection: 'row', justifyContent: 'center' },
  axe: { position: 'absolute', width: 90, fontSize: 9, color: '#333333', textAlign: 'center' },
});

const COULEUR = { mieux: '#166534', stable: '#555555', moins: '#92400E' } as const;
const jour = (d: string) => new Date(`${d}T12:00`).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
const points = (p: { x: number; y: number }[]) => p.map(({ x, y }) => `${x},${y}`).join(' ');

function nomMesure(m: MesureBilan, pour: Destinataire): string {
  if (pour === 'praticien') return m.nom;
  return m.detail ? `${TITRES_BENEFICIAIRE[m.test]}, ${m.detail.charAt(0).toLowerCase()}${m.detail.slice(1)}` : TITRES_BENEFICIAIRE[m.test];
}

const T = 230, CENTRE = T / 2, RAYON = 78;

function Radar({ premier, dernier, pour }: { premier: Bilan; dernier: Bilan; pour: Destinataire }) {
  const plan = planRadar(dernier, premier);
  if (plan.mode !== 'radar') return null;
  const libelles = pour === 'praticien' ? TEST_RADAR_LABELS : AXES_BENEFICIAIRE;
  const plein = plan.axes.map(() => 100);
  const trace = (b: Bilan) => points(sommetsRadar(plan.axes.map(k => valeurAxe(k, b)), CENTRE, RAYON));
  return (
    <View wrap={false}>
      <Text style={S.section}>Profil fonctionnel</Text>
      <View style={S.radar}>
        <View style={{ width: T, height: T, position: 'relative' }}>
          <Svg width={T} height={T} viewBox={`0 0 ${T} ${T}`}>
            {[25, 50, 75, 100].map(n => <Polygon key={n} points={points(sommetsRadar(plein.map(() => n), CENTRE, RAYON))} fill="none" stroke="#D0D8E8" strokeWidth={0.7} />)}
            {sommetsRadar(plein, CENTRE, RAYON).map((p, i) => <Line key={plan.axes[i]} x1={CENTRE} y1={CENTRE} x2={p.x} y2={p.y} stroke="#D0D8E8" strokeWidth={0.7} />)}
            {plan.superposerInitial && <Polygon points={trace(premier)} fill="none" stroke="#64748B" strokeWidth={1.4} strokeDasharray="4 3" />}
            <Polygon points={trace(dernier)} fill="#1A5F9E" fillOpacity={0.18} stroke="#1A5F9E" strokeWidth={1.8} />
          </Svg>
          {sommetsRadar(plein, CENTRE, RAYON + 18).map((p, i) => {
            const cote = p.x - CENTRE;
            const gauche = Math.abs(cote) < 10 ? p.x - 45 : cote > 0 ? p.x - 8 : p.x - 82;
            return <Text key={plan.axes[i]} style={[S.axe, { left: gauche, top: p.y - 5, textAlign: Math.abs(cote) < 10 ? 'center' : cote > 0 ? 'left' : 'right' }]}>{libelles[plan.axes[i]]}</Text>;
          })}
        </View>
      </View>
      <Text style={[S.note, { textAlign: 'center' }]}>
        {plan.superposerInitial ? `Trait plein : ${jour(dernier.date)}. Pointillés : ${jour(premier.date)}. ` : ''}Plus le tracé s'éloigne du centre, mieux c'est.
      </Text>
    </View>
  );
}

export interface RapportEvolutionPDFProps {
  participant: Participant;
  /** Du plus ancien au plus récent. */
  bilans: Bilan[];
  settings: PdfPraticienSettings;
  pour: Destinataire;
}

export default function RapportEvolutionPDF({ participant, bilans, settings, pour }: RapportEvolutionPDFProps) {
  const colonnes = bilansDuRapport(bilans);
  const premier = bilans[0], dernier = bilans[bilans.length - 1];
  const omis = bilans.length - colonnes.length;
  return (
    <Document>
      <Page size="A4" style={S.page}>
        <View fixed><PdfHeader settings={settings} title="Rapport d'évolution" /></View>
        <View style={S.body}>
          <Text style={S.titre}>{participant.prenom} {participant.nom}</Text>
          <Text style={S.sousTitre}>
            {libelleAge(participant.dateNaissance)} · {bilans.length} bilans, du {jour(premier.date)} au {jour(dernier.date)}
            {settings.prenom || settings.nom ? ` · Suivi par ${`${settings.prenom} ${settings.nom}`.trim()}` : ''}
          </Text>

          {/* Dans son propre bloc : l'en-tête des colonnes se répète avec le tableau, pas au-dessus du radar. */}
          <View>
          <View style={S.tete} fixed>
            <Text style={[S.nom, S.periode]}>Test</Text>
            {colonnes.map(b => (
              <View key={b.id} style={S.case}>
                <Text style={S.periode}>{libellePeriode(premier.date, b.date)}</Text>
                <Text style={S.date}>{jour(b.date)}</Text>
              </View>
            ))}
          </View>
          {mesuresPresentes(colonnes).map(m => (
            <View key={m.cle} style={S.ligne} wrap={false}>
              <Text style={S.nom}>{nomMesure(m, pour)}</Text>
              {colonnes.map((b, i) => {
                const v = m.valeur(b);
                const ecart = ecartPrecedent(m, colonnes, i);
                const precision = precisionMesure(m, b);
                return (
                  <View key={b.id} style={colonnes.length <= 3 ? [S.case, S.caseEnLigne] : S.case}>
                    <Text style={v === null ? S.date : S.valeur}>{v === null ? '—' : moinsLisible(texteMesure(m, v))}</Text>
                    {v !== null && precision ? <Text style={S.date}>{precision}</Text> : null}
                    {ecart && <Text style={[S.ecart, { color: COULEUR[ecart.sens] }]}>{ecart.sens === 'stable' ? 'stable' : moinsLisible(ecart.texte)}</Text>}
                  </View>
                );
              })}
            </View>
          ))}
          </View>
          <Text style={S.note}>
            À côté de chaque résultat, l'écart avec la mesure précédente : vert en progrès, ocre en recul.
            {omis > 0 ? ` ${omis} bilan${omis > 1 ? 's' : ''} intermédiaire${omis > 1 ? 's' : ''} non affiché${omis > 1 ? 's' : ''}.` : ''}
          </Text>

          <Radar premier={premier} dernier={dernier} pour={pour} />
        </View>
        <PdfFooter settings={settings} />
      </Page>
    </Document>
  );
}
