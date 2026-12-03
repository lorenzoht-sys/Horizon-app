import { Check } from 'lucide-react';

// Repère pédagogique de l'onglet « Mon mois » (2026-12-03) : un mois se boucle toujours en trois temps,
// dans cet ordre. Affiché dans le bandeau de synthèse, comme la progression de « Prise en main » : l'étape
// en cours est mise en avant, les étapes faites sont cochées. Purement affichage : les états viennent
// d'OngletMois.
const ETAPES = [
  { titre: 'Vérifier les séances', court: 'Vérifier', detail: 'Séances passées et tarifs' },
  { titre: 'Facturer', court: 'Facturer', detail: 'Un clic pour tout le mois' },
  { titre: 'Noter les règlements', court: 'Encaisser', detail: 'À réception du paiement' },
] as const;

export function EtapesMois({ faites }: { faites: [boolean, boolean, boolean] }) {
  const enCours = faites.findIndex(f => !f);
  return (
    <ol className="m-0 p-0 list-none grid grid-cols-3 gap-2 sm:gap-3" aria-label="Votre mois en trois étapes" data-testid="etapes-mois">
      {ETAPES.map((e, i) => {
        const faite = faites[i];
        const active = i === enCours;
        return (
          <li key={e.titre} aria-current={active ? 'step' : undefined}
            className={`rounded-2xl px-2 sm:px-4 py-2.5 sm:py-3 flex flex-col sm:flex-row items-center sm:items-start gap-1.5 sm:gap-3 text-center sm:text-left transition-colors ${
              active ? 'bg-white shadow-sm ring-1 ring-[#147A64]' : faite ? 'bg-white/70' : 'bg-white/40'}`}>
            <span aria-hidden="true" className={`shrink-0 w-7 h-7 rounded-full grid place-items-center text-xs font-bold ${
              faite ? 'bg-[#147A64] text-white' : active ? 'bg-[#E6F5F1] text-[#147A64] ring-2 ring-[#147A64]' : 'bg-white text-[#5A6B7A] ring-1 ring-[#7C8DA0]'}`}>
              {faite ? <Check size={15} strokeWidth={3} /> : i + 1}
            </span>
            <span className="min-w-0">
              <span className={`block text-[13px] sm:text-sm font-bold leading-tight ${faite ? 'text-[#147A64]' : active ? 'text-[#1A2332]' : 'text-[#5A6B7A]'}`}>
                <span className="sm:hidden">{e.court}</span><span className="hidden sm:inline">{e.titre}</span>
                {faite && <span className="sr-only"> (fait)</span>}
              </span>
              <span className="hidden sm:block text-xs text-[#5A6B7A] mt-0.5">{faite ? 'Fait' : e.detail}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
