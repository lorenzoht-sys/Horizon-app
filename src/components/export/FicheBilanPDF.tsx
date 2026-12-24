// Fiche bilan : une seule mise en page pour l'enseignant et pour le bénéficiaire (24/12/2026, src/lib/ficheBilan.ts).
//
// Celle du bénéficiaire se compose sur l'appareil de l'enseignant (« Fiche bilan bénéficiaire ») ou sur le sien
// (« Documents ») : seulement les résultats cochés, des mots choisis pour les niveaux bas
// (formulationBienveillante.ts), et le message qui lui est destiné à la place de l'interprétation.

import { Document, Page, Text, View, StyleSheet } from '@react-pdf/renderer';
import type { Bilan, NotesBilan, Participant } from '../../types';
import { PdfHeader, PdfFooter, type PdfPraticienSettings } from './PdfShared';
import { getContreIndications } from '../../lib/anamnese';
import { libelleAge } from '../../lib/age';
import { cellulesFiche, testsDeLaFiche, type CelluleFiche, type Destinataire } from '../../lib/ficheBilan';
import { libelleCategorieBilan, libelleNoteBienveillant } from '../../lib/formulationBienveillante';
import { notesDuBilan } from '../../lib/notesBilan';
import { cleanTextPdfMultiligne, moinsLisible } from '../../utils/pdfText';

const noteColor = (n: number) => n <= 2 ? '#EF4444' : n === 3 ? '#F59E0B' : '#22C55E';

const S = StyleSheet.create({
  page: { fontFamily: 'Helvetica', fontSize: 11, color: '#0D2B4B', paddingBottom: 46 },
  body: { paddingHorizontal: 26, paddingTop: 14 },
  titleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 5 },
  mainTitle: { fontSize: 22, fontFamily: 'Helvetica-Bold', color: '#1A5F9E', lineHeight: 1.1 },
  subtitle: { fontSize: 15, fontFamily: 'Helvetica-Bold', color: '#1A5F9E' },
  appName: { fontSize: 9, color: '#666666', fontStyle: 'italic' },
  infoRight: { alignItems: 'flex-end' },
  dateTxt: { fontSize: 11, color: '#333333' },
  participantTxt: { fontSize: 10, color: '#555555' },
  divider: { height: 2, backgroundColor: '#1A5F9E', marginBottom: 12 },
  sectionLabel: { fontSize: 12, fontFamily: 'Helvetica-Bold', color: '#1A5F9E', marginBottom: 6 },
  cellRow: { flexDirection: 'row', marginBottom: 6 },
  cellSpacer: { width: 7 },
  cell: { flex: 1, borderWidth: 1.5, borderColor: '#D0D8E8' },
  cellVide: { flex: 1 },
  cellHeader: { backgroundColor: '#E8EDF5', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4, paddingHorizontal: 8 },
  cellTitle: { flex: 1, fontFamily: 'Helvetica-Bold', fontSize: 10.5, color: '#1A5F9E' },
  cellValue: { fontFamily: 'Helvetica-Bold', fontSize: 11, color: '#0D2B4B' },
  cellBody: { paddingVertical: 4, paddingHorizontal: 8, fontSize: 10, lineHeight: 1.35, color: '#333333', backgroundColor: 'white' },
  barSection: { marginTop: 6, marginBottom: 12 },
  barLegend: { textAlign: 'right', fontSize: 8, color: '#555555', fontStyle: 'italic', marginTop: 4 },
  barRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 3 },
  barLabel: { width: 112, fontSize: 10, color: '#333333', fontFamily: 'Helvetica-Bold', textAlign: 'right' },
  barBg: { flex: 1, height: 14, backgroundColor: '#E8EDF5', marginLeft: 7 },
  barFill: { height: '100%' },
  barNum: { width: 18, fontSize: 10, fontFamily: 'Helvetica-Bold', color: '#333333', marginLeft: 4, textAlign: 'center' },
  barCaption: { width: 150, fontSize: 9, color: '#333333', marginLeft: 6 },
  alerte: { marginBottom: 12, borderWidth: 1.5, borderColor: '#EF4444', backgroundColor: '#FEF2F2', borderRadius: 6, padding: 8 },
  alerteTitre: { fontSize: 10, fontFamily: 'Helvetica-Bold', color: '#DC2626', marginBottom: 3 },
  alerteTexte: { fontSize: 10, color: '#7F1D1D', lineHeight: 1.5 },
  interpretBox: { borderWidth: 1, borderColor: '#D0D8E8', padding: 9, fontSize: 10, color: '#333333', lineHeight: 1.65, backgroundColor: 'white' },
  emptyBox: { borderWidth: 1, borderColor: '#D0D8E8', padding: 12, fontSize: 10, color: '#666666', textAlign: 'center' },
});

