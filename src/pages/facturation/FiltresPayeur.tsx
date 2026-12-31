import type { FiltrePayeur } from '../../lib/payeurDuMois';

/** « Qui paie ? » : un bouton par payeur présent ce mois-ci (demande de Pierre du 31/12/2026). Seule la liste est filtrée. */
export function FiltresPayeur({ filtres, total, actif, onChoisir }: {
  filtres: FiltrePayeur[];
  total: number;
  actif: string | null;
  onChoisir: (cle: string | null) => void;
}) {
  if (filtres.length === 0) return null;
  return (
    <div role="group" aria-label="Filtrer par payeur" data-testid="filtres-payeur" className="flex flex-wrap gap-2">
      {[{ cle: null, libelle: 'Tous', nb: total }, ...filtres].map(f => (
        <button key={f.cle ?? 'tous'} type="button" aria-pressed={actif === f.cle} onClick={() => onChoisir(f.cle)}
          className={`min-h-10 max-w-full px-4 rounded-full border text-[13px] font-bold text-left transition-colors ${actif === f.cle
            ? 'bg-[#147A64] border-[#147A64] text-white' : 'bg-white border-[#BFD3D6] text-[#1A2332] hover:bg-[#F5F9FB]'}`}>
          {f.libelle} <span className="tabular-nums font-semibold">({f.nb})</span>
        </button>
      ))}
    </div>
  );
}
