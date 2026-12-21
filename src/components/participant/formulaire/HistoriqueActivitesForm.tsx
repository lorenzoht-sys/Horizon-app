import { ChevronDown, ChevronUp } from 'lucide-react';
import type { ActiviteHistorique, NiveauActivite } from '../../../types';
import { deplacer } from '../../../lib/formulaireBeneficiaire';
import {
  APPRECIATIONS, CATEGORIES_ACTIVITES, activitesNonAimees, activitesPreferees, nettoyer, nouvelId,
} from '../../../lib/profilSanteActivites';
import { CLS_CELL } from './communs';
import { BoutonAjouter, BoutonRetirer, ChampTexte } from './ProfilSanteForms';

// Historique sportif unique (retour de Pierre du 20/12/2026) : « pratiquées actuellement » et
// « pratiquées avant » faisaient saisir deux fois la même activité, sans dates ni ressenti.
// Une activité = une ligne, « en cours » ou avec sa période, et ce que le bénéficiaire en pense.

const NIVEAUX: NiveauActivite[] = ['Loisir', 'Compétition', 'Professionnel'];
const LIBRE = '__libre__';

function libelle(a: ActiviteHistorique): string {
  return a.nom.trim() || a.categorie || 'Activité sans nom';
}

export function HistoriqueActivitesForm({ value, onChange, classement, onClassementChange }: {
  value: ActiviteHistorique[];
  onChange: (v: ActiviteHistorique[]) => void;
  classement: string[] | undefined;
  onClassementChange: (ids: string[]) => void;
}) {
  const maj = (id: string, patch: Partial<ActiviteHistorique>) =>
    onChange(value.map(a => (a.id === id ? nettoyer(a, patch) : a)));
  const preferees = activitesPreferees(value, classement);
  const nonAimees = activitesNonAimees(value);

  return (
    <div className="space-y-3">
      {value.map((a, i) => {
        const categorie = CATEGORIES_ACTIVITES.find(c => c.categorie === a.categorie);
        const idListe = `activites-${a.id}`;
        return (
          <div key={a.id} className="border border-gray-100 rounded-xl p-3.5 bg-gray-50 space-y-2.5" data-testid="activite-historique">
            <div className="flex items-start gap-2">
              <div className="grid sm:grid-cols-2 gap-2 flex-1">
                <label className="block">
                  <span className="block text-xs font-medium text-gray-600 mb-1">Catégorie</span>
                  <select value={a.categorie ?? LIBRE} className={CLS_CELL}
                    onChange={e => maj(a.id, { categorie: e.target.value === LIBRE ? '' : e.target.value })}>
                    {CATEGORIES_ACTIVITES.map(c => <option key={c.categorie} value={c.categorie}>{c.categorie}</option>)}
                    <option value={LIBRE}>Autre (saisie libre)</option>
                  </select>
                </label>
                <label className="block">
                  <span className="block text-xs font-medium text-gray-600 mb-1">Activité</span>
                  <input type="text" list={categorie ? idListe : undefined} value={a.nom}
                    onChange={e => maj(a.id, { nom: e.target.value })}
                    placeholder={categorie ? `Ex. : ${categorie.activites[0]}` : 'Activité'} className={CLS_CELL} />
                  {categorie && (
                    <datalist id={idListe}>
                      {categorie.activites.map(n => <option key={n} value={n} />)}
                    </datalist>
                  )}
                </label>
              </div>
              <BoutonRetirer libelle={`Retirer l'activité ${i + 1}`} onClick={() => onChange(value.filter(x => x.id !== a.id))} />
            </div>

            <div className="grid sm:grid-cols-[auto_1fr_1fr] gap-2 items-end">
              <label className="flex items-center gap-2 text-sm text-gray-700 select-none py-2 pr-2">
                <input type="checkbox" className="w-4 h-4 accent-primary" checked={a.enCours}
                  onChange={e => maj(a.id, e.target.checked ? { enCours: true, fin: '' } : { enCours: false })} />
                En cours
              </label>
              <ChampTexte label="Début" value={a.debut} onChange={v => maj(a.id, { debut: v })} placeholder="Ex. : 2018, enfance" />
              {!a.enCours
                ? <ChampTexte label="Fin" value={a.fin} onChange={v => maj(a.id, { fin: v })} placeholder="Ex. : 2022, à 45 ans" />
                : <span aria-hidden="true" />}
            </div>

            <div className="grid sm:grid-cols-2 gap-2">
              <div>
                <span id={`niveau-${a.id}`} className="block text-xs font-medium text-gray-600 mb-1">Niveau</span>
                <div className="flex gap-1.5" role="group" aria-labelledby={`niveau-${a.id}`}>
                  {NIVEAUX.map(n => (
                    <button key={n} type="button" aria-pressed={a.niveau === n}
                      onClick={() => maj(a.id, { niveau: a.niveau === n ? null : n })}
                      className={`flex-1 px-2 py-2 rounded-lg text-xs font-medium border transition-colors ${
                        a.niveau === n ? 'bg-primary text-white border-primary' : 'border-gray-200 text-gray-600 bg-white hover:border-gray-300'
                      }`}>
                      {n}
                    </button>
                  ))}
                </div>
              </div>
              <ChampTexte label="Fréquence" value={a.frequence} onChange={v => maj(a.id, { frequence: v })} placeholder="Ex. : 2 fois par semaine" />
            </div>

            <div>
              <span id={`appreciation-${a.id}`} className="block text-xs font-medium text-gray-600 mb-1">Appréciation</span>
              <div className="flex flex-wrap gap-1.5" role="group" aria-labelledby={`appreciation-${a.id}`}>
                {APPRECIATIONS.map(ap => (
                  <button key={ap.valeur} type="button" aria-pressed={a.appreciation === ap.valeur}
                    onClick={() => maj(a.id, { appreciation: a.appreciation === ap.valeur ? undefined : ap.valeur })}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                      a.appreciation === ap.valeur ? 'bg-primary text-white border-primary' : 'border-gray-200 text-gray-600 bg-white hover:border-gray-300'
                    }`}>
                    {ap.libelle}
                  </button>
                ))}
              </div>
            </div>

            <ChampTexte multiligne label="Observations" value={a.observations} onChange={v => maj(a.id, { observations: v })} />
          </div>
        );
      })}

      <BoutonAjouter libelle="Ajouter une activité"
        onClick={() => onChange([...value, { id: nouvelId(), categorie: CATEGORIES_ACTIVITES[0].categorie, nom: '', enCours: true }])} />

      {preferees.length >= 2 && (
        <div className="rounded-xl p-3" style={{ background: '#F6FAFA', border: '1px solid #E2EEEE' }} data-testid="classement-preferences">
          <div className="text-xs font-semibold mb-0.5" style={{ color: 'var(--color-ink)' }}>Activités préférées</div>
          <p className="text-xs mb-2" style={{ color: 'var(--color-ink-2)' }}>Utilisez les flèches pour placer en premier celle que le bénéficiaire préfère.</p>
          <ol className="space-y-1.5">
            {preferees.map((a, i) => (
              <li key={a.id} className="flex items-center gap-2 bg-white rounded-lg px-2.5 py-1.5" style={{ border: '1px solid #E2EEEE' }}>
                <span className="w-5 text-xs font-bold text-center" style={{ color: 'var(--color-ink-2)' }}>{i + 1}</span>
                <span className="flex-1 text-sm" style={{ color: 'var(--color-ink)' }}>{libelle(a)}</span>
                <button type="button" aria-label={`Monter ${libelle(a)}`} disabled={i === 0}
                  onClick={() => onClassementChange(deplacer(preferees, i, -1).map(x => x.id))}
                  className="p-1 rounded text-gray-500 hover:text-primary hover:bg-gray-50 disabled:opacity-30 disabled:hover:bg-transparent">
                  <ChevronUp size={16} />
                </button>
                <button type="button" aria-label={`Descendre ${libelle(a)}`} disabled={i === preferees.length - 1}
                  onClick={() => onClassementChange(deplacer(preferees, i, 1).map(x => x.id))}
                  className="p-1 rounded text-gray-500 hover:text-primary hover:bg-gray-50 disabled:opacity-30 disabled:hover:bg-transparent">
                  <ChevronDown size={16} />
                </button>
              </li>
            ))}
          </ol>
        </div>
      )}
      {nonAimees.length > 0 && (
        <p className="text-xs" style={{ color: 'var(--color-ink-2)' }}>
          N'aime pas : {nonAimees.map(libelle).join(', ')}.
        </p>
      )}
    </div>
  );
}
