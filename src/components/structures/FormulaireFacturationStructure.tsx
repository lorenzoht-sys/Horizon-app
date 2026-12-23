import { useState } from 'react';
import {
  saisieInitiale, validerFacturationStructure, type ErreursFacturationStructure, type FacturationStructure, type StructurePayeuse,
} from '../../lib/facturationStructure';

type Champ = keyof FacturationStructure;

/** Ce qui figure sur les factures d'une structure. Même formulaire sur sa fiche et sur un contrat qu'elle paie. */
export default function FormulaireFacturationStructure({ structure, onEnregistrer, onAnnuler }: {
  structure: StructurePayeuse;
  onEnregistrer: (f: FacturationStructure) => Promise<boolean>;
  onAnnuler?: () => void;
}) {
  const [f, setF] = useState(() => saisieInitiale(structure));
  const [erreurs, setErreurs] = useState<ErreursFacturationStructure>({});
  const [enCours, setEnCours] = useState(false);

  async function enregistrer() {
    const e = validerFacturationStructure(f);
    setErreurs(e);
    if (Object.keys(e).length > 0) return;
    setEnCours(true);
    try { await onEnregistrer(f); } finally { setEnCours(false); }
  }

  const champ = (cle: Champ, libelle: string, options: { placeholder?: string; type?: string; lignes?: number } = {}) => {
    const props = {
      value: f[cle], placeholder: options.placeholder, 'data-testid': `structure-${cle}`, 'aria-invalid': Boolean(erreurs[cle]),
      onChange: (e: { target: { value: string } }) => {
        setF(prev => ({ ...prev, [cle]: e.target.value }));
        setErreurs(prev => ({ ...prev, [cle]: undefined }));
      },
      className: `w-full border rounded-lg px-2.5 py-2 text-sm mt-0.5 bg-white focus:outline-none ${erreurs[cle] ? 'border-red bg-red-light' : 'border-gray-200 focus:border-primary'}`,
    };
    return (
      <label className="block">
        <span className="text-xs text-gray-500">{libelle}</span>
        {options.lignes ? <textarea rows={options.lignes} {...props} /> : <input type={options.type ?? 'text'} {...props} />}
        {erreurs[cle] && <span role="alert" className="text-xs text-red">{erreurs[cle]}</span>}
      </label>
    );
  };

  return (
    <div className="space-y-3" data-testid="formulaire-facturation-structure">
      {champ('raisonSociale', 'Raison sociale (si différente du nom)', { placeholder: structure.nom })}
      {champ('rue', 'Adresse de facturation *', { placeholder: '12 rue des Acacias' })}
      <div className="grid grid-cols-[110px_1fr] gap-3">
        {champ('codePostal', 'Code postal *')}
        {champ('ville', 'Ville *')}
      </div>
      {champ('siret', 'SIRET')}
      {champ('email', 'E-mail qui reçoit les factures', { type: 'email', placeholder: structure.contactEmail })}
      {champ('delai', 'Délai de paiement en jours', { placeholder: 'Celui de votre profil' })}
      {champ('mentions', 'À rappeler sur la facture', { lignes: 2, placeholder: 'Bon de commande, convention, service…' })}
      <div className="flex gap-2">
        <button type="button" disabled={enCours} onClick={() => void enregistrer()} data-testid="enregistrer-facturation-structure"
          className="bg-primary text-white rounded-lg px-4 py-2 text-sm font-semibold hover:bg-dark disabled:opacity-50">
          {enCours ? 'Enregistrement…' : 'Enregistrer'}
        </button>
        {onAnnuler && <button type="button" onClick={onAnnuler} className="px-3 text-sm text-gray-500 hover:text-dark">Annuler</button>}
      </div>
    </div>
  );
}
