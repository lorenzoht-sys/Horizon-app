import { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { fetchStructureData } from '../lib/structureApi';
import { dbToParticipant, dbToBilan, dbToSeance, dbToProgramme } from '../lib/mappers';
import { useDevice } from '../hooks/useDevice';
import type { Participant, Seance, SuiviBilans } from '../types';
import { libelleAge } from '../lib/age';
import { dateCivileParis } from '../lib/tarifsContrats';
import type { ContexteBilan } from '../lib/tableauDeBord';
import {
  DOMAINES_LABELS, type DomaineKey, scoresParDomaine, scoreGlobal, bilansReperes, tendanceBilans,
  contexteBilanPortail, statutBeneficiaire, bilanEstAFaire, libelleProchainBilan,
  entreesSuivi, tauxPresence, seancesRealiseesDuMois, resumeMois, jourLocal,
  type CoursPortail, type PresencePortail, type ReglageBilansPortail, type EtatSuivi,
} from '../lib/portailStructure';

type Praticien = { prenom: string; nom: string; titre?: string | null; email?: string | null; telephone?: string | null };

// ── Helpers ───────────────────────────────────────────────────────────────────

const MOIS_COURTS = ['Jan','Fév','Mar','Avr','Mai','Juin','Juil','Août','Sep','Oct','Nov','Déc'];
const MOIS_LONGS  = ['Janvier','Février','Mars','Avril','Mai','Juin','Juillet','Août','Septembre','Octobre','Novembre','Décembre'];

function fmtCourt(iso: string) {
  return new Date(iso + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
}
function fmtLong(iso: string) {
  return new Date(iso + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
}
function fmtMois(m: number, y: number) { return `${MOIS_LONGS[m - 1]} ${y}`; }
/** Les `n` derniers mois (AAAA-MM), du plus récent au plus ancien, à partir d'un mois AAAA-MM. */
function moisPrecedents(mois: string, n: number): string[] {
  const [a, m] = mois.split('-').map(Number);
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(a, m - 1 - i, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
}
const LABELS_DOCUMENTS: Record<string, string> = {
  compte_rendu_medecin: 'Compte-rendu médecin',
  compte_rendu_famille: 'Compte-rendu famille',
};

function telechargerDocument(d: any, nomPatient: string) {
  const blob = new Blob([d.contenu ?? ''], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${(LABELS_DOCUMENTS[d.type_document] ?? 'document').replace(/ /g, '-')}-${nomPatient}-${d.date_document}.txt`;
  a.click();
  URL.revokeObjectURL(url);
}

// Scores, statut, rappel de bilan et présences : src/lib/portailStructure.ts (testé). Le portail
// n'affiche jamais les scores bruts des tests, seulement un indicateur 0-100 par domaine.

const ICONES_SUIVI: Record<EtatSuivi, string> = { present: '✅', absent: '❌', excuse: '⚠️', annule: '⚠️', prevu: '🗓' };

// ── Composant Vue détail patient (progression, programme, séances) ───────────

function Barre({ valeur }: { valeur: number }) {
  return (
    <div style={{ flex: 1, height: 8, background: '#EEF5F5', borderRadius: 8, overflow: 'hidden' }}>
      <div style={{ width: `${valeur}%`, height: '100%', background: 'var(--color-teal)', borderRadius: 8 }} />
    </div>
  );
}

interface DonneesSuivi {
  seances: Seance[];
  cours: CoursPortail[];
  presences: PresencePortail[];
  aujourdhui: string;
}

function VueProgressPatient({ p, contexte, donnees }: { p: Participant; contexte: ContexteBilan; donnees: DonneesSuivi }) {
  const C = { dark: 'var(--color-ink)', border: '#E0EEEE', muted: '#8FA8A8' };
  const { aujourdhui } = donnees;

  const { initial: ini, dernier: act } = bilansReperes(p.bilans);
  const scoreIni = ini ? scoreGlobal(ini) : null;
  const scoreAct = act ? scoreGlobal(act) : null;
  const prochainBilan = libelleProchainBilan(p.bilans, aujourdhui, contexte);

  const ameliores: string[] = [];
  const vigilance: string[] = [];
  const tendance = ini && act ? tendanceBilans(ini, act) : null;
  if (ini && act) {
    const dIni = scoresParDomaine(ini);
    const dAct = scoresParDomaine(act);
    (Object.keys(DOMAINES_LABELS) as DomaineKey[]).forEach(k => {
      if (dIni[k] != null && dAct[k] != null) {
        const delta = dAct[k]! - dIni[k]!;
        if (delta >= 5) ameliores.push(DOMAINES_LABELS[k]);
        else if (delta <= -5) vigilance.push(DOMAINES_LABELS[k]);
      }
    });
  }
  // Bilan initial seul : c'est le point de départ, affiché comme tel, domaine par domaine. Aucune
  // progression ni tendance tant qu'un second bilan ne permet pas de comparer (retour de Pierre, 02/12).
  const domainesInitiaux = ini && !act ? scoresParDomaine(ini) : {};

  const programmeActif = p.programmes?.filter(pr => pr.actif).sort((a, b) => b.dateCreation.localeCompare(a.dateCreation))[0] ?? null;

  // Séances individuelles ET cours collectifs (audit du 02/12/2026 : seuls les premiers comptaient).
  const entrees = entreesSuivi(p.id, donnees.seances, donnees.cours, donnees.presences);

  // Suivi des séances : 2 dernières semaines, du lundi au dimanche
  const JOURS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
  const aujourdHui = new Date(`${aujourdhui}T12:00`);
  const decalage = (aujourdHui.getDay() + 6) % 7; // 0 = lundi
  const lundiCourant = new Date(aujourdHui); lundiCourant.setDate(aujourdHui.getDate() - decalage);
  const semaines = [0, 1].map(i => {
    const lundi = new Date(lundiCourant); lundi.setDate(lundiCourant.getDate() - i * 7);
    const jours = Array.from({ length: 7 }, (_, j) => {
      const jour = new Date(lundi); jour.setDate(lundi.getDate() + j);
      const iso = jourLocal(jour);
      const duJour = entrees.filter(e => e.date === iso);
      // Un jour avec une présence s'affiche comme tel, même si un autre rendez-vous a sauté.
      return duJour.find(e => e.etat === 'present') ?? duJour.find(e => e.etat !== 'prevu') ?? duJour[0] ?? null;
    });
    return { label: i === 0 ? 'Semaine en cours' : 'Sem. précédente', jours };
  });

  const moisCourant = aujourdhui.slice(0, 7);
  const entreesMois = entrees.filter(e => e.date.startsWith(moisCourant));
  const presencesMois = entreesMois.filter(e => e.etat === 'present').length;
  const tauxPresenceMois = tauxPresence(entreesMois);

  return (
    <div style={{ fontFamily: "var(--font-sans)" }}>

      {/* Progression globale */}
      <div style={{ background: 'white', borderRadius: 16, border: `1px solid ${C.border}`, padding: 16, marginBottom: 14 }}>
        <div style={{ fontSize: 11, fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 12 }}>
          {act ? 'Progression globale' : 'Bilan initial'}
        </div>
        {ini && act && scoreIni != null && scoreAct != null ? (
          <>
            <div style={{ fontSize: 13, fontWeight: 700, color: C.dark, marginBottom: 10 }}>Score global de forme</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
              <span style={{ fontSize: 12, color: C.muted, width: 92, flexShrink: 0 }}>Bilan initial</span>
              <Barre valeur={scoreIni} />
              <span style={{ fontSize: 13, fontWeight: 700, color: C.dark, width: 56, textAlign: 'right', flexShrink: 0 }}>{scoreIni}/100</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
              <span style={{ fontSize: 12, color: C.muted, width: 92, flexShrink: 0 }}>Dernier bilan</span>
              <Barre valeur={scoreAct} />
              <span style={{ fontSize: 13, fontWeight: 700, color: C.dark, width: 90, textAlign: 'right', flexShrink: 0 }}>
                {scoreAct}/100{scoreAct !== scoreIni && ` ${scoreAct > scoreIni ? '+' : ''}${scoreAct - scoreIni} pts`}
              </span>
            </div>
            {tendance && (
              <div style={{ fontSize: 13, color: C.dark, marginBottom: 6 }}>
                Tendance générale : <span style={{ color: tendance.color, fontWeight: 700 }}>{tendance.emoji} {tendance.label}</span>
              </div>
            )}
            {ameliores.length > 0 && (
              <div style={{ fontSize: 13, color: C.dark, marginBottom: 4 }}>Domaines en amélioration : <strong>{ameliores.join(' · ')}</strong></div>
            )}
            {vigilance.length > 0 && (
              <div style={{ fontSize: 13, color: C.dark }}>Points de vigilance : <strong>{vigilance.join(' · ')}</strong></div>
            )}
          </>
        ) : ini && !act ? (
          <>
            <div style={{ fontSize: 13, color: C.dark, marginBottom: 10 }}>
              Réalisé le {fmtLong(ini.date)}. C'est le point de départ de l'accompagnement.
            </div>
            {scoreIni != null && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                <span style={{ fontSize: 12, color: C.muted, width: 92, flexShrink: 0 }}>Forme au départ</span>
                <Barre valeur={scoreIni} />
                <span style={{ fontSize: 13, fontWeight: 700, color: C.dark, width: 56, textAlign: 'right', flexShrink: 0 }}>{scoreIni}/100</span>
              </div>
            )}
            {(Object.keys(DOMAINES_LABELS) as DomaineKey[]).filter(k => domainesInitiaux[k] != null).map(k => (
              <div key={k} style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
                <span style={{ fontSize: 12, color: C.muted, width: 92, flexShrink: 0 }}>{DOMAINES_LABELS[k]}</span>
                <Barre valeur={domainesInitiaux[k]!} />
                <span style={{ fontSize: 12, color: C.dark, width: 56, textAlign: 'right', flexShrink: 0 }}>{domainesInitiaux[k]}/100</span>
              </div>
            ))}
            <div style={{ fontSize: 12, color: C.muted, marginTop: 8, lineHeight: 1.5 }}>
              La progression sera mesurée au prochain bilan, par comparaison avec celui-ci.
            </div>
          </>
        ) : (
          <div style={{ fontSize: 13, color: C.muted, lineHeight: 1.6 }}>
            Aucun bilan réalisé pour ce bénéficiaire.<br />
            Le premier bilan permettra de mesurer les capacités de départ et de définir les objectifs.
          </div>
        )}
        {prochainBilan && (
          <div style={{ fontSize: 12, color: C.muted, marginTop: 10, paddingTop: 10, borderTop: `1px solid ${C.border}` }}>🗓 {prochainBilan}</div>
        )}
      </div>

      {/* Programme en cours */}
      <div style={{ background: 'white', borderRadius: 16, border: `1px solid ${C.border}`, padding: 16, marginBottom: 14 }}>
        <div style={{ fontSize: 11, fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 8 }}>
          Programme en cours
        </div>
        {programmeActif ? (
          <>
            <div style={{ fontSize: 15, fontWeight: 700, color: C.dark, marginBottom: 6 }}>🏋️ {programmeActif.titre}</div>
            {programmeActif.objectif && <div style={{ fontSize: 13, color: C.dark, marginBottom: 4 }}>🎯 Objectif : {programmeActif.objectif}</div>}
            <div style={{ fontSize: 12, color: C.muted }}>Mis à jour le {fmtCourt(programmeActif.dateCreation)}</div>
          </>
        ) : (
          <div style={{ fontSize: 13, color: C.muted }}>Aucun programme en cours pour ce bénéficiaire.</div>
        )}
      </div>

      {/* Suivi des séances */}
      <div style={{ background: 'white', borderRadius: 16, border: `1px solid ${C.border}`, padding: 16 }}>
        <div style={{ fontSize: 11, fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 12 }}>
          Suivi des séances (2 dernières semaines)
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '110px repeat(7, 1fr)', gap: 6, fontSize: 11, color: C.muted, marginBottom: 6 }}>
          <span />
          {JOURS.map(j => <span key={j} style={{ textAlign: 'center' }}>{j}</span>)}
        </div>
        {semaines.map(sem => (
          <div key={sem.label} style={{ display: 'grid', gridTemplateColumns: '110px repeat(7, 1fr)', gap: 6, alignItems: 'center', marginBottom: 6 }}>
            <span style={{ fontSize: 11, color: C.muted }}>{sem.label}</span>
            {sem.jours.map((e, i) => (
              <span key={i} style={{ textAlign: 'center', fontSize: 15 }}>{e ? ICONES_SUIVI[e.etat] : '○'}</span>
            ))}
          </div>
        ))}
        <div style={{ fontSize: 11, color: C.muted, marginTop: 6 }}>✅ présent · ❌ absent · ⚠️ excusé ou annulé · 🗓 prévu</div>
        <div style={{ fontSize: 12, color: C.muted, marginTop: 10, paddingTop: 10, borderTop: `1px solid ${C.border}` }}>
          Total {MOIS_LONGS[Number(moisCourant.slice(5, 7)) - 1]} : {presencesMois} séance{presencesMois !== 1 ? 's' : ''} suivie{presencesMois !== 1 ? 's' : ''}
          {tauxPresenceMois != null && ` · Taux de présence : ${tauxPresenceMois}%`}
        </div>
      </div>
    </div>
  );
}

// ── Page principale ───────────────────────────────────────────────────────────

type Tab = 'patients' | 'seances' | 'progression' | 'documents' | 'facturation';

export default function PortailStructure() {
  const { token, patientId } = useParams<{ token: string; patientId?: string }>();
  const { isMobile } = useDevice();
  const [structure, setStructure] = useState<{ id: string; nom: string; actif: boolean; tarifSeance: number } | null>(null);
  const [praticien, setPraticien] = useState<Praticien | null>(null);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [seances, setSeances] = useState<Seance[]>([]);
  const [factures, setFactures] = useState<any[]>([]);
  const [documents, setDocuments] = useState<any[]>([]);
  const [cours, setCours] = useState<CoursPortail[]>([]);
  const [presences, setPresences] = useState<PresencePortail[]>([]);
  const [reglagesBilans, setReglagesBilans] = useState<ReadonlyMap<string, ReglageBilansPortail>>(new Map());
  const [bilansPlanifies, setBilansPlanifies] = useState<ReadonlyMap<string, string[]>>(new Map());
  const [loading, setLoading] = useState(true);
  const [erreur, setErreur] = useState(false);
  const [tab, setTab] = useState<Tab>('patients');
  // Accompagnements terminés : repliés par défaut, la vue principale reste aux personnes suivies.
  const [voirTermines, setVoirTermines] = useState(false);
  const [selectedPatient, setSelectedPatient] = useState<Participant | null>(null);
  // Jour civil à Paris : toISOString (UTC) changeait de mois une heure trop tôt la nuit du 1er.
  const aujourdhui = dateCivileParis();
  const [moisFilter, setMoisFilter] = useState(aujourdhui.slice(0, 7));

  useEffect(() => {
    if (!token) { setLoading(false); setErreur(true); return; }
    async function charger() {
      try {
        // Le token est validé côté serveur (clé service_role) et l'accès est
        // journalisé — cf. api/structure/data.ts et
        // supabase/migrations/20260613_structure_access_logs.sql.
        const result = await fetchStructureData(token!);
        if (!result.ok) { setErreur(true); setLoading(false); return; }
        const { structure: str, praticien: pra, participants: pData, seances: sData, factures: fData, documents: dData } = result.data;
        const d = result.data;

        setStructure(str);
        if (pra) setPraticien(pra);

        const parts: Participant[] = (pData ?? []).map((row: any) => ({
          ...dbToParticipant(row),
          bilans: (row.bilans ?? []).map(dbToBilan),
          programmes: (row.programmes ?? []).map(dbToProgramme),
        }));
        setParticipants(parts);
        setSeances((sData ?? []).map(dbToSeance));
        setFactures(fData ?? []);
        setDocuments(dData ?? []);
        setCours((d.cours ?? []).map(c => ({ id: c.id, date: c.date, statut: c.statut })));
        setPresences((d.presences ?? []).map(x => ({ coursId: x.cours_id, participantId: x.participant_id, statutPresence: x.statut_presence })));
        setReglagesBilans(new Map((d.suiviBilans ?? []).map(r => {
          // Même lecture que dbToBilansAuto (src/lib/mappers.ts) : sans valeur, « réguliers ».
          const suivi: SuiviBilans = r.suivi === 'ponctuel' || r.suivi === 'aucun' ? r.suivi : 'regulier';
          return [r.participant_id, { suivi, frequenceMois: r.frequence_mois ?? undefined, datePonctuel: r.date_ponctuel ?? undefined }];
        })));
        const planifies = new Map<string, string[]>();
        for (const b of d.bilansPlanifies ?? []) planifies.set(b.participant_id, [...(planifies.get(b.participant_id) ?? []), b.date]);
        setBilansPlanifies(planifies);
      } catch { setErreur(true); }
      finally { setLoading(false); }
    }
    void charger();
  }, [token]);

  // Si patientId dans l'URL → vue progrès
  useEffect(() => {
    if (patientId && participants.length > 0) {
      const p = participants.find(x => x.id === patientId);
      if (p) setSelectedPatient(p);
    }
  }, [patientId, participants]);

  const C = { dark: 'var(--color-ink)', teal: 'var(--color-teal)', bg: 'var(--color-bg)', border: '#E0EEEE', muted: '#8FA8A8' };

  if (loading) return (
    <div style={{ minHeight: '100vh', background: C.dark, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "var(--font-sans)" }}>
      <div style={{ textAlign: 'center', color: C.teal }}>
        <div style={{ fontSize: 32, marginBottom: 12 }}>🌊</div>
        <div style={{ fontSize: 18, fontWeight: 700 }}>Chargement…</div>
      </div>
    </div>
  );

  if (erreur || !structure) return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "var(--font-sans)", background: 'var(--color-bg)' }}>
      <div style={{ textAlign: 'center', padding: '40px 20px' }}>
        <div style={{ fontSize: 48, marginBottom: 16 }}>⚠️</div>
        <div style={{ fontSize: 20, fontWeight: 700, color: C.dark, marginBottom: 8 }}>Accès non autorisé</div>
        <div style={{ fontSize: 14, color: C.muted, lineHeight: 1.6 }}>
          Ce lien est invalide ou a expiré.<br />
          Contactez votre praticien APA.
        </div>
      </div>
    </div>
  );

  // Rappel de bilan : la règle de tout Horizon (fréquence de la fiche, bilan ponctuel ou aucun, bilan
  // déjà planifié), et non plus « 90 jours » pour tout le monde.
  const contexteDe = (p: Participant): ContexteBilan =>
    contexteBilanPortail(p.archive, reglagesBilans.get(p.id), bilansPlanifies.get(p.id) ?? [], aujourdhui);
  const donneesSuivi = { seances, cours, presences, aujourdhui };

  // Vue progrès individuelle
  if (selectedPatient) {
    const statutSel = statutBeneficiaire(selectedPatient.bilans, aujourdhui, contexteDe(selectedPatient));
    const programmeActifSel = selectedPatient.programmes?.filter(pr => pr.actif).sort((a, b) => b.dateCreation.localeCompare(a.dateCreation))[0] ?? null;
    const documentsPatient = documents.filter((d: any) => d.participant_id === selectedPatient.id);

    const patientHeader = (
      <div style={{ background: C.dark, padding: isMobile ? '14px 16px' : '20px 24px', position: 'sticky', top: 0, zIndex: 20 }}>
        <button onClick={() => setSelectedPatient(null)} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.6)', cursor: 'pointer', fontSize: 13, fontWeight: 600, padding: 0, marginBottom: 10 }}>← Retour aux bénéficiaires</button>
        <div style={{ fontSize: isMobile ? 17 : 19, fontWeight: 800, color: 'white' }}>
          {selectedPatient.prenom} {selectedPatient.nom}{selectedPatient.dateNaissance && ` · ${libelleAge(selectedPatient.dateNaissance)}`}
        </div>
        {praticien && <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)', marginTop: 2 }}>Suivi par {praticien.prenom} {praticien.nom} · APA</div>}
      </div>
    );

    // Colonne gauche desktop : résumé patient
    const patientSidebar = (
      <aside style={{ width: 300, flexShrink: 0 }}>
        <div style={{ background: 'white', borderRadius: 16, border: `1px solid ${C.border}`, padding: 16, marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
            <div style={{
              width: 44, height: 44, borderRadius: '50%', background: C.teal,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              color: 'white', fontWeight: 700, fontSize: 16, flexShrink: 0,
            }}>
              {selectedPatient.prenom[0]}{selectedPatient.nom[0]}
            </div>
            <div>
              <div style={{ fontSize: 15, fontWeight: 700, color: C.dark }}>{selectedPatient.prenom} {selectedPatient.nom}</div>
              {selectedPatient.dateNaissance && <div style={{ fontSize: 12, color: C.muted }}>{libelleAge(selectedPatient.dateNaissance)}</div>}
            </div>
          </div>
          <div style={{ fontSize: 13, fontWeight: 700, color: statutSel.color }}>{statutSel.emoji} {statutSel.label}</div>
        </div>

        <div style={{ background: 'white', borderRadius: 16, border: `1px solid ${C.border}`, padding: 16 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 8 }}>
            Programme en cours
          </div>
          {programmeActifSel ? (
            <>
              <div style={{ fontSize: 14, fontWeight: 700, color: C.dark, marginBottom: 4 }}>🏋️ {programmeActifSel.titre}</div>
              {programmeActifSel.objectif && <div style={{ fontSize: 13, color: C.dark }}>🎯 {programmeActifSel.objectif}</div>}
            </>
          ) : (
            <div style={{ fontSize: 13, color: C.muted }}>Aucun programme en cours.</div>
          )}
        </div>
      </aside>
    );

    // Documents partagés concernant ce patient
    const documentsSection = (
      <div style={{ background: 'white', borderRadius: 16, border: `1px solid ${C.border}`, padding: 16, marginTop: 14 }}>
        <div style={{ fontSize: 11, fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 12 }}>
          Documents partagés
        </div>
        {documentsPatient.length === 0 ? (
          <div style={{ fontSize: 13, color: C.muted }}>Aucun document partagé pour ce bénéficiaire.</div>
        ) : (
          documentsPatient.map((d: any) => (
            <div key={d.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 0', borderBottom: `1px solid ${C.bg}`, gap: 10 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: C.dark }}>📄 {LABELS_DOCUMENTS[d.type_document] ?? 'Document'}</div>
                <div style={{ fontSize: 12, color: C.muted }}>
                  {d.date_document ? new Date(d.date_document + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '—'}
                </div>
              </div>
              <button
                onClick={() => telechargerDocument(d, `${selectedPatient.prenom}-${selectedPatient.nom}`.replace(/ /g, '-'))}
                style={{ fontSize: 12, fontWeight: 600, color: C.teal, background: 'none', border: `1px solid ${C.teal}30`, borderRadius: 8, padding: '6px 12px', cursor: 'pointer', flexShrink: 0 }}
              >
                Télécharger →
              </button>
            </div>
          ))
        )}
      </div>
    );

    return (
      <div style={{ background: C.bg, minHeight: '100vh', fontFamily: "var(--font-sans)" }}>
        {patientHeader}
        {isMobile ? (
          <div style={{ maxWidth: 600, margin: '0 auto', padding: 16 }}>
            <VueProgressPatient p={selectedPatient} contexte={contexteDe(selectedPatient)} donnees={donneesSuivi} />
            {documentsSection}
          </div>
        ) : (
          <div style={{ display: 'flex', gap: 24, maxWidth: 1200, margin: '0 auto', padding: 24, alignItems: 'flex-start' }}>
            {patientSidebar}
            <main style={{ flex: 1, minWidth: 0 }}>
              <VueProgressPatient p={selectedPatient} contexte={contexteDe(selectedPatient)} donnees={donneesSuivi} />
              {documentsSection}
            </main>
          </div>
        )}
      </div>
    );
  }

  // Données onglet séances : séances individuelles réalisées ET cours collectifs réalisés.
  const lignesSeancesMois = seancesRealiseesDuMois(moisFilter, seances, cours, presences);
  const derniers6Mois = moisPrecedents(aujourdhui.slice(0, 7), 6);
  const idsTous = participants.map(p => p.id);

  // Total 2026 factures
  const totalAnnee = factures
    .filter(f => f.periode_annee === new Date().getFullYear() && f.statut === 'envoyee')
    .reduce((s: number, f: any) => s + Number(f.montant_total), 0);

  // Bénéficiaires suivis / accompagnements terminés (archivés côté praticien). Les chiffres et la
  // progression portent sur les personnes suivies ; l'historique des séances et des documents
  // garde tout le monde, comme avant.
  const suivis = participants.filter(p => !p.archive);
  const termines = participants.filter(p => p.archive);

  // Statistiques pour le résumé (colonne gauche desktop). Taux de présence réel (présences ÷ séances
  // attendues), au lieu de « séances réalisées ÷ (bénéficiaires × 4) » (audit du 02/12/2026).
  const now = new Date(`${aujourdhui}T12:00`);
  const moisCourant = aujourdhui.slice(0, 7);
  const resumeCourant = resumeMois(moisCourant, suivis.map(p => p.id), seances, cours, presences);
  const seancesMoisCount = resumeCourant.seancesRealisees;
  // Depuis le début : en début de mois, « 0 séance réalisée » ce mois-ci se lisait comme une panne.
  const seancesTotal = seancesRealiseesDuMois('', seances, cours, presences).length;
  const bilansAFaireCount = suivis.filter(p => bilanEstAFaire(p.bilans, aujourdhui, contexteDe(p))).length;

  const TABS: { id: Tab; label: string }[] = [
    { id: 'patients',    label: `👥 Mes bénéficiaires (${suivis.length})` },
    { id: 'seances',     label: '📅 Séances' },
    { id: 'progression', label: '📈 Progression' },
    { id: 'documents',   label: '📄 Documents' },
    { id: 'facturation', label: '💶 Facturation' },
  ];

  // ── Header ──────────────────────────────────────────────────────────────
  const header = (
    <div style={{
      background: C.dark, padding: isMobile ? '14px 16px' : '16px 24px',
      position: 'sticky', top: 0, zIndex: 20,
      display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
        {!isMobile && <span style={{ fontSize: 22 }}>🌊</span>}
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: isMobile ? 15 : 16, fontWeight: 800, color: 'white', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {praticien ? `${praticien.prenom} ${praticien.nom} — ${structure.nom}` : structure.nom}
          </div>
          <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.4)', marginTop: 2 }}>Suivi APA · Accès lecture seule</div>
        </div>
      </div>
      {!isMobile && (
        <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)', whiteSpace: 'nowrap' }}>
          {fmtMois(now.getMonth() + 1, now.getFullYear())}
        </div>
      )}
    </div>
  );

  // ── Navigation (onglets) ─────────────────────────────────────────────────
  // Desktop : barre d'onglets horizontale au-dessus du contenu.
  // Mobile : barre d'onglets fixée en bas de l'écran (style app native), scrollable horizontalement.
  const tabsNav = (
    <div style={isMobile ? {
      background: 'white', borderTop: `1px solid ${C.border}`, display: 'flex',
      position: 'fixed', bottom: 0, left: 0, right: 0, zIndex: 30, overflowX: 'auto',
      boxShadow: '0 -2px 12px rgba(0,0,0,0.06)',
    } : {
      background: 'white', borderBottom: `1px solid ${C.border}`, display: 'flex',
      position: 'sticky', top: 0, zIndex: 10,
    }}>
      {TABS.map(t => (
        <button key={t.id} onClick={() => setTab(t.id)} style={{
          flex: isMobile ? 'none' : 1, padding: isMobile ? '10px 16px' : '12px 14px', background: 'none', border: 'none',
          borderBottom: !isMobile && tab === t.id ? `2px solid ${C.teal}` : !isMobile ? '2px solid transparent' : 'none',
          borderTop: isMobile && tab === t.id ? `2px solid ${C.teal}` : isMobile ? '2px solid transparent' : 'none',
          color: tab === t.id ? C.teal : C.muted, fontWeight: tab === t.id ? 700 : 400,
          fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap',
        }}>
          {t.label}
        </button>
      ))}
    </div>
  );

  // ── Colonne gauche desktop : résumé + praticien ──────────────────────────
  const sidebar = (
    <aside style={{ width: 300, flexShrink: 0 }}>
      <div style={{ background: 'white', borderRadius: 16, border: `1px solid ${C.border}`, padding: 16, marginBottom: 14 }}>
        <div style={{ fontSize: 11, fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 12 }}>
          Résumé {fmtMois(now.getMonth() + 1, now.getFullYear())}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13, color: C.dark }}>
          <div>👥 {suivis.length} bénéficiaire{suivis.length !== 1 ? 's' : ''} suivi{suivis.length !== 1 ? 's' : ''}</div>
          <div>📅 {seancesMoisCount} séance{seancesMoisCount !== 1 ? 's' : ''} réalisée{seancesMoisCount !== 1 ? 's' : ''} ce mois-ci
            {seancesTotal > seancesMoisCount && <span style={{ color: C.muted }}> ({seancesTotal} depuis le début)</span>}
          </div>
          <div>📊 {resumeCourant.taux != null ? `${resumeCourant.taux}% de présence` : 'Présence : pas encore de séance ce mois'}</div>
          <div>⚠️ {bilansAFaireCount} bilan{bilansAFaireCount !== 1 ? 's' : ''} à faire</div>
        </div>
      </div>

      <div style={{ background: 'white', borderRadius: 16, border: `1px solid ${C.border}`, padding: 16 }}>
        <div style={{ fontSize: 11, fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 12 }}>
          Praticien
        </div>
        {praticien ? (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
              <div style={{
                width: 40, height: 40, borderRadius: '50%', background: C.teal,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                color: 'white', fontWeight: 700, fontSize: 14, flexShrink: 0,
              }}>
                {praticien.prenom[0]}{praticien.nom[0]}
              </div>
              <div>
                <div style={{ fontSize: 14, fontWeight: 700, color: C.dark }}>{praticien.prenom} {praticien.nom}</div>
                <div style={{ fontSize: 12, color: C.muted }}>{praticien.titre || 'Enseignant APA'}</div>
              </div>
            </div>
            {praticien.telephone && <div style={{ fontSize: 13, color: C.dark, marginBottom: 4 }}>📞 {praticien.telephone}</div>}
            {praticien.email && <div style={{ fontSize: 13, color: C.dark }}>✉️ {praticien.email}</div>}
          </>
        ) : (
          <div style={{ fontSize: 13, color: C.muted }}>Informations non disponibles.</div>
        )}
        <div style={{ fontSize: 11, color: C.muted, marginTop: 12, paddingTop: 12, borderTop: `1px solid ${C.border}` }}>
          Dernière mise à jour : aujourd'hui
        </div>
      </div>
    </aside>
  );

  // Carte d'un bénéficiaire (onglet Bénéficiaires). `termine` : accompagnement terminé (archivé
  // par le praticien), même contenu, avec un statut explicite (retour de Pierre du 23/11/2026).
  const cartePatient = (p: Participant, termine: boolean) => {
                // Séances individuelles et cours collectifs (audit du 02/12/2026).
                const entreesP = entreesSuivi(p.id, seances, cours, presences);
                const nbPresences = entreesP.filter(e => e.etat === 'present').length;
                const tauxP = tauxPresence(entreesP);
                const statut = statutBeneficiaire(p.bilans, aujourdhui, contexteDe(p));
                // Un seul bilan : son score est le point de départ, présenté comme tel, jamais comme une progression.
                const { initial: bilanInitial, dernier: dernierBilan } = bilansReperes(p.bilans);
                const bilanAffiche = dernierBilan ?? bilanInitial;
                const score = bilanAffiche ? scoreGlobal(bilanAffiche) : null;
                const programmeActif = p.programmes?.find(pr => pr.actif) ?? null;
                return (
                  <div key={p.id} style={{
                    background: 'white', border: `1px solid ${C.border}`, borderRadius: 16,
                    padding: 16, marginBottom: 10,
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <div style={{
                          width: 40, height: 40, borderRadius: '50%', background: C.teal,
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                          color: 'white', fontWeight: 700, fontSize: 14, flexShrink: 0,
                        }}>
                          {p.prenom[0]}{p.nom[0]}
                        </div>
                        <div>
                          <div style={{ fontSize: 15, fontWeight: 700, color: C.dark }}>{p.prenom} {p.nom}{p.dateNaissance && ` · ${libelleAge(p.dateNaissance)}`}</div>
                          <div style={{ fontSize: 12, color: C.muted }}>
                            {p.dateCreation && `Suivi depuis ${fmtMois(new Date(p.dateCreation).getMonth() + 1, new Date(p.dateCreation).getFullYear())}`}
                            {programmeActif && ` · Programme : ${programmeActif.titre}`}
                          </div>
                        </div>
                      </div>
                      {termine ? (
                        <span style={{ fontSize: 11, fontWeight: 700, color: '#3D4C5A', background: '#F2F6F8', padding: '3px 8px', borderRadius: 20, whiteSpace: 'nowrap' }}>
                          Accompagnement terminé
                        </span>
                      ) : (
                        <span style={{ fontSize: 11, fontWeight: 700, color: statut.color, background: `${statut.color}18`, padding: '3px 8px', borderRadius: 20, whiteSpace: 'nowrap' }}>
                          {statut.emoji} {statut.label}
                        </span>
                      )}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
                      <span style={{ fontSize: 12, color: C.muted, width: 80, flexShrink: 0 }}>{dernierBilan ? 'Dernier bilan' : 'Bilan initial'}</span>
                      {score != null ? (
                        <>
                          <div style={{ flex: 1, height: 8, background: '#EEF5F5', borderRadius: 8, overflow: 'hidden' }}>
                            <div style={{ width: `${score}%`, height: '100%', background: C.teal, borderRadius: 8 }} />
                          </div>
                          <span style={{ fontSize: 12, fontWeight: 700, color: C.dark, flexShrink: 0 }}>{score}/100</span>
                        </>
                      ) : (
                        <span style={{ fontSize: 12, color: C.muted }}>Pas encore de bilan</span>
                      )}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14, fontSize: 12, color: C.muted }}>
                      <span style={{ width: 80, flexShrink: 0 }}>Présence</span>
                      <span>{nbPresences} séance{nbPresences !== 1 ? 's' : ''} suivie{nbPresences !== 1 ? 's' : ''}{tauxP != null && ` · ${tauxP}%`}</span>
                    </div>

                    <button
                      onClick={() => setSelectedPatient(p)}
                      style={{ fontSize: 12, fontWeight: 600, color: C.teal, background: 'none', border: `1px solid ${C.teal}30`, borderRadius: 8, padding: '6px 12px', cursor: 'pointer' }}
                    >
                      Voir le détail →
                    </button>
                  </div>
                );
  };

  // ── Contenu de l'onglet actif ────────────────────────────────────────────
  const tabContent = (
    <>
        {/* Onglet Patients */}
        {tab === 'patients' && (
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 12 }}>
              {suivis.length} bénéficiaire{suivis.length !== 1 ? 's' : ''} suivi{suivis.length !== 1 ? 's' : ''}
            </div>
            {suivis.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '40px 20px', color: C.muted }}>
                {termines.length > 0 ? 'Aucun bénéficiaire suivi en ce moment.' : 'Aucun bénéficiaire rattaché à cette structure.'}
              </div>
            ) : (
              suivis.map(p => cartePatient(p, false))
            )}
            {termines.length > 0 && (
              <div style={{ marginTop: 18 }}>
                <button type="button" onClick={() => setVoirTermines(v => !v)} aria-expanded={voirTermines}
                  style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'white', border: `1px solid ${C.border}`, borderRadius: 14, padding: '12px 16px', cursor: 'pointer', fontSize: 13, fontWeight: 700, color: C.dark }}>
                  <span>Accompagnements terminés ({termines.length})</span>
                  <span style={{ color: '#3D4C5A' }}>{voirTermines ? 'Masquer' : 'Afficher'}</span>
                </button>
                {voirTermines && (
                  <div style={{ marginTop: 10 }}>
                    <p style={{ fontSize: 12, color: '#3D4C5A', margin: '0 0 10px' }}>
                      Personnes dont l'accompagnement est terminé. Leur historique reste consultable ici, sans modification possible.
                    </p>
                    {termines.map(p => cartePatient(p, true))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Onglet Séances */}
        {tab === 'seances' && (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.07em' }}>
                Séances réalisées
              </div>
              <select
                value={moisFilter}
                onChange={e => setMoisFilter(e.target.value)}
                style={{ border: `1px solid ${C.border}`, borderRadius: 8, padding: '6px 10px', fontSize: 12, background: 'white', color: C.dark }}
              >
                {derniers6Mois.map(m => (
                  <option key={m} value={m}>
                    {MOIS_COURTS[parseInt(m.slice(5, 7)) - 1]} {m.slice(0, 4)}
                  </option>
                ))}
              </select>
            </div>

            <div style={{ background: 'white', borderRadius: 16, border: `1px solid ${C.border}`, padding: 16, marginBottom: 14 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: C.teal, marginBottom: 4 }}>
                {MOIS_LONGS[parseInt(moisFilter.slice(5, 7)) - 1]} {moisFilter.slice(0, 4)} — {lignesSeancesMois.length} séance{lignesSeancesMois.length !== 1 ? 's' : ''} réalisée{lignesSeancesMois.length !== 1 ? 's' : ''}
              </div>
              {lignesSeancesMois.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '32px 16px' }}>
                  <div style={{ fontSize: 32, marginBottom: 10 }}>📅</div>
                  <div style={{ fontSize: 13, color: C.muted, lineHeight: 1.5 }}>
                    Les séances apparaîtront ici au fur et à mesure<br />qu'elles sont réalisées par votre praticien APA.
                  </div>
                </div>
              ) : (
                lignesSeancesMois.slice(0, 20).map(l => {
                  const p = l.nature === 'individuelle' ? participants.find(x => x.id === l.participantId) : null;
                  return (
                    <div key={l.cle} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: `1px solid ${C.bg}`, fontSize: 13 }}>
                      <span style={{ color: C.dark }}>
                        {fmtCourt(l.date)} · {l.nature === 'collective'
                          ? <><strong>Séance collective</strong> · {l.presents}/{l.inscrits} présent{l.presents !== 1 ? 's' : ''}</>
                          : <strong>{p ? `${p.prenom} ${p.nom}` : '—'}</strong>}
                      </span>
                      <span style={{ color: '#22C55E', fontWeight: 700 }}>✅</span>
                    </div>
                  );
                })
              )}
            </div>

            {/* Résumé mensuel */}
            <div style={{ fontSize: 11, fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 10 }}>
              Résumé mensuel
            </div>
            <div style={{ background: 'white', borderRadius: 16, border: `1px solid ${C.border}`, overflow: 'hidden' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ background: C.bg }}>
                    <th style={{ textAlign: 'left', padding: '10px 16px', color: C.muted, fontWeight: 700, fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Mois</th>
                    <th style={{ textAlign: 'right', padding: '10px 16px', color: C.muted, fontWeight: 700, fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Séances</th>
                    <th style={{ textAlign: 'right', padding: '10px 16px', color: C.muted, fontWeight: 700, fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Bénéficiaires</th>
                    <th style={{ textAlign: 'right', padding: '10px 16px', color: C.muted, fontWeight: 700, fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Présence</th>
                  </tr>
                </thead>
                <tbody>
                  {derniers6Mois.slice(0, 4).map(m => {
                    // Bénéficiaires : venus au moins une fois dans le mois ; présence : présences ÷ séances attendues.
                    const r = resumeMois(m, idsTous, seances, cours, presences);
                    return (
                      <tr key={m} style={{ borderTop: `1px solid ${C.bg}` }}>
                        <td style={{ padding: '10px 16px', color: C.dark, fontWeight: 600 }}>{MOIS_COURTS[parseInt(m.slice(5, 7)) - 1]} {m.slice(0, 4)}</td>
                        <td style={{ padding: '10px 16px', color: C.dark, textAlign: 'right' }}>{r.seancesRealisees}</td>
                        <td style={{ padding: '10px 16px', color: C.dark, textAlign: 'right' }}>{r.beneficiairesPresents}</td>
                        <td style={{ padding: '10px 16px', color: C.dark, textAlign: 'right' }}>{r.taux != null ? `${r.taux}%` : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Onglet Progression */}
        {tab === 'progression' && (
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 4 }}>
              Progression de vos bénéficiaires
            </div>
            <div style={{ fontSize: 12, color: C.muted, marginBottom: 14 }}>Données basées sur les bilans fonctionnels</div>
            {suivis.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '40px 20px', color: C.muted }}>
                Aucun bénéficiaire rattaché à cette structure.
              </div>
            ) : (
              suivis.map(p => {
                const { initial: ini, dernier: act } = bilansReperes(p.bilans);
                const aDeuxBilans = !!(ini && act);
                const scoreAct = act ? scoreGlobal(act) : null;
                const scoreIni = ini ? scoreGlobal(ini) : null;
                const prochain = libelleProchainBilan(p.bilans, aujourdhui, contexteDe(p));

                const lignesDomaines: { emoji: string; texte: string }[] = [];
                const tendanceTexte = ini && act ? tendanceBilans(ini, act) : null;
                if (ini && act) {
                  const dIni = scoresParDomaine(ini);
                  const dAct = scoresParDomaine(act);
                  (Object.keys(DOMAINES_LABELS) as DomaineKey[]).forEach(k => {
                    if (dIni[k] != null && dAct[k] != null) {
                      const delta = dAct[k]! - dIni[k]!;
                      if (delta >= 5) lignesDomaines.push({ emoji: '✅', texte: `${DOMAINES_LABELS[k]} en amélioration` });
                      else if (delta <= -5) lignesDomaines.push({ emoji: '⚠️', texte: `${DOMAINES_LABELS[k]} à travailler` });
                      else lignesDomaines.push({ emoji: '➡️', texte: `${DOMAINES_LABELS[k]} stable` });
                    }
                  });
                }

                return (
                  <div key={p.id} style={{ background: 'white', border: `1px solid ${C.border}`, borderRadius: 16, padding: 16, marginBottom: 10 }}>
                    <div style={{ fontSize: 14, fontWeight: 700, color: C.dark, marginBottom: 8 }}>
                      {p.prenom} {p.nom}{p.dateNaissance && ` · ${libelleAge(p.dateNaissance)}`}
                    </div>
                    {!ini ? (
                      <>
                        <div style={{ fontSize: 13, color: '#F59E0B', fontWeight: 600, marginBottom: 2 }}>⚠️ Aucun bilan disponible</div>
                        <div style={{ fontSize: 12, color: C.muted }}>{prochain ?? 'Pas de bilan prévu pour l\'instant'}</div>
                      </>
                    ) : !aDeuxBilans ? (
                      <>
                        <div style={{ fontSize: 13, color: C.dark, marginBottom: 6 }}>
                          Bilan initial réalisé le {fmtCourt(ini.date)} : c'est le point de départ.
                        </div>
                        {scoreIni != null && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
                            <div style={{ flex: 1, height: 8, background: '#EEF5F5', borderRadius: 8, overflow: 'hidden', maxWidth: 200 }}>
                              <div style={{ width: `${scoreIni}%`, height: '100%', background: C.teal, borderRadius: 8 }} />
                            </div>
                            <span style={{ fontSize: 12, fontWeight: 700, color: C.dark }}>Forme au départ : {scoreIni}/100</span>
                          </div>
                        )}
                        <div style={{ fontSize: 12, color: C.muted }}>La progression sera visible après le prochain bilan.</div>
                        {prochain && <div style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>🗓 {prochain}</div>}
                      </>
                    ) : (
                      <>
                        {scoreAct != null && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                            <div style={{ flex: 1, height: 8, background: '#EEF5F5', borderRadius: 8, overflow: 'hidden', maxWidth: 200 }}>
                              <div style={{ width: `${scoreAct}%`, height: '100%', background: C.teal, borderRadius: 8 }} />
                            </div>
                            <span style={{ fontSize: 12, fontWeight: 700, color: C.dark }}>{scoreAct}/100</span>
                            {tendanceTexte && <span style={{ fontSize: 12, fontWeight: 700, color: tendanceTexte.color }}>{tendanceTexte.emoji} {tendanceTexte.label}</span>}
                          </div>
                        )}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          {lignesDomaines.map(l => (
                            <span key={l.texte} style={{ fontSize: 13, color: C.dark }}>{l.emoji} {l.texte}</span>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* Onglet Documents */}
        {tab === 'documents' && (
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 4 }}>
              Documents partagés
            </div>
            <div style={{ fontSize: 12, color: C.muted, marginBottom: 14 }}>
              Seuls les documents que {praticien ? `${praticien.prenom} ${praticien.nom}` : 'votre praticien APA'} a choisi de partager avec vous sont visibles ici.
            </div>
            {documents.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '40px 20px', color: C.muted }}>
                <div style={{ fontSize: 32, marginBottom: 10 }}>📄</div>
                Aucun document partagé pour le moment.<br />
                Votre praticien APA peut partager des comptes-rendus depuis son interface.
              </div>
            ) : (
              documents.map((d: any) => {
                const p = participants.find(x => x.id === d.participant_id);
                const nomPatient = p ? `${p.prenom} ${p.nom}` : 'Patient';
                return (
                  <div key={d.id} style={{ background: 'white', border: `1px solid ${C.border}`, borderRadius: 16, padding: 16, marginBottom: 10 }}>
                    <div style={{ fontSize: 14, fontWeight: 700, color: C.dark, marginBottom: 2 }}>
                      📄 {LABELS_DOCUMENTS[d.type_document] ?? 'Document'} — {nomPatient}
                    </div>
                    <div style={{ fontSize: 12, color: C.muted, marginBottom: 10 }}>
                      {d.date_document ? new Date(d.date_document + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '—'}
                    </div>
                    <button
                      onClick={() => telechargerDocument(d, nomPatient.replace(/ /g, '-'))}
                      style={{ fontSize: 12, fontWeight: 600, color: C.teal, background: 'none', border: `1px solid ${C.teal}30`, borderRadius: 8, padding: '6px 12px', cursor: 'pointer' }}
                    >
                      Télécharger →
                    </button>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* Onglet Facturation */}
        {tab === 'facturation' && (
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 12 }}>
              Facturation
            </div>
            {factures.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '40px 20px' }}>
                <div style={{ fontSize: 32, marginBottom: 10 }}>💶</div>
                <div style={{ fontSize: 13, color: C.muted, lineHeight: 1.5 }}>
                  Les factures apparaîtront ici une fois générées<br />par votre praticien APA.
                </div>
              </div>
            ) : (
              factures.map((f: any) => (
                <div key={f.id} style={{ background: 'white', border: `1px solid ${C.border}`, borderRadius: 16, padding: 16, marginBottom: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                    <div style={{ fontSize: 15, fontWeight: 700, color: C.dark }}>{fmtMois(f.periode_mois, f.periode_annee)}</div>
                    <div style={{ fontSize: 16, fontWeight: 800, color: C.dark }}>{Number(f.montant_total).toFixed(0)} €</div>
                  </div>
                  <div style={{ fontSize: 12, color: C.muted, marginBottom: 10 }}>
                    {f.nb_seances} séances × {structure.tarifSeance}€
                  </div>
                  <div style={{
                    fontSize: 12, fontWeight: 700,
                    color: f.statut === 'envoyee' ? '#22C55E' : f.statut === 'en_retard' ? '#EF4444' : '#F59E0B',
                  }}>
                    {f.statut === 'envoyee'
                      ? `✅ Facturée le ${f.date_envoi ? new Date(f.date_envoi + 'T12:00').toLocaleDateString('fr-FR') : '—'}`
                      : f.statut === 'en_retard' ? '⚠️ En attente (en retard)' : '📅 En attente'}
                  </div>
                </div>
              ))
            )}
            {totalAnnee > 0 && (
              <div style={{ marginTop: 16, paddingTop: 16, borderTop: `1px solid ${C.border}`, fontSize: 14, fontWeight: 700, color: C.dark, textAlign: 'right' }}>
                Total {new Date().getFullYear()} : {totalAnnee.toFixed(0)} €
              </div>
            )}
          </div>
        )}
    </>
  );

  return (
    <div style={{ background: C.bg, minHeight: '100vh', fontFamily: "var(--font-sans)" }}>
      {header}

      {isMobile ? (
        <div style={{ maxWidth: 600, margin: '0 auto' }}>
          <div style={{ padding: 16, paddingBottom: 80 }}>{tabContent}</div>
          {tabsNav}
        </div>
      ) : (
        <div style={{ display: 'flex', gap: 24, maxWidth: 1200, margin: '0 auto', padding: 24, alignItems: 'flex-start' }}>
          {sidebar}
          <main style={{ flex: 1, minWidth: 0 }}>
            {tabsNav}
            <div style={{ paddingTop: 16 }}>{tabContent}</div>
          </main>
        </div>
      )}
    </div>
  );
}
