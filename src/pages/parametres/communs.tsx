import type { ReactNode } from 'react';

// ── Composants communs aux quatre écrans des Paramètres ───────────────────────

const BOUTON = 'inline-flex items-center justify-center gap-2 min-h-11 px-4 rounded-xl text-sm font-bold no-underline transition-colors disabled:opacity-50 disabled:cursor-not-allowed';
export const BOUTON_PRINCIPAL = `${BOUTON} bg-[#147A64] text-white hover:bg-[#0F6E56]`;
export const BOUTON_SECONDAIRE = `${BOUTON} border border-gray-300 bg-white text-gray-700 hover:bg-gray-50`;

/** Une carte, un sujet : le même cadre partout (23/12/2026 ; deux présentations cohabitaient). */
export function Section({ titre, aide, children }: { titre: string; aide?: ReactNode; children: ReactNode }) {
  return (
    <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 sm:p-5">
      <h2 className="m-0 font-heading text-base font-extrabold text-dark">{titre}</h2>
      {aide && <p className="m-0 mt-1 text-[13px] leading-relaxed text-gray-500">{aide}</p>}
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  );
}

/** Oui ou non : tout le texte est cliquable. */
export function CaseReglage({ coche, onChange, titre, aide, testid }: { coche: boolean; onChange: (v: boolean) => void; titre: string; aide?: ReactNode; testid?: string }) {
  return (
    <label className="flex items-start gap-3 cursor-pointer">
      <input type="checkbox" checked={coche} data-testid={testid} onChange={e => onChange(e.target.checked)} className="mt-0.5 h-5 w-5 flex-shrink-0 rounded accent-[#147A64]" />
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-dark">{titre}</span>
        {aide && <span className="block text-[13px] text-gray-500 mt-0.5">{aide}</span>}
      </span>
    </label>
  );
}

export function Field({
  label, required, error, children,
}: {
  label: string; required?: boolean; error?: string; children: ReactNode;
}) {
  return (
    <div>
      <label className="block text-xs font-semibold text-gray-600 mb-1.5 uppercase tracking-wide">
        {label}{required && <span className="text-red-400 ml-0.5">*</span>}
      </label>
      {children}
      {error && <p className="text-red-500 text-xs mt-1">{error}</p>}
    </div>
  );
}

export function inputClass(error?: string) {
  return `w-full px-4 py-2.5 border rounded-xl text-sm focus:outline-none focus:ring-2 transition-colors font-sans ${
    error
      ? 'border-red-300 bg-red-light/40 focus:border-red-400 focus:ring-red-100'
      : 'border-gray-200 bg-white focus:border-primary focus:ring-primary/10'
  }`;
}
