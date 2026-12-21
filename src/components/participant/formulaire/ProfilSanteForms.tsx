import { Plus, X } from 'lucide-react';
import type { AntecedentFamilial, AntecedentMedical, PathologieActuelle } from '../../../types';
import {
  CATEGORIES_PATHOLOGIE, nettoyer, nouvelId, pathologieDepuisAntecedent, pathologiesChroniquesAReprendre,
} from '../../../lib/profilSanteActivites';
import { CLS_CELL, CLS_LABEL } from './communs';

// Retour de Pierre du 20/12/2026 : les pathologies avec lesquelles le bénéficiaire vit aujourd'hui
// étaient noyées dans les antécédents (chirurgies, fractures…), sans sévérité ni précautions.
// Elles ont leur propre rubrique ; les antécédents restent l'historique.

const SEVERITES = ['Légère', 'Modérée', 'Sévère', 'Stabilisée'];
const LIENS_FAMILIAUX = ['Père', 'Mère', 'Frère ou sœur', 'Grand-parent', 'Enfant', 'Autre'];

export function BoutonAjouter({ libelle, onClick }: { libelle: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}
      className="inline-flex items-center gap-1.5 text-primary text-sm font-medium border border-dashed border-primary/40 hover:border-primary hover:bg-primary/5 px-3 py-1.5 rounded-xl transition-colors">
      <Plus size={14} aria-hidden="true" /> {libelle}
    </button>
  );
}

export function BoutonRetirer({ libelle, onClick }: { libelle: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={libelle}
      className="text-gray-400 hover:text-red-500 p-1 flex-shrink-0">
      <X size={16} aria-hidden="true" />
    </button>
  );
}

export function ChampTexte({ label, value, onChange, placeholder, multiligne }: {
  label: string; value: string | undefined; onChange: (v: string) => void; placeholder?: string; multiligne?: boolean;
}) {
  return (
    <label className="block">
      <span className="block text-xs font-medium text-gray-600 mb-1">{label}</span>
      {multiligne
        ? <textarea rows={2} value={value ?? ''} onChange={e => onChange(e.target.value)} placeholder={placeholder} className={`${CLS_CELL} resize-y`} />
        : <input type="text" value={value ?? ''} onChange={e => onChange(e.target.value)} placeholder={placeholder} className={CLS_CELL} />}
    </label>
  );
}

