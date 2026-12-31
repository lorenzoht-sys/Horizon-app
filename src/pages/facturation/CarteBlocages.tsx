import { Link } from 'react-router-dom';
import { AlertTriangle, Building2, Check, Link2, MapPin, Tag, X } from 'lucide-react';
import { Initiales, Tuile } from './Elements';
import { formaterDate } from '../../lib/facturesAValider';
import type { LigneReleve } from '../../lib/releveMois';
import { LIBELLES_MOTIF, type SeanceHorsFacture } from '../../lib/suiviSeances';
import type { SeanceAConfirmer } from '../../hooks/useReleveMois';

// Ce qui empêche de facturer juste, réglé sur place (écran unique, 2026-12-03) : une séance passée encore
// « planifiée » se confirme d'un clic ; une séance sans contrat s'y rattache ; un contrat sans tarif mène à son onglet Contrats, une adresse incomplète à la fiche.

export function CarteBlocages({ seances, horsFacture, sansTarif, sansAdresse, structuresIncompletes, nomDe, enCours, onConfirmer, onRattacher }: {
  seances: SeanceAConfirmer[];
  horsFacture: SeanceHorsFacture[];
  sansTarif: LigneReleve[];
  /** Factures que la base refuserait faute d'adresse complète. */
  sansAdresse: { id: string; participantId: string; manque: string[] }[];
  /** Structures payeuses sans adresse de facturation : leurs factures seraient refusées. */
  structuresIncompletes: { id: string; nom: string }[];
  nomDe: (participantId: string) => string;
  enCours: boolean;
  onConfirmer: (id: string, statut: 'realisee' | 'annulee') => void;
  onRattacher: (seanceId: string, contratId: string) => void;
}) {
  if (seances.length === 0 && horsFacture.length === 0 && sansTarif.length === 0 && sansAdresse.length === 0 && structuresIncompletes.length === 0) return null;
  const bouton = 'inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-xl text-[13px] font-bold disabled:opacity-50 transition-colors';
  const ligne = 'flex flex-wrap items-center gap-3 rounded-2xl bg-white border border-[#F3DFC0] px-3 sm:px-4 py-3 text-sm text-[#1A2332]';
  const nb = seances.length + horsFacture.length + sansTarif.length + sansAdresse.length + structuresIncompletes.length;
  return (
    <section aria-labelledby="blocages-titre" data-testid="blocages-mois" className="rounded-[20px] p-5 sm:p-6 flex flex-col gap-4 bg-[#FEF5E7] border border-[#F3DFC0]">
      <div className="flex items-start gap-3">
        <Tuile icone={AlertTriangle} ton="orange" surFondColore />
        <div>
          <h2 id="blocages-titre" className="m-0 font-heading text-base font-extrabold text-[#8A5300]">
            À régler avant de facturer <span className="ml-1 inline-grid place-items-center min-w-6 h-6 px-1.5 rounded-full bg-white text-xs">{nb}</span>
          </h2>
          <p className="m-0 mt-0.5 text-[13px] text-[#5A4A2E]">Sans ces réponses, la facture serait incomplète ou refusée.</p>
        </div>
      </div>
      <ul className="m-0 p-0 list-none flex flex-col gap-2">
        {seances.map(s => (
          <li key={s.id} className={ligne}>
            <Initiales nom={nomDe(s.participantId)} />
            <span className="flex-1 min-w-[180px]">
              <strong>{nomDe(s.participantId)}</strong>
              <span className="block text-[13px] text-[#5A6B7A]">
                {s.bilan ? 'Bilan' : 'Séance'} du {formaterDate(s.date)}{s.heure ? ` à ${s.heure.slice(0, 5).replace(':', ' h ')}` : ''} : a-t-elle eu lieu ?
              </span>
            </span>
            <span className="flex gap-2 w-full sm:w-auto">
              <button type="button" disabled={enCours} onClick={() => onConfirmer(s.id, 'realisee')} className={`${bouton} flex-1 sm:flex-none bg-[#147A64] text-white hover:bg-[#0F6E56]`}>
                <Check size={15} aria-hidden="true" />Réalisée</button>
              <button type="button" disabled={enCours} onClick={() => onConfirmer(s.id, 'annulee')} className={`${bouton} flex-1 sm:flex-none border border-[#7C8DA0] bg-white text-[#1A2332] hover:bg-[#F5F9FB]`}>
                <X size={15} aria-hidden="true" />Annulée</button>
            </span>
          </li>
        ))}
        {horsFacture.map(s => (
          <li key={s.seanceId} className={ligne} data-testid="seance-hors-facture">
            <Initiales nom={nomDe(s.participantId)} />
            <span className="flex-1 min-w-[180px]">
              <strong>{nomDe(s.participantId)}</strong>
              <span className="block text-[13px] text-[#5A6B7A]">Séance du {formaterDate(s.date)}. {s.dejaCeJour ? 'Le contrat a déjà une séance ce jour-là : est-ce un doublon ?' : `${LIBELLES_MOTIF[s.motif]}.`}</span>
            </span>
            {s.dejaCeJour
              ? <Link to={`/agenda-v2?date=${s.date}`} className={`${bouton} w-full sm:w-auto border border-[#7C8DA0] bg-white text-[#1A2332] hover:bg-[#F5F9FB]`}>Voir dans l'agenda</Link>
              : s.contrat
              ? <button type="button" disabled={enCours} onClick={() => onRattacher(s.seanceId, s.contrat!.id)} className={`${bouton} w-full sm:w-auto bg-[#147A64] text-white hover:bg-[#0F6E56]`}>
                  <Link2 size={15} aria-hidden="true" />Rattacher à son contrat</button>
              : <Link to={`/participant/${s.participantId}?onglet=contrats`} className={`${bouton} w-full sm:w-auto border border-[#7C8DA0] bg-white text-[#1A2332] hover:bg-[#F5F9FB]`}>Voir ses contrats</Link>}
          </li>
        ))}
        {sansTarif.map(l => (
          <li key={l.contratId} className={ligne}>
            <Initiales nom={nomDe(l.participantId)} />
            <span className="flex-1 min-w-[180px]">
              <strong>{nomDe(l.participantId)}</strong>
              <span className="block text-[13px] text-[#5A6B7A]">{l.seancesSansTarif} séance{l.seancesSansTarif > 1 ? 's' : ''} sans tarif : le montant ne peut pas être calculé.</span>
            </span>
            <Link to={`/participant/${l.participantId}?onglet=contrats`} className={`${bouton} w-full sm:w-auto bg-[#147A64] text-white hover:bg-[#0F6E56]`}>
              <Tag size={15} aria-hidden="true" />Ajouter le tarif</Link>
          </li>
        ))}
        {structuresIncompletes.map(s => (
          <li key={s.id} className={ligne} data-testid="structure-a-completer">
            <Initiales nom={s.nom} />
            <span className="flex-1 min-w-[180px]">
              <strong>{s.nom}</strong>
              <span className="block text-[13px] text-[#5A6B7A]">Son adresse de facturation manque : elle est obligatoire sur la facture.</span>
            </span>
            <Link to={`/structures/${s.id}`} className={`${bouton} w-full sm:w-auto bg-[#147A64] text-white hover:bg-[#0F6E56]`}>
              <Building2 size={15} aria-hidden="true" />Compléter sa fiche</Link>
          </li>
        ))}
        {sansAdresse.map(a => (
          <li key={a.id} className={ligne}>
            <Initiales nom={nomDe(a.participantId)} />
            <span className="flex-1 min-w-[180px]">
              <strong>{nomDe(a.participantId)}</strong>
              <span className="block text-[13px] text-[#5A6B7A]">Adresse incomplète ({a.manque.join(', ')}) : elle est obligatoire sur la facture.</span>
            </span>
            <Link to={`/participants/${a.participantId}/modifier`} className={`${bouton} w-full sm:w-auto bg-[#147A64] text-white hover:bg-[#0F6E56]`}>
              <MapPin size={15} aria-hidden="true" />Compléter l’adresse</Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
