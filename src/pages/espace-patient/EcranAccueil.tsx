import { useState, useEffect } from 'react';
import type { Participant, Seance, Bilan, ProgrammeV2 } from '../../types';
import { prochainsCours, jourLocal, type CoursPatientRecord, type ReponseAnnonceeCours } from '../../lib/coursPatient';
import { BannierePWA } from './BannierePWA';
import { BoutonSignalementAbsence, CarteAutresCoursAVenir, CarteProchainCours } from './CartesCours';
import { MaSemaine, TitreSection } from './Elements';
import type { SeanceActive } from './ModeSeance';
import { SeanceDuJour } from './SeanceDuJour';
import { SectionRappels } from './SectionRappels';
import { cartesDuJour, clePassage, type EtatsDuJour } from '../../lib/seancesDuJour';
import { jourDe, prochainJour, semainePatient } from '../../lib/semainePatient';
import { seancesAVenir } from '../../lib/prochaineSeance';
import { heureActuelle } from '../../lib/dates';
import { dateCivileParis } from '../../lib/tarifsContrats';
import { C, fmt, fmtHeure, loadPraticien, type SeancePatientRecord } from './communs';

// ── Cours collectifs (lecture seule) ──────────────────────────────────────────
// Les données arrivent de /api/patient/me, déjà filtrées côté serveur : jamais de note du
// praticien, jamais de facturation, et une présence SEULEMENT sur un cours réalisé.

// L'heure change pendant que la page est ouverte : à l'heure du cours, les boutons doivent
// disparaître sans que le bénéficiaire ait à recharger. (Le serveur refuse de toute façon.)
function useMaintenant(pasMs: number = 30_000): number {
  const [maintenant, setMaintenant] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setMaintenant(Date.now()), pasMs);
    return () => clearInterval(id);
  }, [pasMs]);
  return maintenant;
}

// ── ÉCRAN 1 — Accueil ─────────────────────────────────────────────────────────

