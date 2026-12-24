import { useState } from 'react';
import { toast } from 'sonner';
import { ChevronRight, ChevronDown, FileDown, Play } from 'lucide-react';
import type { Participant, ProgrammeV2, ProgrammeSeanceV2 } from '../../types';
import { JOURS_PROGRAMME } from '../../types';
import { loadExercices } from '../../lib/bibliothequeExercices';
import { exportProgrammePDF } from '../../components/export/pdfALaDemande';
import { clePassage, passageSuivant, type EtatsDuJour } from '../../lib/seancesDuJour';
import { ListeExercices, TitreSection } from './Elements';
import type { SeanceActive } from './ModeSeance';
import { C, loadPraticien } from './communs';

// ── ÉCRAN 3 — Programme ───────────────────────────────────────────────────────
// Refait le 24/12/2026. L'accueil dit quoi faire aujourd'hui ; ici, on retrouve tout le programme, et on peut faire
// n'importe quelle séance quand on veut (rattraper le lundi un mardi). Avant, seule la séance du jour se lançait, et les
// exercices du jour étaient écrits deux fois sur la même page.

const enClair = (jours: string[]) => jours.length === 7 ? 'tous les jours' : jours.join(', ');

function CarteSeance({ prog, seance, etats, enCours, onCommencer }: {
  prog: ProgrammeV2; seance: ProgrammeSeanceV2; etats: EtatsDuJour; enCours: string | null; onCommencer: (s: SeanceActive) => void;
}) {
  const [ouvert, setOuvert] = useState(false);
  const jours = JOURS_PROGRAMME.filter(j => prog.planning.some(p => p.jour === j && p.seanceId === seance.id));
  const n = seance.exercices.length;
  const passage = passageSuivant(seance.id, etats);
  const dejaFaite = passage !== 1;
  return (
    <section style={{ background: 'white', border: `1px solid ${C.border}`, borderRadius: 18, padding: 16 }}>
      <h3 style={{ fontSize: 17, fontWeight: 700, color: C.dark, margin: 0 }}>{seance.nom}</h3>
      <div style={{ fontSize: 14, color: C.muted, marginTop: 3, lineHeight: 1.5 }}>
        {n} exercice{n > 1 ? 's' : ''} · {jours.length > 0 ? enClair(jours) : 'quand vous voulez'}
        {dejaFaite && <strong style={{ color: C.action }}> · faite aujourd’hui</strong>}
      </div>
      {seance.description && <p style={{ fontSize: 15, color: C.text, lineHeight: 1.6, margin: '10px 0 0' }}>{seance.description}</p>}
      <button type="button" onClick={() => setOuvert(o => !o)} aria-expanded={ouvert}
        style={{ width: '100%', minHeight: 48, marginTop: 8, display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'none', border: 'none', padding: 0, fontSize: 15, fontWeight: 700, color: C.action, cursor: 'pointer', fontFamily: 'inherit' }}>
        {ouvert ? 'Masquer les exercices' : 'Voir les exercices'}
        <ChevronDown aria-hidden size={20} style={{ transform: ouvert ? 'rotate(180deg)' : undefined }} />
      </button>
      {ouvert && <ListeExercices exercices={seance.exercices} />}
      {n > 0 && passage !== null && (
        <button type="button" onClick={() => onCommencer({ seance, progId: prog.id, progNom: prog.nom, passage })}
          style={{ width: '100%', minHeight: 50, marginTop: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, background: 'white', border: `2px solid ${C.action}`, borderRadius: 14, fontSize: 16, fontWeight: 700, color: C.action, cursor: 'pointer', fontFamily: 'inherit' }}>
          <Play aria-hidden size={18} /> {passage !== null && enCours === clePassage(seance.id, passage) ? 'Reprendre la séance' : dejaFaite ? 'Refaire cette séance' : 'Faire cette séance'}
        </button>
      )}
    </section>
  );
}