export function PathologiesActuellesForm({ value, onChange, antecedents }: {
  value: PathologieActuelle[];
  onChange: (v: PathologieActuelle[]) => void;
  antecedents: AntecedentMedical[];
}) {
  const maj = (id: string, patch: Partial<PathologieActuelle>) =>
    onChange(value.map(p => (p.id === id ? nettoyer(p, patch) : p)));
  const aReprendre = pathologiesChroniquesAReprendre(antecedents, value);

  return (
    <div className="space-y-3">
      {aReprendre.length > 0 && (
        <div className="rounded-xl p-3 text-sm" style={{ background: '#F6FAFA', border: '1px solid #E2EEEE' }} data-testid="pathologies-a-reprendre">
          <p className="text-xs mb-2" style={{ color: 'var(--color-ink-2)' }}>
            Pathologies chroniques notées dans les antécédents : les reprendre ici pour préciser sévérité et précautions.
          </p>
          <div className="flex flex-wrap gap-2">
            {aReprendre.map(a => (
              <button key={a.id} type="button" onClick={() => onChange([...value, pathologieDepuisAntecedent(a)])}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-sm border border-primary/40 text-primary hover:bg-primary/5">
                <Plus size={14} aria-hidden="true" /> {a.titre?.trim() || 'Pathologie chronique'}
              </button>
            ))}
          </div>
        </div>
      )}

      {value.map((p, i) => (
        <div key={p.id} className="border border-gray-100 rounded-xl p-3.5 bg-gray-50 space-y-2.5" data-testid="pathologie-actuelle">
          <div className="flex items-start gap-2">
            <div className="grid sm:grid-cols-2 gap-2 flex-1">
              <ChampTexte label="Pathologie" value={p.nom} onChange={v => maj(p.id, { nom: v })} placeholder="Ex. : diabète de type 2" />
              <label className="block">
                <span className="block text-xs font-medium text-gray-600 mb-1">Catégorie</span>
                <select value={p.categorie ?? ''} onChange={e => maj(p.id, { categorie: e.target.value })} className={CLS_CELL}>
                  <option value="">—</option>
                  {CATEGORIES_PATHOLOGIE.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
            </div>
            <BoutonRetirer libelle={`Retirer la pathologie ${i + 1}`} onClick={() => onChange(value.filter(x => x.id !== p.id))} />
          </div>
          <div className="grid sm:grid-cols-3 gap-2">
            <ChampTexte label="Diagnostic (date ou année)" value={p.diagnostic} onChange={v => maj(p.id, { diagnostic: v })} placeholder="Ex. : 2015" />
            <ChampTexte label="Ou ancienneté" value={p.anciennete} onChange={v => maj(p.id, { anciennete: v })} placeholder="Ex. : depuis 10 ans" />
            <label className="block">
              <span className="block text-xs font-medium text-gray-600 mb-1">Sévérité</span>
              <select value={p.severite ?? ''} onChange={e => maj(p.id, { severite: e.target.value })} className={CLS_CELL}>
                <option value="">—</option>
                {SEVERITES.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
          </div>
          <div className="grid sm:grid-cols-2 gap-2">
            <ChampTexte multiligne label="Retentissement au quotidien" value={p.retentissement} onChange={v => maj(p.id, { retentissement: v })} />
            <ChampTexte multiligne label="Limitations fonctionnelles" value={p.limitations} onChange={v => maj(p.id, { limitations: v })} />
            <ChampTexte multiligne label="Précautions pendant les séances" value={p.precautions} onChange={v => maj(p.id, { precautions: v })} />
            <ChampTexte multiligne label="Observations" value={p.observations} onChange={v => maj(p.id, { observations: v })} />
          </div>
        </div>
      ))}

      <BoutonAjouter libelle="Ajouter une pathologie" onClick={() => onChange([...value, { id: nouvelId(), nom: '' }])} />
    </div>
  );
}

export function AntecedentsFamiliauxForm({ value, onChange }: {
  value: AntecedentFamilial[];
  onChange: (v: AntecedentFamilial[]) => void;
}) {
  const maj = (id: string, patch: Partial<AntecedentFamilial>) =>
    onChange(value.map(a => (a.id === id ? nettoyer(a, patch) : a)));

  return (
    <div className="space-y-2">
      {value.length > 0 && <span className={CLS_LABEL}>Pathologie, lien de parenté, précisions</span>}
      {value.map((a, i) => (
        <div key={a.id} className="flex items-start gap-2" data-testid="antecedent-familial">
          <div className="grid sm:grid-cols-[1fr_160px_1fr] gap-2 flex-1">
            <input type="text" aria-label="Pathologie" value={a.pathologie} onChange={e => maj(a.id, { pathologie: e.target.value })}
              placeholder="Ex. : infarctus" className={CLS_CELL} />
            <select aria-label="Lien de parenté" value={a.lien} onChange={e => maj(a.id, { lien: e.target.value })} className={CLS_CELL}>
              <option value="">Lien…</option>
              {LIENS_FAMILIAUX.map(l => <option key={l} value={l}>{l}</option>)}
            </select>
            <input type="text" aria-label="Précisions" value={a.precisions ?? ''} onChange={e => maj(a.id, { precisions: e.target.value })}
              placeholder="Âge de survenue, précisions…" className={CLS_CELL} />
          </div>
          <BoutonRetirer libelle={`Retirer l'antécédent familial ${i + 1}`} onClick={() => onChange(value.filter(x => x.id !== a.id))} />
        </div>
      ))}
      <BoutonAjouter libelle="Ajouter un antécédent familial" onClick={() => onChange([...value, { id: nouvelId(), pathologie: '', lien: '' }])} />
    </div>
  );
}
