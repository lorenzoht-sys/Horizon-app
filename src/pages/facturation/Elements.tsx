import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { TONS, type Ton } from './styles';

// Briques visuelles de l'écran « Facturation » (finition du 2026-12-03). Elles reprennent à l'identique le
// langage du tableau de bord et de « Mes statistiques » (StatsPage : TitreSection, ChiffreCle, BandeauDuMois)
// pour que la facturation ne ressemble pas à un écran à part : intitulés de section en petites capitales,
// chiffres clés en grand sur carte blanche ombrée, bandeau de synthèse en dégradé vert.

/** Pictogramme dans une tuile arrondie, comme les étapes de « Prise en main ». */
export function Tuile({ icone: Icone, ton = 'vert', taille = 'md', surFondColore = false }: { icone: LucideIcon; ton?: Ton; taille?: 'sm' | 'md'; surFondColore?: boolean }) {
  const t = { ...TONS[ton], ...(surFondColore ? { fond: '#FFFFFF' } : {}) };
  const cote = taille === 'sm' ? 'w-8 h-8 rounded-lg' : 'w-11 h-11 rounded-xl';
  return (
    <span aria-hidden="true" className={`${cote} shrink-0 grid place-items-center`} style={{ background: t.fond, color: t.texte }}>
      <Icone size={taille === 'sm' ? 16 : 20} />
    </span>
  );
}

/** Intitulé de section : petites capitales, précision à droite, action éventuelle au bout. */
export function TitreSection({ children, detail, action, id }: { children: ReactNode; detail?: ReactNode; action?: ReactNode; id?: string }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2 mt-4 -mb-1">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 id={id} className="m-0 text-xs font-bold uppercase tracking-wider text-[#5A6B7A]">{children}</h2>
        {detail && <span className="text-xs text-[#5A6B7A]">{detail}</span>}
      </div>
      {action}
    </div>
  );
}

/** Chiffre clé, même gabarit que « Mes statistiques ». */
export function ChiffreCle({ libelle, valeur, detail, icone, ton = 'neutre', couleurValeur, chargement }: {
  libelle: string;
  valeur: string;
  detail?: ReactNode;
  icone: LucideIcon;
  ton?: Ton;
  couleurValeur?: string;
  chargement?: boolean;
}) {
  return (
    <div className="bg-white rounded-2xl border border-[#E2EEEE] shadow-sm p-4 sm:p-5 flex flex-col gap-2 min-w-0">
      <div className="flex items-center gap-2">
        <Tuile icone={icone} ton={ton} taille="sm" />
        <span className="text-xs font-semibold text-[#5A6B7A]">{libelle}</span>
      </div>
      {chargement
        ? <div className="h-8 w-28 rounded-lg bg-[#F2F6F8] animate-pulse" aria-label="Chargement" />
        : <div className="font-heading font-extrabold tabular-nums leading-none text-[24px] sm:text-[28px] tracking-[-0.5px]" style={{ color: couleurValeur ?? '#1A2332' }}>{valeur}</div>}
      {detail && <div className="text-xs text-[#5A6B7A]">{detail}</div>}
    </div>
  );
}

/** Bandeau de synthèse en tête d'onglet : le dégradé de « Bonjour …, voici votre mois ». */
export function Bandeau({ icone: Icone, surtitre, titre, children, action, testid }: {
  icone: LucideIcon;
  surtitre: string;
  titre: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  testid?: string;
}) {
  return (
    <section data-testid={testid} className="rounded-3xl p-5 sm:p-6 flex flex-col gap-4"
      style={{ background: 'linear-gradient(135deg, #E6F5F1 0%, #F3FAF8 60%, #FFFFFF 100%)', border: '1px solid #BFE8DD' }}>
      <div className="flex flex-col lg:flex-row lg:items-center gap-4">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 text-sm font-bold text-[#147A64]"><Icone size={16} aria-hidden="true" />{surtitre}</div>
          <div className="mt-2 text-[17px] sm:text-lg font-semibold leading-snug text-[#1A2332]">{titre}</div>
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      {children}
    </section>
  );
}

/** Carte blanche à en-tête : tuile, titre, phrase d'aide, action à droite. */
export function CarteSection({ id, icone, ton, titre, aide, action, children, testid, className = '' }: {
  id: string;
  icone?: LucideIcon;
  ton?: Ton;
  titre: ReactNode;
  aide?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
  testid?: string;
  className?: string;
}) {
  return (
    <section aria-labelledby={id} data-testid={testid} className={`bg-white rounded-[20px] border border-[#E2EEEE] shadow-sm p-5 sm:p-6 flex flex-col gap-4 ${className}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          {icone && <Tuile icone={icone} ton={ton} />}
          <div className="min-w-0">
            <h2 id={id} className="m-0 font-heading text-base font-extrabold text-[#1A2332]">{titre}</h2>
            {aide && <p className="m-0 mt-0.5 text-[13px] leading-relaxed text-[#5A6B7A]">{aide}</p>}
          </div>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Pastille d'initiales, comme la liste « Ils ont progressé ». */
export function Initiales({ nom }: { nom: string }) {
  const lettres = nom.split(/\s+/).filter(Boolean).slice(0, 2).map(m => m[0]?.toUpperCase() ?? '').join('') || '?';
  return (
    <span aria-hidden="true" className="w-10 h-10 shrink-0 rounded-full grid place-items-center text-xs font-bold bg-[#E6F5F1] text-[#147A64]">{lettres}</span>
  );
}

/** Choix de l'année en pastille, comme « Mes objectifs ». */
export function ChoixAnnee({ annee, annees, onChange }: { annee: number; annees: number[]; onChange: (a: number) => void }) {
  return (
    <label className="inline-flex items-center gap-2 h-10 pl-4 pr-2 rounded-full border border-[#BFE8DD] bg-white text-sm font-semibold text-[#147A64]">
      Année
      <select value={annee} onChange={e => onChange(Number(e.target.value))}
        className="h-8 rounded-full bg-[#E6F5F1] px-2 text-sm font-bold text-[#147A64] border-0 cursor-pointer">
        {annees.map(a => <option key={a} value={a}>{a}</option>)}
      </select>
    </label>
  );
}
