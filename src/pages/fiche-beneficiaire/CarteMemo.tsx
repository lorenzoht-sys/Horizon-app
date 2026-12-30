import { useState } from 'react';
import { ChevronDown, PenLine } from 'lucide-react';
import { toast } from 'sonner';
import type { Participant, Seance } from '../../types';
import type { CompteRenduSeance } from '../../types/seance';
import { DialogueMemoSeance } from '../../components/tableau-de-bord/DialogueMemoSeance';
import { formatDate, LABEL_STATUT } from '../../lib/agendaCommun';
import { memosDuBeneficiaire, noteDicteeAVoir, type MemoSeance } from '../../lib/memoSeance';
import { seancesAVenir } from '../../lib/prochaineSeance';
import { jjmm, libelleRendezVous } from '../../lib/tableauDeBord';

const VERT = '#147A64';

/**
 * Le mémo de la prochaine séance, en tête de fiche, et tous les autres mémos de la personne (30/12/2026, retour de
 * Pierre). « Préparer la séance » mène ici depuis l'accueil : le mémo n'y figurait pas.
 */
export function CarteMemo({ participant, seances, compteRendus, today, heure, modifierSeance }: {
  participant: Participant;
  /** Tout l'agenda. */
  seances: readonly Seance[];
  compteRendus: readonly CompteRenduSeance[];
  today: string;
  heure: string;
  modifierSeance: (id: string, updates: Partial<Seance>) => Promise<boolean>;
}) {
  const [enEdition, setEnEdition] = useState<Seance | null>(null);
  const [toutVoir, setToutVoir] = useState(false);

  const siennes = seances.filter(s => s.participantId === participant.id);
  // La séance en cours compte : c'est là que le mémo sert.
  const futures = seancesAVenir(siennes, today, heure, true);
  const seance = futures[0] ?? null;
  const enCours = !!seance && seance.date === today && seance.heureDebut.slice(0, 5) <= heure;
  const memo = seance ? memosDuBeneficiaire(siennes, participant.id).find(m => m.seanceId === seance.id) : undefined;
  const dictee = noteDicteeAVoir(compteRendus, seance ?? { date: '9999-12-31' }, siennes);
  const autres = memosDuBeneficiaire(siennes, participant.id, seance?.id);
  const aVenir = autres.filter(m => futures.some(s => s.id === m.seanceId)).reverse();
  const passes = autres.filter(m => !aVenir.includes(m));
  if (!seance && !dictee && autres.length === 0) return null;

  const modifier = (id: string) => setEnEdition(siennes.find(s => s.id === id) ?? null);

  return (
    <section aria-labelledby="titre-memo" className="rounded-[18px] p-4 sm:p-5" style={{ background: '#E3F4EF', border: '1px solid #C6E8DE' }}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="titre-memo" className="m-0 text-[15px] font-bold" style={{ color: 'var(--encre)' }}>
            {seance ? 'Mémo de la séance' : 'Mémos'}
          </h2>
          <p className="m-0 mt-0.5 text-[13px]" style={{ color: 'var(--encre-2)' }}>
            {seance ? `${enCours ? 'En cours' : libelleRendezVous(seance, today)} · ` : 'Aucun rendez-vous prévu · '}visible de vous seul
          </p>
        </div>
        {seance && (
          <button type="button" onClick={() => setEnEdition(seance)}
            className="flex-shrink-0 inline-flex items-center gap-1.5 h-11 px-3.5 rounded-[11px] bg-white text-[13px] font-bold hover:bg-gray-50" style={{ border: '1.5px solid #B5DDD2', color: VERT }}>
            <PenLine size={14} aria-hidden="true" /> {memo ? 'Modifier' : 'Écrire un mémo'}
          </button>
        )}
      </div>

      {(memo || dictee) && (
        <div className="mt-3 bg-white rounded-[14px] px-3.5 py-3 flex flex-col gap-2 text-sm" style={{ color: 'var(--encre)' }}>
          {memo && <TexteMemo memo={memo} />}
          {dictee && (
            <p className="m-0 whitespace-pre-line break-words"><strong style={{ color: VERT }}>Dicté le {jjmm(dictee.date)}</strong> · {dictee.texte}</p>
          )}
        </div>
      )}

      {autres.length > 0 && (
        <div className="mt-2">
          <button type="button" aria-expanded={toutVoir} aria-controls="autres-memos" onClick={() => setToutVoir(v => !v)}
            className="inline-flex items-center gap-1 h-11 text-[13px] font-bold" style={{ color: VERT }}>
            {toutVoir ? 'Masquer les autres mémos' : `Voir les autres mémos (${autres.length})`}
            <ChevronDown size={15} aria-hidden="true" className={toutVoir ? 'rotate-180' : ''} />
          </button>
          {toutVoir && (
            <div id="autres-memos" className="bg-white rounded-[14px] px-3.5 py-1 max-h-[420px] overflow-y-auto">
              <Groupe titre="À venir" memos={aVenir} onModifier={modifier} />
              <Groupe titre="Passés" memos={passes} />
            </div>
          )}
        </div>
      )}

      {enEdition && (
        <DialogueMemoSeance
          nom={`${participant.prenom} ${participant.nom}, ${formatDate(enEdition.date)}`}
          objectifInitial={enEdition.objectif ?? ''}
          noteInitiale={enEdition.notes ?? ''}
          onEnregistrer={async v => {
            const ok = await modifierSeance(enEdition.id, { objectif: v.objectif || undefined, notes: v.notes || undefined });
            if (ok) toast.success('Mémo enregistré');
            return ok;
          }}
          onAnnuler={() => setEnEdition(null)}
        />
      )}
    </section>
  );
}

function TexteMemo({ memo }: { memo: MemoSeance }) {
  return (
    <>
      {memo.objectif && <p className="m-0 break-words"><strong style={{ color: VERT }}>Objectif de la séance</strong> · {memo.objectif}</p>}
      {memo.note && <p className="m-0 whitespace-pre-line break-words"><strong style={{ color: VERT }}>Ma note</strong> · {memo.note}</p>}
    </>
  );
}

function Groupe({ titre, memos, onModifier }: { titre: string; memos: MemoSeance[]; onModifier?: (id: string) => void }) {
  if (memos.length === 0) return null;
  return (
    <>
      <h3 className="m-0 mt-2.5 text-xs font-bold" style={{ color: 'var(--encre-2)' }}>{titre}</h3>
      <ul className="list-none m-0 p-0">
        {memos.map(m => (
          <li key={m.seanceId} className="py-2.5 flex items-start justify-between gap-3 border-b border-gray-100 last:border-b-0">
            <div className="min-w-0 flex flex-col gap-1 text-sm" style={{ color: 'var(--encre)' }}>
              <span className="text-[13px] font-semibold" style={{ color: 'var(--encre-2)' }}>
                {formatDate(m.date)} · {m.heure}{m.statut !== 'planifiee' && ` · ${LABEL_STATUT[m.statut]}`}
              </span>
              <TexteMemo memo={m} />
            </div>
            {onModifier && (
              <button type="button" onClick={() => onModifier(m.seanceId)} aria-label={`Modifier le mémo du ${formatDate(m.date)}`}
                className="flex-shrink-0 w-11 h-11 -mr-2 inline-flex items-center justify-center rounded-[11px] hover:bg-[#E6F5F1]" style={{ color: VERT }}>
                <PenLine size={16} aria-hidden="true" />
              </button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
