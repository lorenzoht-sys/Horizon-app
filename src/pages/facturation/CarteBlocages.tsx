import { Link } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { formaterDate } from '../../lib/facturesAValider';
import type { LigneReleve } from '../../lib/releveMois';
import type { SeanceAConfirmer } from '../../hooks/useReleveMois';

// Ce qui empêche de facturer juste, réglé sur place (écran unique, 2026-12-03) : une séance passée encore
// « planifiée » se confirme d'un clic ; un contrat sans tarif mène à son onglet Contrats.

export function CarteBlocages({ seances, sansTarif, nomDe, enCours, onConfirmer }: {
  seances: SeanceAConfirmer[];
  sansTarif: LigneReleve[];
  nomDe: (participantId: string) => string;
  enCours: boolean;
  onConfirmer: (id: string, statut: 'realisee' | 'annulee') => void;
}) {
  if (seances.length === 0 && sansTarif.length === 0) return null;
  const bouton = 'h-10 px-3 rounded-xl text-[13px] font-bold disabled:opacity-50';
  return (
    <section aria-labelledby="blocages-titre" className="rounded-[20px] bg-[#FEF5E7] px-5 py-4 flex flex-col gap-2" data-testid="blocages-mois">
      <h2 id="blocages-titre" className="m-0 inline-flex items-center gap-2 text-sm font-extrabold text-[#8A5300]">
        <AlertTriangle size={16} aria-hidden="true" />À régler avant de facturer
      </h2>
      <ul className="m-0 p-0 list-none flex flex-col gap-2">
        {seances.map(s => (
          <li key={s.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-white px-3 py-2 text-[13px] text-dark">
            <span className="flex-1 min-w-[200px]">
              <strong>{nomDe(s.participantId)}</strong> · {s.bilan ? 'bilan' : 'séance'} du {formaterDate(s.date)}{s.heure ? ` à ${s.heure.slice(0, 5).replace(':', ' h ')}` : ''} : a-t-elle eu lieu ?
            </span>
            <button type="button" disabled={enCours} onClick={() => onConfirmer(s.id, 'realisee')} className={`${bouton} bg-[#147A64] text-white`}>Réalisée</button>
            <button type="button" disabled={enCours} onClick={() => onConfirmer(s.id, 'annulee')} className={`${bouton} border border-[#7C8DA0] bg-white text-dark`}>Annulée</button>
          </li>
        ))}
        {sansTarif.map(l => (
          <li key={l.contratId} className="flex flex-wrap items-center gap-2 rounded-xl bg-white px-3 py-2 text-[13px] text-dark">
            <span className="flex-1 min-w-[200px]"><strong>{nomDe(l.participantId)}</strong> · {l.seancesSansTarif} séance{l.seancesSansTarif > 1 ? 's' : ''} sans tarif</span>
            <Link to={`/participant/${l.participantId}?onglet=contrats`} className={`${bouton} inline-flex items-center bg-[#147A64] text-white`}>Ajouter le tarif</Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
