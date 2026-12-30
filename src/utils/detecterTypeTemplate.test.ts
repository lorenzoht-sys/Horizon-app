import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { detecterTypeTemplate } from './detecterTypeTemplate';

describe('detecterTypeTemplate', () => {
  it('reconnaît le type de chaque champ du formulaire', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage();
    const form = doc.getForm();
    form.createTextField('Nom').addToPage(page);
    form.createCheckBox('Suivi en cours').addToPage(page);
    const liste = form.createDropdown('Évolution');
    liste.addOptions(['Stable', 'En progrès']);
    liste.addToPage(page);
    const fichier = new File([await doc.save() as unknown as BlobPart], 'formulaire.pdf', { type: 'application/pdf' });

    const detection = await detecterTypeTemplate(fichier);
    expect(detection.type === 'acroform' && detection.champs).toEqual([
      { nom: 'Nom', type: 'text' },
      { nom: 'Suivi en cours', type: 'checkbox' },
      { nom: 'Évolution', type: 'dropdown', options: ['Stable', 'En progrès'] },
    ]);
  });

  // Vitest ne compresse pas le code : ce test-ci garde la règle que le précédent ne peut pas voir.
  it('ne se fie jamais au nom d\'une classe, que la compression du build renomme', () => {
    for (const f of ['detecterTypeTemplate.ts', 'remplirFormulairePdf.ts']) {
      const code = readFileSync(join(__dirname, f), 'utf8').replace(/\/\/.*$/gm, '');
      expect(code, f).not.toContain('constructor.name');
    }
  });
});
