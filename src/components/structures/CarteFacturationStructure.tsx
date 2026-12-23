import { useState } from 'react';
import { toast } from 'sonner';
import { useStructuresPayeuses } from '../../hooks/useStructuresPayeuses';
import { adresseStructureComplete, destinataireStructure } from '../../lib/facturationStructure';
import { formaterSiret } from '../../lib/siret';
import FormulaireFacturationStructure from './FormulaireFacturationStructure';

/** Fiche de la structure : à qui et où partent ses factures. Une saisie, reprise par tous les contrats qu'elle paie. */
export default function CarteFacturationStructure({ structureId }: { structureId: string }) {
  const { structures, enregistrer } = useStructuresPayeuses();
  const [edition, setEdition] = useState(false);
  const s = structures?.find(x => x.id === structureId);
  if (!s) return null;
  const complete = adresseStructureComplete(s);
  const d = destinataireStructure(s);
  const f = s.facturation;

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5" data-testid="carte-facturation-structure">
      <div className="flex items-center justify-between mb-3">
        <div className="text-sm font-bold text-gray-800">Facturation</div>
        {!edition && (
          <button type="button" onClick={() => setEdition(true)} data-testid="modifier-facturation-structure"
            className="text-xs font-medium text-primary border border-primary/30 hover:bg-primary/5 px-2.5 py-1.5 rounded-lg">
            {complete ? 'Modifier' : 'Compléter'}
          </button>
        )}
      </div>
      {edition ? (
        <FormulaireFacturationStructure structure={s} onAnnuler={() => setEdition(false)}
          onEnregistrer={async v => {
            const ok = await enregistrer(s.id, v);
            if (ok) { setEdition(false); toast.success('Informations de facturation enregistrées'); }
            return ok;
          }} />
      ) : complete ? (
        <div className="text-sm text-dark space-y-0.5">
          <div className="font-medium">{d.nom}</div>
          {d.adresse.map(l => <div key={l}>{l}</div>)}
          {f.siret && <div className="text-gray-500">SIRET {formaterSiret(f.siret)}</div>}
          <div className="text-gray-500 break-all">Factures envoyées à {d.email}</div>
          {f.delai && <div className="text-gray-500">Paiement à {f.delai} jours</div>}
          {f.mentions && <div className="text-gray-500 whitespace-pre-line">{f.mentions}</div>}
        </div>
      ) : (
        <p className="text-sm text-gray-500">À compléter si cette structure vous paie. Ensuite, choisissez-la comme payeur dans le contrat du bénéficiaire.</p>
      )}
    </div>
  );
}
