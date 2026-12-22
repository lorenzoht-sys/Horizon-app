import { Check, ArrowRight } from 'lucide-react';
import type { EtapeDebut, etapesDebutSuivi } from '../../lib/etapesDebutSuivi';

const ETAPES: Record<EtapeDebut, { titre: string; detail: string; bouton: string }> = {
  bilan: { titre: 'Bilan initial', detail: 'Le point de départ : c’est à lui que les progrès seront comparés.', bouton: 'Commencer le bilan' },
  contrat: { titre: 'Contrat et séances', detail: 'Jours, heures et tarif : les séances se placent seules dans l’agenda.', bouton: 'Créer le contrat' },
  programme: { titre: 'Programme', detail: 'Les exercices à faire entre les séances, avec ou sans modèle.', bouton: 'Créer un programme' },
};

/** Les trois étapes d'un nouveau suivi, en tête de fiche. Une seule est proposée à la fois ; les autres boutons restent. */
export function CarteDebutSuivi({ debut, prenom, onEtape }: {
  debut: NonNullable<ReturnType<typeof etapesDebutSuivi>>;
  prenom: string;
  onEtape: (etape: EtapeDebut) => void;
}) {
  const prochaine = ETAPES[debut.prochaine];
  return (
    <section aria-labelledby="debut-suivi" className="carte-fiche bg-white rounded-[18px] p-4 sm:p-5 shadow-sm" style={{ border: '1px solid #B5DDD2' }}>
      <h2 id="debut-suivi" className="m-0 text-[15px] font-bold" style={{ color: 'var(--encre)' }}>Débuter le suivi avec {prenom}</h2>
      <ol className="list-none m-0 mt-3 p-0 flex flex-wrap gap-x-4 gap-y-2">
        {debut.etapes.map((e, i) => {
          const suivante = e.id === debut.prochaine;
          return (
            <li key={e.id} aria-current={suivante ? 'step' : undefined} className="inline-flex items-center gap-2 text-[13px]"
              style={{ color: suivante || e.faite ? 'var(--encre)' : 'var(--encre-2)', fontWeight: suivante ? 700 : 500 }}>
              <span aria-hidden="true" className="w-6 h-6 rounded-full inline-flex items-center justify-center text-xs font-bold flex-shrink-0"
                style={e.faite || suivante ? { background: '#147A64', color: 'white' } : { background: '#EEF3F5', color: 'var(--encre-2)' }}>
                {e.faite ? <Check size={14} strokeWidth={3} /> : i + 1}
              </span>
              {ETAPES[e.id].titre}{e.faite && <span className="sr-only"> : fait</span>}
            </li>
          );
        })}
      </ol>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p className="m-0 text-[13px] flex-1 basis-56" style={{ color: 'var(--encre-2)' }}>{prochaine.detail}</p>
        <button type="button" data-testid="debut-suivi" onClick={() => onEtape(debut.prochaine)}
          className="h-11 px-5 rounded-xl text-sm font-bold text-white inline-flex items-center gap-2" style={{ background: '#147A64' }}>
          {prochaine.bouton} <ArrowRight size={16} aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
