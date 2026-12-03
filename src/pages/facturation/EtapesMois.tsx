import { Check } from 'lucide-react';

// Repère pédagogique de l'onglet « Mon mois » (2026-12-03) : un mois se boucle toujours en trois temps,
// dans cet ordre. L'étape en cours est mise en avant, les étapes faites sont cochées : le professionnel sait
// où il en est sans lire la liste. Purement affichage : les états viennent d'OngletMois.
const ETAPES = [
  { titre: 'Vérifier les séances', court: 'Vérifier', detail: 'passées et tarifs' },
  { titre: 'Facturer', court: 'Facturer', detail: 'un clic pour tout le mois' },
  { titre: 'Noter les règlements', court: 'Encaisser', detail: 'à réception du paiement' },
] as const;

export function EtapesMois({ faites }: { faites: [boolean, boolean, boolean] }) {
  const enCours = faites.findIndex(f => !f);
  return (
    <ol className="m-0 p-0 list-none grid grid-cols-3 gap-2" aria-label="Votre mois en trois étapes" data-testid="etapes-mois">
      {ETAPES.map((e, i) => {
        const faite = faites[i];
        const active = i === enCours;
        return (
          <li key={e.titre} aria-current={active ? 'step' : undefined}
            className={`rounded-xl border px-2 sm:px-3 py-2 flex flex-col sm:flex-row items-center sm:items-start gap-1 sm:gap-2 text-center sm:text-left ${active ? 'border-[#147A64] bg-white' : 'border-[#E2EEEE] bg-[#F5F9FB]'}`}>
            <span aria-hidden="true" className={`mt-0.5 shrink-0 w-6 h-6 rounded-full grid place-items-center text-xs font-bold ${
              faite ? 'bg-[#147A64] text-white' : active ? 'border-2 border-[#147A64] text-[#147A64]' : 'border border-[#7C8DA0] text-[#5A6B7A]'}`}>
              {faite ? <Check size={14} /> : i + 1}
            </span>
            <span className="min-w-0">
              <span className={`block text-[13px] font-bold leading-tight ${faite || active ? 'text-dark' : 'text-[#5A6B7A]'}`}>
                <span className="sm:hidden">{e.court}</span><span className="hidden sm:inline">{e.titre}</span>{faite && <span className="sr-only"> (fait)</span>}
              </span>
              <span className="hidden sm:block text-xs text-[#5A6B7A]">{e.detail}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