function fmt(d: string) {
  return new Date(`${d}T12:00`).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** Texte saisi ou rédigé en Markdown, tel que la police du PDF sait l'écrire. */
const texteLibre = (t: string) => cleanTextPdfMultiligne(t.replace(/^#{1,3} /gm, '').replace(/\*\*/g, ''));

function Cellule({ cellule }: { cellule?: CelluleFiche }) {
  if (!cellule) return <View style={S.cellVide} />;
  return (
    <View style={S.cell}>
      <View style={S.cellHeader}>
        <Text style={S.cellTitle}>{cellule.titre}</Text>
        {cellule.valeur ? <Text style={S.cellValue}>{moinsLisible(cellule.valeur)}</Text> : null}
      </View>
      {cellule.lignes.length > 0 ? (
        <View style={S.cellBody}>{cellule.lignes.map(l => <Text key={l}>{moinsLisible(l)}</Text>)}</View>
      ) : null}
    </View>
  );
}

export interface FicheBilanPDFProps {
  bilan: Bilan;
  participant: Participant;
  settings: PdfPraticienSettings;
  pour: Destinataire;
}

export default function FicheBilanPDF({ bilan, participant, settings, pour }: FicheBilanPDFProps) {
  const pro = pour === 'praticien';
  const cellules = cellulesFiche(bilan, pour);
  const tests = testsDeLaFiche(bilan, pour);
  const notes = Object.entries(notesDuBilan(bilan))
    .filter(([cle]) => (tests as string[]).includes(cle)) as [keyof NotesBilan, 1 | 2 | 3 | 4 | 5][];
  const texte = texteLibre(pro ? bilan.interpretationIA?.textePro || bilan.notesProfessionnelles || '' : bilan.messageClient || '');
  const contreIndic = getContreIndications(participant, participant.bilans.find(b => b.type === 'initial')).detail;

  return (
    <Document>
      <Page size="A4" style={S.page}>
        <PdfHeader settings={settings} title="Fiche bilan" />
        <View style={S.body}>

          <View style={S.titleRow}>
            <View>
              <Text style={S.mainTitle}>FICHE BILAN</Text>
              <Text style={S.subtitle}>{bilan.type === 'initial' ? 'BILAN INITIAL' : 'BILAN DE SUIVI'}</Text>
              <Text style={S.appName}>{settings.societe?.trim() || 'Horizon'} – Activité Physique Adaptée</Text>
            </View>
            <View style={S.infoRight}>
              <Text style={S.dateTxt}>Date : {fmt(bilan.date)}</Text>
              <Text style={S.participantTxt}>{participant.prenom} {participant.nom} · {libelleAge(participant.dateNaissance)}</Text>
            </View>
          </View>
          <View style={S.divider} />

          <Text style={S.sectionLabel}>{pro ? 'RÉSULTATS DES TESTS' : 'VOS RÉSULTATS'}</Text>
          {cellules.length === 0 && (
            <View style={S.emptyBox}><Text>{pro ? 'Aucun test rempli dans ce bilan.' : 'Aucun résultat partagé pour ce bilan.'}</Text></View>
          )}
          {Array.from({ length: Math.ceil(cellules.length / 2) }, (_, i) => (
            <View key={cellules[i * 2].test} style={S.cellRow} wrap={false}>
              <Cellule cellule={cellules[i * 2]} />
              <View style={S.cellSpacer} />
              <Cellule cellule={cellules[i * 2 + 1]} />
            </View>
          ))}

          {notes.length > 0 && (
            <View style={S.barSection} wrap={false}>
              <Text style={S.sectionLabel}>{pro ? 'PROFIL FONCTIONNEL' : 'VOTRE PROFIL'}</Text>
              {notes.map(([cle, note]) => (
                <View key={cle} style={S.barRow}>
                  <Text style={S.barLabel}>{libelleCategorieBilan(cle)}</Text>
                  <View style={S.barBg}>
                    <View style={[S.barFill, { width: `${(note / 5) * 100}%`, backgroundColor: noteColor(note) }]} />
                  </View>
                  {pro ? <Text style={S.barNum}>{note}</Text> : <Text style={S.barCaption}>{libelleNoteBienveillant(cle, note)}</Text>}
                </View>
              ))}
              {pro && <Text style={S.barLegend}>1/5 = Faible — 5/5 = Très Bon</Text>}
            </View>
          )}

          {contreIndic && (
            <View style={S.alerte} wrap={false}>
              <Text style={S.alerteTitre}>CONTRE-INDICATIONS À L'EFFORT</Text>
              <Text style={S.alerteTexte}>{texteLibre(contreIndic)}</Text>
            </View>
          )}

          {texte !== '' && (
            <>
              <Text style={S.sectionLabel}>{pro ? 'INTERPRÉTATION' : 'LE MOT DE VOTRE ENSEIGNANT'}</Text>
              <View style={S.interpretBox}><Text>{texte}</Text></View>
            </>
          )}

        </View>
        <PdfFooter settings={settings} />
      </Page>
    </Document>
  );
}