export function EcranProgramme({ participant, programmes, etats, enCours, seancesAutonomesCount, praticienPrenom, onCommencer }: {
  participant: Participant;
  /** Programmes en cours seulement. */
  programmes: ProgrammeV2[];
  etats: EtatsDuJour;
  /** Séance interrompue plus tôt aujourd'hui (clePassage), ou null. */
  enCours: string | null;
  seancesAutonomesCount: Record<string, number>;
  praticienPrenom: string | null;
  onCommencer: (s: SeanceActive) => void;
}) {
  const [choisi, setChoisi] = useState<string | null>(null);
  const [pdfEnCours, setPdfEnCours] = useState(false);
  const praticien = loadPraticien(praticienPrenom);

  async function telecharger(programme: ProgrammeV2) {
    setPdfEnCours(true);
    try {
      await exportProgrammePDF(
        { programme, exercices: loadExercices(), participant, settings: { prenom: praticien.nom, nom: '', email: '', telephone: '', societe: praticien.societe } },
        `programme-${participant.prenom.toLowerCase()}.pdf`
      );
    } catch (err) {
      console.error('Erreur export PDF programme:', err);
      toast.error('Impossible de générer le PDF du programme. Réessayez.');
    } finally { setPdfEnCours(false); }
  }

  if (programmes.length === 0) {
    return (
      <div style={{ textAlign: 'center', padding: '40px 20px' }}>
        <div style={{ fontSize: 18, fontWeight: 700, color: C.dark, marginBottom: 8 }}>Votre programme arrive bientôt</div>
        <div style={{ fontSize: 15, color: C.muted, lineHeight: 1.6 }}>
          Vous retrouverez ici vos exercices à faire à la maison, dès que {praticien.prenom} les aura préparés.
        </div>
      </div>
    );
  }

  // Un seul programme, le cas courant : on l'ouvre directement.
  const prog = programmes.length === 1 ? programmes[0] : programmes.find(p => p.id === choisi);

  if (!prog) {
    return (
      <div>
        <TitreSection>Mes programmes</TitreSection>
        {programmes.map(p => (
          <button key={p.id} type="button" onClick={() => setChoisi(p.id)}
            style={{ width: '100%', minHeight: 64, marginBottom: 10, padding: '14px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, background: 'white', border: `1px solid ${C.border}`, borderRadius: 18, textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit' }}>
            <span>
              <span style={{ display: 'block', fontSize: 16, fontWeight: 700, color: C.dark }}>{p.nom}</span>
              <span style={{ display: 'block', fontSize: 14, color: C.muted, marginTop: 2 }}>{p.seances.length} séance{p.seances.length > 1 ? 's' : ''}</span>
            </span>
            <ChevronRight aria-hidden size={20} color="var(--encre-2)" />
          </button>
        ))}
      </div>
    );
  }

  const nb = seancesAutonomesCount[prog.id] ?? 0;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {programmes.length > 1 && (
        <button type="button" onClick={() => setChoisi(null)} style={{ alignSelf: 'flex-start', minHeight: 44, background: 'none', border: 'none', padding: 0, fontSize: 15, fontWeight: 600, color: C.muted, cursor: 'pointer', fontFamily: 'inherit' }}>
          ← Tous mes programmes
        </button>
      )}
      <div style={{ background: C.dark, borderRadius: 18, padding: '18px 16px', color: 'white' }}>
        <h2 style={{ fontSize: 20, fontWeight: 800, margin: 0 }}>{prog.nom}</h2>
        <div style={{ fontSize: 14, color: 'rgba(255,255,255,0.75)', marginTop: 4 }}>Préparé par {praticien.prenom}</div>
        {prog.objectif && <p style={{ fontSize: 15, lineHeight: 1.5, margin: '12px 0 0' }}><strong>Objectif :</strong> {prog.objectif}</p>}
        {prog.messageMotivation && <p style={{ fontSize: 15, lineHeight: 1.5, fontStyle: 'italic', color: 'rgba(255,255,255,0.85)', margin: '10px 0 0' }}>« {prog.messageMotivation} »</p>}
        {prog.objectifSeancesAutonomes ? (
          <div style={{ marginTop: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, marginBottom: 6 }}>
              <span>Séances faites à la maison</span>
              <strong>{nb} sur {prog.objectifSeancesAutonomes}</strong>
            </div>
            <div aria-hidden style={{ height: 8, background: 'rgba(255,255,255,0.2)', borderRadius: 8, overflow: 'hidden' }}>
              <div style={{ height: '100%', width: `${Math.min(100, Math.round((nb / prog.objectifSeancesAutonomes) * 100))}%`, background: C.teal, borderRadius: 8 }} />
            </div>
          </div>
        ) : null}
      </div>

      {[...prog.seances].sort((a, b) => a.ordre - b.ordre).map(s => <CarteSeance key={s.id} prog={prog} seance={s} etats={etats} enCours={enCours} onCommencer={onCommencer} />)}

      <button type="button" onClick={() => telecharger(prog)} disabled={pdfEnCours}
        style={{ width: '100%', minHeight: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, background: 'none', border: 'none', fontSize: 15, fontWeight: 700, color: C.action, cursor: pdfEnCours ? 'not-allowed' : 'pointer', fontFamily: 'inherit' }}>
        <FileDown aria-hidden size={20} /> {pdfEnCours ? 'Préparation du PDF…' : 'Télécharger pour imprimer (PDF)'}
      </button>
    </div>
  );
}
