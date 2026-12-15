import { useRef, type ReactNode } from 'react';
import type { VueFiche } from '../../../lib/ficheBeneficiaire';

// Cadre de la fiche sur téléphone (15/12/2026). La page faisait plus de sept écrans de haut : les
// mêmes cartes que l'ordinateur sont réparties en quatre vues, sous un sélecteur qui reste visible.
// Même sélecteur que « Mes bénéficiaires » (EcranPatients.tsx).

const VUES: { id: VueFiche; label: string }[] = [
  { id: 'resume', label: 'Résumé' },
  { id: 'sante', label: 'Santé' },
  { id: 'bilans', label: 'Bilans' },
  { id: 'suivi', label: 'Suivi' },
];

export function FicheMobile({ enTete, vue, onChangerVue, children }: {
  enTete: ReactNode;
  vue: VueFiche;
  onChangerVue: (vue: VueFiche) => void;
  children: ReactNode;
}) {
  const repere = useRef<HTMLDivElement>(null);

  function changer(v: VueFiche) {
    onChangerVue(v);
    // Sélecteur collé en haut : la nouvelle vue s'ouvre à son début, pas au milieu.
    const haut = repere.current?.getBoundingClientRect().top ?? 0;
    if (haut < 0) repere.current?.scrollIntoView();
  }

  function clavier(e: React.KeyboardEvent) {
    const sens = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!sens) return;
    const suivante = VUES[(VUES.findIndex(v => v.id === vue) + sens + VUES.length) % VUES.length];
    changer(suivante.id);
    document.getElementById(`fiche-onglet-${suivante.id}`)?.focus();
  }

  return (
    <main className="fiche-mobile" style={{ padding: 'calc(env(safe-area-inset-top, 0px) + 12px) 16px 24px' }}>
      {enTete}
      <div ref={repere} id="fiche-rubriques" />
      {/* z 41 : au-dessus du bandeau flouté de App.tsx (z 40), sous la barre du bas (z 100). */}
      <div className="sticky mt-4 mb-3" style={{ top: 'calc(env(safe-area-inset-top, 0px) + 6px)', zIndex: 41 }}>
        <div role="tablist" aria-label="Rubriques de la fiche" onKeyDown={clavier} className="flex p-1 bg-white rounded-[16px]"
          style={{ border: '1px solid var(--trait)' }}>
          {VUES.map(v => {
            const choisie = v.id === vue;
            return (
              <button key={v.id} id={`fiche-onglet-${v.id}`} type="button" role="tab" aria-selected={choisie} aria-controls="fiche-vue" tabIndex={choisie ? 0 : -1}
                onClick={() => changer(v.id)} className="flex-1 min-h-[44px] rounded-[12px] text-sm font-bold"
                style={{ background: choisie ? '#E3F4EF' : 'transparent', color: choisie ? '#147A64' : 'var(--encre-2)' }}>
                {v.label}
              </button>
            );
          })}
        </div>
      </div>
      <div id="fiche-vue" role="tabpanel" aria-labelledby={`fiche-onglet-${vue}`} className="flex flex-col gap-3">
        {children}
      </div>
    </main>
  );
}
