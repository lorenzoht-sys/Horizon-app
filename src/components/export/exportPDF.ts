import React from 'react';
import { pdf } from '@react-pdf/renderer';
import QRCode from 'qrcode';
import type { Participant, ProgrammeV2, Exercice } from '../../types';
import type { PdfPraticienSettings } from './PdfShared';
import FicheBilanPDF, { type FicheBilanPDFProps } from './FicheBilanPDF';
import RapportEvolutionPDF, { type RapportEvolutionPDFProps } from './RapportEvolutionPDF';
import DossierPDF, { type DossierPDFData } from './DossierPDF';
import ContratPDF, { type ContratPDFData } from './ContratPDF';
import ProgrammePDF from './ProgrammePDF';
import { normaliserProgrammeV2 } from '../../lib/programmePDF';
import { logoPourDocument } from '../../utils/logoDocuments';

// Tous les PDF composés dans le navigateur. Chargé au premier clic : voir pdfALaDemande.ts.

async function telecharger(document_: React.ReactElement, nomFichier: string): Promise<void> {
  const blob = await pdf(document_ as Parameters<typeof pdf>[0]).toBlob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nomFichier;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Pas tout de suite : Safari lit parfois le fichier après le clic.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Le logo enregistré, sous une forme que le PDF sait imprimer (src/utils/logoDocuments.ts). */
async function avecLogo<T extends { settings: PdfPraticienSettings }>(donnees: T): Promise<T> {
  return { ...donnees, settings: { ...donnees.settings, logo: await logoPourDocument(donnees.settings.logoPraticien) } };
}

async function exportFicheBilanPDF(donnees: FicheBilanPDFProps, nomFichier: string): Promise<void> {
  await telecharger(React.createElement(FicheBilanPDF, await avecLogo(donnees)), nomFichier);
}

async function exportRapportEvolutionPDF(donnees: RapportEvolutionPDFProps, nomFichier: string): Promise<void> {
  await telecharger(React.createElement(RapportEvolutionPDF, await avecLogo(donnees)), nomFichier);
}

async function exportDossierPraticien(donnees: DossierPDFData, nomFichier: string): Promise<void> {
  await telecharger(React.createElement(DossierPDF, { ...await avecLogo(donnees), mode: 'praticien' }), nomFichier);
}

async function exportCarteSantePatient(donnees: DossierPDFData, nomFichier: string): Promise<void> {
  await telecharger(React.createElement(DossierPDF, { ...await avecLogo(donnees), mode: 'patient' }), nomFichier);
}

async function exportContratPDF(data: ContratPDFData, nomFichier: string): Promise<void> {
  await telecharger(React.createElement(ContratPDF, { data, logo: await logoPourDocument(data.logoPraticien) }), nomFichier);
}

interface ExportProgrammeData {
  programme: ProgrammeV2;
  exercices: Exercice[];
  participant: Participant;
  settings: PdfPraticienSettings;
  /** Restreint l'export à ces séances (undefined = toutes). */
  seanceIds?: string[];
}

/** Le programme est d'abord résolu avec le catalogue (src/lib/programmePDF.ts), ProgrammePDF.tsx ne fait que le rendu. */
async function exportProgrammePDF(donnees: ExportProgrammeData, nomFichier: string): Promise<void> {
  const { programme, exercices, participant, settings, seanceIds } = await avecLogo(donnees);
  const programmeNormalise = normaliserProgrammeV2(programme, exercices, participant.profilHandicap, seanceIds);

  // QR codes des exercices avec vidéo, toutes séances retenues confondues.
  const qrCodes: Record<string, string> = {};
  const videos = programmeNormalise.seances.flatMap(s => s.exercices).flatMap(ex => (ex.videoYoutubeId ? [ex.videoYoutubeId] : []));
  await Promise.all(videos.map(async id => {
    qrCodes[id] = await QRCode.toDataURL(`https://youtu.be/${id}`, { width: 80, margin: 1, color: { dark: '#0D2B4B', light: '#ffffff' } });
  }));

  await telecharger(React.createElement(ProgrammePDF, { participant, programme: programmeNormalise, settings, qrCodes }), nomFichier);
}

/** Un seul objet : pdfALaDemande.ts en tire chaque export par son nom, sans rien charger d'avance. */
export const exportsPdf = {
  exportFicheBilanPDF, exportRapportEvolutionPDF, exportDossierPraticien, exportCarteSantePatient, exportContratPDF, exportProgrammePDF,
};
