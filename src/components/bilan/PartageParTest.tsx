// Partage avec le bénéficiaire, test par test (21/12/2026, retour de Pierre du 20/12) :
// « Vous avez réalisé 7 tests lors de ce bilan. Quels résultats souhaitez-vous partager ? »
// Seuls les tests remplis dans CE bilan sont proposés, sous leur nom ; « Tout sélectionner » et
// « Tout désélectionner » ne touchent qu'à eux. Partagé par la page du bilan (modifiable après
// coup) et par la dernière étape de saisie. Décoché par défaut, comme avant.
import type { Bilan } from '../../types';
import { testsRealises, avecPartage, NOMS_TESTS_PARTAGE } from '../../lib/partageBeneficiaire';

export default function PartageParTest({ bilan, onChange, accent = 'accent-secondary' }: {
  bilan: Bilan;
  onChange: (visible: NonNullable<Bilan['visibleBeneficiaire']>) => void;
  /** Couleur des cases, pour suivre l'écran qui accueille le bloc. */
  accent?: string;
}) {
  const realises = testsRealises(bilan);
  const visible = bilan.visibleBeneficiaire ?? {};

  if (realises.length === 0) return null;

  const tousCoches = realises.every(c => visible[c] === true);
  const aucunCoche = realises.every(c => visible[c] !== true);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <p className="text-sm text-gray-600">
          Vous avez réalisé <strong>{realises.length} test{realises.length > 1 ? 's' : ''}</strong> lors de ce bilan.
          Quels résultats souhaitez-vous partager ?
        </p>
        <div className="flex gap-2">
          <button type="button" disabled={tousCoches}
            onClick={() => onChange(avecPartage(bilan.visibleBeneficiaire, realises, true))}
            className="text-xs px-2.5 py-1 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-40">
            Tout sélectionner
          </button>
          <button type="button" disabled={aucunCoche}
            onClick={() => onChange(avecPartage(bilan.visibleBeneficiaire, realises, false))}
            className="text-xs px-2.5 py-1 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-40">
            Tout désélectionner
          </button>
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {realises.map(cle => (
          <label key={cle}
            className="flex items-center justify-between bg-gray-50 border border-gray-100 rounded-xl px-4 py-2.5 cursor-pointer">
            <span className="text-sm font-medium text-gray-600">{NOMS_TESTS_PARTAGE[cle]}</span>
            <input
              type="checkbox"
              checked={visible[cle] === true}
              onChange={e => onChange(avecPartage(bilan.visibleBeneficiaire, [cle], e.target.checked))}
              className={`w-5 h-5 flex-shrink-0 ml-2 ${accent}`}
            />
          </label>
        ))}
      </div>
      {/* Sans résultat coché, la fiche serait vide (24/12/2026, retour de Pierre). */}
      <label className={`mt-2 flex items-center justify-between gap-3 border rounded-xl px-4 py-2.5 ${aucunCoche ? 'border-gray-100 opacity-60' : 'border-gray-200 cursor-pointer'}`}>
        <span className="text-sm text-gray-600">
          <span className="font-medium">Mettre aussi la fiche bilan PDF dans ses documents</span>
          <span className="block text-xs text-gray-500">
            {aucunCoche ? 'Cochez d’abord au moins un résultat.' : 'Avec les résultats cochés et votre message, sans votre interprétation ni vos notes.'}
          </span>
        </span>
        <input
          type="checkbox"
          disabled={aucunCoche}
          checked={!aucunCoche && visible.fichePdf === true}
          onChange={e => onChange(avecPartage(bilan.visibleBeneficiaire, ['fichePdf'], e.target.checked))}
          className={`w-5 h-5 flex-shrink-0 ${accent}`}
        />
      </label>
    </div>
  );
}
