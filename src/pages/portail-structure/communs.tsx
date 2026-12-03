// Briques visuelles du portail structure (refonte du 02/12/2026). Palette et formats : style.ts.
// Les émojis servant d'icônes sont remplacés par lucide-react.

import type { CSSProperties, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { T, initiales } from './style';

export function Carte({ titre, icone: Icone, action, children, style }: {
  titre?: string; icone?: LucideIcon; action?: ReactNode; children: ReactNode; style?: CSSProperties;
}) {
  return (
    <section style={{ background: T.surface, border: `1px solid ${T.trait}`, borderRadius: 12, boxShadow: T.ombre, padding: 16, ...style }}>
      {titre && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 12 }}>
          <h2 style={{ display: 'flex', alignItems: 'center', gap: 8, margin: 0, fontSize: 14, fontWeight: 700, color: T.encre }}>
            {Icone && <Icone size={16} strokeWidth={2.2} style={{ color: T.action }} aria-hidden="true" />}
            {titre}
          </h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Pastille({ texte, couleur, fond, icone: Icone }: { texte: string; couleur: string; fond: string; icone?: LucideIcon }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 10px', borderRadius: 999, background: fond, color: couleur, fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' }}>
      {Icone && <Icone size={12} strokeWidth={2.4} aria-hidden="true" />}
      {texte}
    </span>
  );
}

export function Avatar({ prenom, nom, attenue = false, taille = 40 }: { prenom: string; nom: string; attenue?: boolean; taille?: number }) {
  return (
    <div aria-hidden="true" style={{
      width: taille, height: taille, borderRadius: '50%', flexShrink: 0,
      background: attenue ? '#E5EAEF' : T.actionFond, color: attenue ? T.encre2 : T.action,
      display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: taille >= 48 ? 17 : 14, fontWeight: 700,
    }}>
      {initiales(prenom, nom)}
    </div>
  );
}

export function Vide({ icone: Icone, texte }: { icone: LucideIcon; texte: string }) {
  return (
    <div style={{ textAlign: 'center', padding: '24px 12px', color: T.encre2 }}>
      <Icone size={28} strokeWidth={1.6} style={{ display: 'block', margin: '0 auto 8px', color: '#9DAFC0' }} aria-hidden="true" />
      <div style={{ fontSize: 13, lineHeight: 1.5 }}>{texte}</div>
    </div>
  );
}

/** Pavé de date d'une séance à venir : jour et mois. */
export function PaveDate({ iso }: { iso: string }) {
  const d = new Date(`${iso}T12:00`);
  return (
    <div aria-hidden="true" style={{ width: 44, flexShrink: 0, borderRadius: 8, background: T.actionFond, color: T.action, textAlign: 'center', padding: '4px 0' }}>
      <div style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
        {d.toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '')}
      </div>
      <div style={{ fontSize: 18, fontWeight: 800, lineHeight: 1.1 }}>{d.getDate()}</div>
    </div>
  );
}

