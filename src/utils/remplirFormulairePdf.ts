// Remplissage d'un PDF AcroForm avec les valeurs proposées puis relues par le praticien,
// puis aplatissement (flatten) pour figer le résultat avant téléchargement.
// pdf-lib est chargé en lazy, comme dans detecterTypeTemplate.ts.

function estCoche(valeur: string): boolean {
  return /^(oui|true|x|coché|coche|1)$/i.test(valeur.trim());
}

/** Remplit un PDF AcroForm à partir des bytes d'origine et télécharge le résultat aplati. */
export async function remplirEtTelechargerPdf(opts: {
  pdfBytes: ArrayBuffer;
  valeurs: Record<string, string>;
  filename: string;
}): Promise<void> {
  const lib = await import('pdf-lib');
  const pdfDoc = await lib.PDFDocument.load(opts.pdfBytes, { ignoreEncryption: true });
  const form = pdfDoc.getForm();

  for (const [nom, valeur] of Object.entries(opts.valeurs)) {
    try {
      const field = form.getField(nom);
      // `instanceof`, pas le nom de la classe : voir typeChamp (detecterTypeTemplate.ts).
      if (field instanceof lib.PDFTextField) field.setText(valeur || '');
      else if (field instanceof lib.PDFCheckBox) { if (estCoche(valeur)) field.check(); else field.uncheck(); }
      else if (field instanceof lib.PDFDropdown || field instanceof lib.PDFOptionList || field instanceof lib.PDFRadioGroup) field.select(valeur);
    } catch (e) {
      // Un champ qui ne peut pas être rempli (option inexistante, type inattendu)
      // ne doit pas bloquer le remplissage des autres champs du formulaire.
      console.warn(`[remplirFormulairePdf] champ "${nom}" non rempli :`, e);
    }
  }

  form.flatten();
  const bytes = await pdfDoc.save();
  const blob = new Blob([bytes as unknown as BlobPart], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = opts.filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Après le départ du téléchargement : révoquée aussitôt, l'adresse peut faire perdre le nom du fichier.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