export function EcranAccueil({
  participant, praticienPrenom, seances, coursCollectifs, onAnnonce, onSignalementAbsence, bilans, programmes, historique, etats, enCours, token, onCommencer, onNonFaite,
}: {
  participant: Participant;
  praticienPrenom: string | null;
  seances: Seance[];
  coursCollectifs: CoursPatientRecord[];
  /** Met à jour la réponse annoncée d'un cours (null : retour en arrière après un échec d'enregistrement). */
  onAnnonce: (coursId: string, reponse: ReponseAnnonceeCours | null) => void;
  /** Met à jour absenceSignaleeLe d'une séance (null : retour en arrière après un échec). */
  onSignalementAbsence: (seanceId: string, valeur: string | null) => void;
  bilans: Bilan[];
  /** Programmes en cours et visibles par le bénéficiaire. */
  programmes: ProgrammeV2[];
  historique: SeancePatientRecord[];
  etats: EtatsDuJour;
  /** Séance interrompue plus tôt aujourd'hui (clePassage), ou null. */
  enCours: string | null;
  token: string;
  onCommencer: (s: SeanceActive) => void;
  onNonFaite: (s: Omit<SeanceActive, 'progNom'>) => void;
}) {
  const praticien = loadPraticien(praticienPrenom);
  const today = dateCivileParis(new Date());

  const maintenant = useMaintenant();

  // Une séance commencée reste affichée jusqu'à sa fin : la personne attend peut-être encore à sa porte.
  const prochaine = seancesAVenir(seances, today, heureActuelle(new Date(maintenant)), true)[0] ?? null;

  const sortedBilans = [...bilans].sort((a, b) => a.date.localeCompare(b.date));
  const dernierBilan = sortedBilans[sortedBilans.length - 1] ?? null;

  // Dans l'ordre du planning ; une séance prévue deux fois y est deux fois.
  const jour = jourDe(today);
  const cartes = cartesDuJour(
    programmes.flatMap(prog => prog.planning.filter(p => p.jour === jour)
      .flatMap(p => prog.seances.find(s => s.id === p.seanceId) ?? [])
      .map(s => ({ ...s, progNom: prog.nom, progId: prog.id }))),
    etats,
  );
  const joursPrevus = new Set(programmes.flatMap(p => p.planning.map(pl => pl.jour)));
  const suivant = prochainJour(joursPrevus, jour);
  const faiteEnPlus = cartes.length === 0 && Object.values(etats).includes('faite');

  // Message personnalisé = messageClient du dernier bilan
  const messagePraticien = dernierBilan?.messageClient;
  // Repli sur l'ancienne cle : une ligne pas encore migree ne porte que
  // `messagePierre`, et la lire comme absente l'afficherait par defaut.
  const messageAutorise =
    participant.visibiliteBeneficiaire?.messagePraticien
    ?? participant.visibiliteBeneficiaire?.messagePierre
    ?? true;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>

      <div style={{ padding: '4px 2px 0' }}>
        <h1 style={{ fontSize: 26, fontWeight: 800, color: C.dark, margin: 0 }}>Bonjour {participant.prenom}</h1>
        <div style={{ fontSize: 15, color: C.muted, marginTop: 2 }}>
          {fmt(today).replace(/^./, l => l.toUpperCase())} · suivi par {praticien.nom}
        </div>
      </div>

      {/* Ce qu'il y a à faire aujourd'hui, en premier : c'est pour cela qu'on ouvre l'application (24/12/2026). */}
      {programmes.length > 0 && (
        <section>
          <TitreSection>{cartes.length > 1 ? 'Mes séances du jour' : 'Ma séance du jour'}</TitreSection>
          {cartes.length === 0 ? (
            <div style={{ background: 'white', border: `1px solid ${C.border}`, borderRadius: 18, padding: 16, fontSize: 16, color: C.dark, lineHeight: 1.5 }}>
              <strong>{faiteEnPlus ? 'Séance faite aujourd’hui, bravo !' : 'Pas de séance prévue aujourd’hui.'}</strong>
              <div style={{ fontSize: 15, color: C.muted, marginTop: 2 }}>
                {suivant ? `Prochaine séance : ${suivant}.` : 'Vous choisissez vos jours : vos séances sont dans « Programme ».'}
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {cartes.map(c => (
                <SeanceDuJour key={clePassage(c.seance.id, c.passage)} carte={c}
                  aReprendre={enCours === clePassage(c.seance.id, c.refaire ?? c.passage)}
                  plusTard={c.passage > 1 && c.etat === null && etats[clePassage(c.seance.id, c.passage - 1)] === undefined}
                  token={token} montrerProgramme={programmes.length > 1}
                  onCommencer={passage => onCommencer({ seance: c.seance, progId: c.seance.progId, progNom: c.seance.progNom, passage })}
                  onNonFaite={() => onNonFaite({ seance: c.seance, progId: c.seance.progId, passage: c.passage })} />
              ))}
            </div>
          )}
        </section>
      )}

      {/* Prochain RDV */}
      {prochaine && (
        <div style={{
          background: C.dark, borderRadius: 18, padding: '18px 16px',
        }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: C.teal, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 10 }}>
            Votre prochain rendez-vous
          </div>
          <div style={{ fontSize: 18, fontWeight: 700, color: 'white', textTransform: 'capitalize', marginBottom: 4 }}>
            {fmt(prochaine.date)}
          </div>
          <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.5)' }}>
            {fmtHeure(prochaine.heureDebut)} · {prochaine.dureeMinutes} min avec {praticien.nom}
          </div>
          <BoutonSignalementAbsence seance={prochaine} token={token} maintenantMs={maintenant} praticienPrenom={praticienPrenom} onSignalement={onSignalementAbsence} />
        </div>
      )}

      {/* Prochain cours collectif */}
      {(() => {
        // Les 4 prochains cours : le premier en grand, les suivants dans une carte à part.
        const [prochain, ...autres] = prochainsCours(coursCollectifs, jourLocal());
        return (
          <>
            {prochain && <CarteProchainCours cours={prochain} token={token} maintenantMs={maintenant} onReponse={onAnnonce} />}
            {autres.length > 0 && <CarteAutresCoursAVenir cours={autres} token={token} maintenantMs={maintenant} onReponse={onAnnonce} />}
          </>
        );
      })()}

      {/* Message du praticien */}
      {messagePraticien && messageAutorise && (
        <div style={{
          background: 'rgba(43,191,191,0.08)',
          border: '1px solid rgba(43,191,191,0.25)',
          borderRadius: 18, padding: '16px',
        }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: C.teal, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 8 }}>
            Message de {praticien.prenom}
          </div>
          <div style={{ fontSize: 14, color: C.text, lineHeight: 1.7, fontStyle: 'italic' }}>
            « {messagePraticien} »
          </div>
        </div>
      )}

      {(joursPrevus.size > 0 || historique.length > 0) && <MaSemaine jours={semainePatient(joursPrevus, historique, today)} />}

      {/* État vide */}
      {programmes.length === 0 && bilans.length === 0 && !prochaine && coursCollectifs.length === 0 && (
        <div style={{
          textAlign: 'center', padding: '40px 20px',
          background: 'white', borderRadius: 18, border: `1px solid ${C.border}`,
        }}>
          <div style={{ fontSize: 44, marginBottom: 12 }}>🌱</div>
          <div style={{ fontSize: 16, fontWeight: 700, color: C.dark, marginBottom: 6 }}>C'est parti !</div>
          <div style={{ fontSize: 14, color: C.muted, lineHeight: 1.6 }}>
            Vos séances et progrès apparaîtront ici<br />au fur et à mesure du suivi.
          </div>
        </div>
      )}

      <BannierePWA />
      <SectionRappels token={token} />
    </div>
  );
}
