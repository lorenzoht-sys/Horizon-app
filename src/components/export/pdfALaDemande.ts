// Exports PDF chargés à la demande (nettoyage, lot 1, 2026-11-17).
//
// @react-pdf/renderer et ses dépendances (pdfkit, fontkit, yoga, brotli,
// hyphen) pèsent ≈ 1,1 Mo bruts. Importés directement par des écrans chargés
// au démarrage (fiche bénéficiaire, espace patient), ils entraient dans le
// paquet initial téléchargé par tout le monde avant le premier affichage.
// Ici, la bibliothèque n'est téléchargée qu'au premier clic sur un export.

type Exports = typeof import('./exportPDF')['exportsPdf'];

function aLaDemande<N extends keyof Exports>(nom: N) {
  return async (...args: Parameters<Exports[N]>): Promise<void> => {
    const exporter = (await import('./exportPDF')).exportsPdf[nom] as (...a: Parameters<Exports[N]>) => Promise<void>;
    return exporter(...args);
  };
}

export const exportFicheBilanPDF = aLaDemande('exportFicheBilanPDF');
export const exportRapportEvolutionPDF = aLaDemande('exportRapportEvolutionPDF');
export const exportProgrammePDF = aLaDemande('exportProgrammePDF');
export const exportDossierPraticien = aLaDemande('exportDossierPraticien');
export const exportCarteSantePatient = aLaDemande('exportCarteSantePatient');
export const exportContratPDF = aLaDemande('exportContratPDF');
