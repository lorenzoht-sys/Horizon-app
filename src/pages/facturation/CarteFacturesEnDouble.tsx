import { Link } from 'react-router-dom';
import { Files, Merge } from 'lucide-react';
import { Initiales, Tuile } from './Elements';
import { formaterEuro } from '../../lib/facturesAValider';
import { montantLigne } from '../../lib/releveMois';
import type { FacturesEnDouble } from '../../lib/facturesEnDouble';

// Deux contrats le même mois : un choix, pas un blocage (deux prestations différentes, c'est normal).
export function CarteFacturesEnDouble({ doubles, ouvertLe, nomDe, enCours, onRegrouper }: {
  doubles: FacturesEnDouble[];
  /** Mois pas encore fini : le jour où l'on pourra regrouper. Avant, une séance à venir recréerait la seconde facture. */
  ouvertLe: string | null;
  nomDe: (participantId: string) => string;
  enCours: boolean;
  onRegrouper: (d: FacturesEnDouble) => void;
}) {
  if (doubles.length === 0) return null;
  const bouton = 'inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-xl text-[13px] font-bold disabled:opacity-50 transition-colors';
  return (
    <section aria-labelledby="doubles-titre" data-testid="factures-en-double" className="rounded-[20px] p-5 sm:p-6 flex flex-col gap-4 bg-[#FFF8EC] border border-[#F3DFC0]">
      <div className="flex items-start gap-3">
        <Tuile icone={Files} ton="orange" />
        <div>
          <h2 id="doubles-titre" className="m-0 font-heading text-base font-extrabold text-[#8A5300]">Plusieurs factures pour la même personne</h2>
          <p className="m-0 mt-0.5 text-[13px] text-[#5A4A2E]">Deux contrats le même mois donnent deux factures. {ouvertLe
            ? `Vous pourrez les réunir en une seule à partir du ${ouvertLe}, une fois le mois fini. Rien à faire d’ici là.`
            : 'Réunissez-les en une seule : toutes les séances sont gardées. Si c’est voulu, ne changez rien.'}</p>
        </div>
      </div>
      <ul className="m-0 p-0 list-none flex flex-col gap-2">
        {doubles.map(d => (
          <li key={d.participantId} className="flex flex-wrap items-center gap-3 rounded-2xl bg-white border border-[#F3DFC0] px-3 sm:px-4 py-3 text-sm text-[#1A2332]">
            <Initiales nom={nomDe(d.participantId)} />
            <span className="flex-1 min-w-[180px]">
              <strong>{nomDe(d.participantId)}</strong>
              <span className="block text-[13px] text-[#5A6B7A]">{d.lignes.length} factures : {d.lignes.map(l => formaterEuro(montantLigne(l))).join(' et ')}</span>
            </span>
            <span className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
              {!ouvertLe && <button type="button" disabled={enCours} onClick={() => onRegrouper(d)} className={`${bouton} bg-[#147A64] text-white hover:bg-[#0F6E56]`}>
                <Merge size={15} aria-hidden="true" />Regrouper en une facture</button>}
              <Link to={`/participant/${d.participantId}?onglet=contrats`} className={`${bouton} border border-[#7C8DA0] bg-white text-[#1A2332] hover:bg-[#F5F9FB]`}>Voir ses contrats</Link>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
