import { useState, useEffect, Component } from 'react';
import { chargerSettingsPraticien } from '../lib/settingsPraticien';
import type { ReactNode } from 'react';
import {
  ResponsiveContainer, ComposedChart, BarChart, Bar, Cell, Line, LineChart,
  XAxis, YAxis, CartesianGrid, Tooltip,
} from 'recharts';
import {
  Edit3, ChevronDown, ChevronUp, CheckCircle, ClipboardList, FileClock,
  CalendarX2, UserRoundX, Target, AlertTriangle, Sparkles,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import PageWrapper from '../components/layout/PageWrapper';
import { useParticipants } from '../hooks/useParticipants';
import { contratsDesBeneficiairesActifs, separerParArchivage } from '../lib/archivage';
import { useAgenda } from '../hooks/useAgenda';
import { beneficiairesARelancer } from '../lib/beneficiairesARelancer';
import { useContextesBilans } from '../hooks/useContextesBilans';
import { useContrats } from '../hooks/useContrats';
import { useStatsPro, type StatsPro } from '../hooks/useStatsPro';
import { useCaDouzeMois } from '../hooks/useChiffreAffaires';
import { useEnPreparation } from '../hooks/useEnPreparation';
import { usePrevisionMois } from '../hooks/usePrevisionMois';
import { useFacturesAValider, useFacturesValidees } from '../hooks/useFacturesAValider';
import { useStructures } from '../hooks/useStructures';
import type { Participant } from '../types';
import { useTarifsDesContrats } from '../hooks/useTarifsContrat';
import { dateCivileParis } from '../lib/tarifsContrats';
import { useCoursCollectifs } from '../hooks/useCoursCollectifs';
import { bilanAFaire, echeanceBilan, progresDepuisInitial, type Progres } from '../lib/tableauDeBord';
import {
  presenceRecente, activiteMoisADate, semaines as calculerSemaines, assiduiteParBeneficiaire, resultatsParTest,
  caParMois as calculerCaParMois, encaissements, valeurSeances, annulations as calculerAnnulations, sourcesCA,
  partPremierBeneficiaire, portefeuille as calculerPortefeuille, parStructure, derniersMois, moisDecale,
  minutesRealisees, formaterHeures, ajouterJours, phrasesDuMois,
} from '../lib/statistiques';

// Page « Mes stats » refondue le 2026-11-24 pour l'enseignant APA indépendant qui travaille aussi
// pour des structures : ce qui rentre (le mois en cours vit dans les brouillons), ce qui reste dû, le
// temps passé, ce que rapporte une heure, ce que coûtent les annulations, d'où vient le CA, et un
// tableau par structure. Chiffres de l'ancienne page corrigés (présence, progrès), kilométrage et
// projection inventés retirés, alertes fusionnées en « À faire » aux règles de l'accueil.
// Calculs : lib/statistiques.ts. Aucune table ni migration : seulement des lectures existantes.

const MOIS_COURTS = ['Jan','Fév','Mar','Avr','Mai','Juin','Juil','Août','Sep','Oct','Nov','Déc'];
const MOIS_LONGS  = ['Janvier','Février','Mars','Avril','Mai','Juin','Juillet','Août','Septembre','Octobre','Novembre','Décembre'];

// Couleurs de la charte (src/styles/tokens.css), en dur pour Recharts qui ne lit pas les variables CSS.
const VERT = '#2BB89A';
const VERT_PALE = '#BFE8DD';
const VERT_FONCE = '#1A9A7F';
const ENCRE_2 = '#5A6B7A';
const ENCRE_3 = '#9DAFC0';
const AMBRE = '#F0A429';
const ROUGE = '#E8544A';
const ROUGE_PALE = '#F6C3BF';
const GRIS = '#E5EAEF';

// ─── ErrorBoundary ────────────────────────────────────────────────────────────

// ─── ErrorBoundary ────────────────────────────────────────────────────────────

class ErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; error: Error | null }
> {
  state = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex flex-col items-center justify-center h-40 rounded-xl bg-red-light text-red-500 text-sm p-4">
          <span className="font-medium">Erreur de chargement</span>
          <span className="text-xs text-red-400 mt-1">{(this.state.error as Error | null)?.message}</span>
        </div>
      );
    }
    return this.props.children;
  }
}

// ─── Briques ─────────────────────────────────────────────────────────────────

function Carte({ titre, sousTitre, droite, children, className = '' }: {
  titre: string;
  sousTitre?: ReactNode;
  droite?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`bg-white rounded-2xl border border-gray-100 shadow-sm p-5 min-w-0 flex flex-col ${className}`}>
      <div className="flex items-start justify-between gap-3 mb-4">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-gray-900 m-0">{titre}</h2>
          {sousTitre && <div className="text-xs text-gray-500 mt-0.5">{sousTitre}</div>}
        </div>
        {droite}
      </div>
      {children}
    </section>
  );
}

function Legende({ elements }: { elements: { libelle: string; couleur: string; pointille?: boolean }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500">
      {elements.map(e => (
        <span key={e.libelle} className="inline-flex items-center gap-1.5">
          {e.pointille
            ? <span className="inline-block w-4 border-t-2 border-dashed" style={{ borderColor: e.couleur }} />
            : <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: e.couleur }} />}
          {e.libelle}
        </span>
      ))}
    </div>
  );
}

/** Petite courbe sans axes sous un chiffre clé : la tendance, pas le détail. */
function Tendance({ valeurs }: { valeurs: (number | null)[] }) {
  if (valeurs.filter(v => v !== null).length < 2) return <div style={{ height: 36 }} />;
  const data = valeurs.map((v, i) => ({ i, v }));
  return (
    <div style={{ height: 36 }} aria-hidden>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 4, right: 2, left: 2, bottom: 4 }}>
          <YAxis hide domain={['dataMin', 'dataMax']} />
          <Line dataKey="v" type="monotone" stroke={VERT} strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

function ChiffreCle({ libelle, valeur, detail, valeurs, children }: {
  libelle: string;
  valeur: string;
  detail?: ReactNode;
  valeurs?: (number | null)[];
  children?: ReactNode;
}) {
  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 flex flex-col min-w-0">
      <div className="text-xs font-medium text-gray-500">{libelle}</div>
      <div className="font-heading font-extrabold text-gray-900 leading-none mt-2" style={{ fontSize: 30, letterSpacing: '-0.5px' }}>
        {valeur}
      </div>
      {detail && <div className="text-xs mt-2 text-gray-500">{detail}</div>}
      {children}
      {valeurs && <div className="mt-auto pt-3"><Tendance valeurs={valeurs} /></div>}
    </div>
  );
}

const euros = (v: number) => `${Math.round(v).toLocaleString('fr-FR')} €`;

function TitreSection({ children, detail }: { children: ReactNode; detail?: string }) {
  return (
    <div className="flex items-baseline gap-3 mt-8 mb-3">
      <h2 className="m-0 text-xs font-bold uppercase tracking-wider" style={{ color: ENCRE_2 }}>{children}</h2>
      {detail && <span className="text-xs text-gray-400">{detail}</span>}
    </div>
  );
}

function Mini({ libelle, valeur, detail, ton }: { libelle: string; valeur: string; detail?: string; ton?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-gray-500">{libelle}</div>
      <div className="font-heading font-extrabold text-xl leading-tight mt-1" style={{ color: ton ?? '#1A2332' }}>{valeur}</div>
      {detail && <div className="text-xs text-gray-400 mt-0.5">{detail}</div>}
    </div>
  );
}

// ─── Objectifs ────────────────────────────────────────────────────────────────
//
// Le CA n'est plus saisi ici (champ « Saisir mon CA » supprimé le 2026-10-09 : c'était une saisie locale,
// dans le navigateur, sans lien avec les bénéficiaires ni les factures). Il vient de la facturation (factures
// validées, HT) et des saisies de CA externe de la page /factures/ca. Ne reste ici que les objectifs.

function FormulaireObjectifs({ statsPro, onSave, ouvert, setOuvert }: {
  statsPro: StatsPro;
  onSave: (s: StatsPro) => void;
  ouvert: boolean;
  setOuvert: (o: boolean) => void;
}) {
  const [objMensuel, setObjMensuel] = useState(statsPro.objectifMensuel ?? 0);
  const [objAnnuel, setObjAnnuel] = useState(statsPro.objectifAnnuel ?? 0);

  useEffect(() => {
    setObjMensuel(statsPro.objectifMensuel);
    setObjAnnuel(statsPro.objectifAnnuel);
  }, [statsPro]);

  return (
    <div className="relative">
      <button
        onClick={() => setOuvert(!ouvert)}
        className="flex items-center gap-2 text-sm font-medium text-primary border border-primary/30 hover:bg-primary/5 px-3 py-2 rounded-xl transition-colors"
      >
        <Edit3 size={14} />
        Mes objectifs
        {ouvert ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
      </button>

      {ouvert && (
        <div className="absolute right-0 top-full mt-2 z-20 w-80 bg-white border border-gray-200 shadow-lg rounded-2xl p-4 space-y-3">
          <p className="text-xs font-bold text-gray-500 uppercase tracking-wider m-0">Objectifs de chiffre d'affaires (HT)</p>
          {[
            { label: 'Par mois', val: objMensuel, set: setObjMensuel },
            { label: 'Par an',   val: objAnnuel,  set: setObjAnnuel  },
          ].map(({ label, val, set }) => (
            <label key={label} className="flex items-center gap-2">
              <span className="text-xs text-gray-500 w-20 flex-shrink-0">{label}</span>
              <input
                type="number" value={val} min={0}
                onChange={e => set(parseInt(e.target.value) || 0)}
                className="flex-1 border border-gray-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:border-primary"
              />
              <span className="text-xs text-gray-400">€</span>
            </label>
          ))}
          <p className="text-xs text-gray-500 m-0">
            Le CA affiché vient de vos factures validées et de votre CA externe :{' '}
            <Link to="/factures/ca" className="text-primary font-medium hover:underline">suivre mon chiffre d'affaires</Link>.
          </p>
          <button
            onClick={() => {
              onSave({ objectifMensuel: objMensuel, objectifAnnuel: objAnnuel });
              setOuvert(false);
            }}
            className="w-full py-2 bg-primary text-white rounded-xl text-sm font-semibold hover:bg-primary/90 transition-colors"
          >
            Enregistrer
          </button>
        </div>
      )}
    </div>
  );
}

function JaugeObjectif({ realise, objectif, libelle }: { realise: number; objectif: number; libelle: string }) {
  const pct = Math.round((realise / objectif) * 100);
  return (
    <div className="mt-3">
      <div className="flex justify-between text-xs mb-1">
        <span className="text-gray-500">{libelle} : {euros(objectif)}</span>
        <span className="font-semibold" style={{ color: pct >= 100 ? VERT_FONCE : ENCRE_2 }}>{pct} %</span>
      </div>
      <div className="h-2 rounded-full overflow-hidden" style={{ background: GRIS }}>
        <div className="h-full rounded-full" style={{ width: `${Math.min(100, pct)}%`, background: VERT }} />
      </div>
    </div>
  );
}

// ─── À faire ─────────────────────────────────────────────────────────────────

interface LigneAFaire { id: string; nom: string; detail: string }

function GroupeAFaire({ icone, titre, lignes, couleur }: {
  icone: ReactNode;
  titre: string;
  lignes: LigneAFaire[];
  couleur: string;
}) {
  const [tout, setTout] = useState(false);
  const visibles = tout ? lignes : lignes.slice(0, 4);
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-2 mb-2">
        <span className="flex items-center justify-center w-7 h-7 rounded-lg" style={{ background: `${couleur}1A`, color: couleur }}>{icone}</span>
        <span className="text-sm font-semibold text-gray-800">{titre}</span>
        <span className="text-xs font-bold px-1.5 py-0.5 rounded-md" style={{ background: `${couleur}1A`, color: couleur }}>{lignes.length}</span>
      </div>
      <ul className="m-0 p-0 list-none">
        {visibles.map(l => (
          <li key={l.id}>
            <Link to={`/participant/${l.id}`} className="flex items-baseline justify-between gap-2 py-1.5 px-2 -mx-2 rounded-lg hover:bg-gray-50 no-underline">
              <span className="text-sm text-gray-800 truncate">{l.nom}</span>
              <span className="text-xs text-gray-400 flex-shrink-0">{l.detail}</span>
            </Link>
          </li>
        ))}
      </ul>
      {lignes.length > 4 && (
        <button onClick={() => setTout(t => !t)} className="text-xs font-medium text-primary mt-1 hover:underline">
          {tout ? 'Réduire' : `Voir les ${lignes.length - 4} autres`}
        </button>
      )}
    </div>
  );
}

function SectionAFaire({ groupes }: {
  groupes: { cle: string; icone: ReactNode; titre: string; lignes: LigneAFaire[]; couleur: string }[];
}) {
  const nonVides = groupes.filter(g => g.lignes.length > 0);
  if (nonVides.length === 0) {
    return (
      <div className="rounded-2xl border px-5 py-3.5 mb-5 flex items-center gap-3 text-sm font-medium"
        style={{ background: '#E6F5F1', borderColor: VERT_PALE, color: VERT_FONCE }}>
        <CheckCircle size={18} />
        Rien à rattraper : bilans, contrats et séances sont à jour. Bien joué !
      </div>
    );
  }
  return (
    <Carte titre="À faire" sousTitre="Bénéficiaires suivis, mêmes règles que l'accueil" className="mb-5">
      <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2 xl:grid-cols-4">
        {nonVides.map(g => <GroupeAFaire key={g.cle} icone={g.icone} titre={g.titre} lignes={g.lignes} couleur={g.couleur} />)}
      </div>
    </Carte>
  );
}

// ─── Résultats des bilans ────────────────────────────────────────────────────

function SectionResultats({ participants }: { participants: Participant[] }) {
  const resultats = resultatsParTest(participants);
  if (resultats.length === 0) {
    return <p className="text-sm text-gray-400 m-0 py-4">Les résultats apparaîtront dès le deuxième bilan d'un bénéficiaire : Horizon compare chaque test au premier.</p>;
  }
  return (
    <div className="space-y-3.5">
      {resultats.map(r => (
        <div key={r.cle} title={`Stable : ${r.seuilTexte} entre le premier et le dernier bilan`}>
          <div className="flex justify-between items-baseline gap-2 text-xs mb-1.5">
            <span className="text-gray-700 font-medium truncate">{r.libelle}</span>
            <span className="text-gray-500 flex-shrink-0">
              <span className="font-semibold" style={{ color: VERT_FONCE }}>{r.progressent}</span> sur {r.total} progresse{r.progressent > 1 ? 'nt' : ''}
            </span>
          </div>
          <div className="flex h-2 rounded-full overflow-hidden gap-px" style={{ background: GRIS }}>
            {r.progressent > 0 && <div style={{ width: `${(r.progressent / r.total) * 100}%`, background: VERT }} />}
            {r.stables > 0 && <div style={{ width: `${(r.stables / r.total) * 100}%`, background: '#CBD5DE' }} />}
            {r.reculent > 0 && <div style={{ width: `${(r.reculent / r.total) * 100}%`, background: ROUGE }} />}
          </div>
        </div>
      ))}
      <div className="pt-1"><Legende elements={[
        { libelle: 'Progresse', couleur: VERT }, { libelle: 'Stable', couleur: '#CBD5DE' }, { libelle: 'Recule', couleur: ROUGE },
      ]} /></div>
    </div>
  );
}

// ─── Assiduité à surveiller ──────────────────────────────────────────────────

const SEUIL_ASSIDUITE = 80;

function SectionAssiduite({ lignes, nomDe }: {
  lignes: { participantId: string; realisees: number; annulees: number; taux: number }[];
  nomDe: (id: string) => { prenom: string; nom: string } | null;
}) {
  const aSurveiller = lignes.filter(l => l.taux < SEUIL_ASSIDUITE).slice(0, 6);
  if (lignes.length === 0) {
    return <p className="text-sm text-gray-400 m-0 py-4">L'assiduité se mesurera après quelques séances passées.</p>;
  }
  if (aSurveiller.length === 0) {
    return (
      <p className="text-sm m-0 py-4" style={{ color: VERT_FONCE }}>
        Tout le monde est fidèle au rendez-vous : chacun vient à au moins {SEUIL_ASSIDUITE} % de ses séances.
      </p>
    );
  }
  return (
    <ul className="m-0 p-0 list-none">
      {aSurveiller.map(l => {
        const p = nomDe(l.participantId);
        if (!p) return null;
        const total = l.realisees + l.annulees;
        return (
          <li key={l.participantId}>
            <Link to={`/participant/${l.participantId}`} className="flex items-center gap-3 py-2 px-2 -mx-2 rounded-lg hover:bg-gray-50 no-underline">
              <span className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0"
                style={{ background: '#E6F5F1', color: VERT_FONCE }}>
                {(p.prenom?.[0] ?? '?').toUpperCase()}{(p.nom?.[0] ?? '?').toUpperCase()}
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-medium text-gray-800 truncate">{p.prenom} {p.nom}</span>
                <span className="block text-xs text-gray-400">{l.annulees} annulée{l.annulees > 1 ? 's' : ''} sur {total}</span>
              </span>
              <span className="text-sm font-semibold flex-shrink-0" style={{ color: l.taux < 60 ? ROUGE : AMBRE }}>{l.taux} %</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}


// ─── Argent : graphique et origine du CA ─────────────────────────────────────

function GraphiqueCA({ mois, objectif, moisCourant }: {
  mois: { mois: string; facture: number; enPreparation: number }[];
  objectif: number;
  moisCourant: string;
}) {
  const data = mois.map(m => ({
    ...m,
    libelle: MOIS_COURTS[Number(m.mois.slice(5, 7)) - 1] + (m.mois.slice(5, 7) === '01' ? ` ${m.mois.slice(2, 4)}` : ''),
    objectif: objectif > 0 ? objectif : null,
  }));
  return (
    <div style={{ height: 240 }} data-testid="graphique">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="rgba(0,0,0,0.05)" />
          <XAxis dataKey="libelle" tick={{ fontSize: 11, fill: ENCRE_2 }} tickLine={false} axisLine={false} />
          <YAxis tick={{ fontSize: 11, fill: ENCRE_3 }} tickFormatter={v => `${Number(v).toLocaleString('fr-FR')}`} tickLine={false} axisLine={false} width={48} />
          <Tooltip cursor={{ fill: 'rgba(43,184,154,0.06)' }} formatter={(value, name) => [euros(Number(value ?? 0)), name]} />
          <Bar dataKey="facture" name="Facturé" stackId="ca" fill={VERT} maxBarSize={34} isAnimationActive={false}>
            {data.map(d => <Cell key={d.mois} fill={d.mois === moisCourant ? VERT_FONCE : VERT} />)}
          </Bar>
          <Bar dataKey="enPreparation" name="En préparation (pas encore facturé)" stackId="ca" fill={VERT_PALE} radius={[6, 6, 0, 0]} maxBarSize={34} isAnimationActive={false} />
          {objectif > 0 && (
            <Line dataKey="objectif" name="Objectif mensuel" type="linear" stroke={AMBRE} strokeDasharray="5 4"
              strokeWidth={1.5} dot={false} activeDot={false} isAnimationActive={false} />
          )}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

function SectionSourcesCA({ sources, partPremier }: {
  sources: { cle: string; libelle: string; montant: number; part: number; beneficiaires: number }[];
  partPremier: number | null;
}) {
  if (sources.length === 0) {
    return <p className="text-sm text-gray-400 m-0 py-4">Vos premières factures émises montreront ici d'où vient votre chiffre d'affaires.</p>;
  }
  const dominante = sources.find(s => s.part >= 50 && s.cle !== 'particuliers');
  return (
    <div className="flex flex-col gap-3 flex-1">
      {sources.slice(0, 6).map(s => (
        <div key={s.cle}>
          <div className="flex justify-between items-baseline gap-2 text-xs mb-1.5">
            <span className="text-gray-700 font-medium truncate">{s.libelle}
              <span className="text-gray-400 font-normal"> · {s.beneficiaires} bénéf.</span>
            </span>
            <span className="flex-shrink-0"><span className="font-semibold text-gray-800">{euros(s.montant)}</span>
              <span className="text-gray-400"> · {s.part} %</span></span>
          </div>
          <div className="h-2 rounded-full overflow-hidden" style={{ background: GRIS }}>
            <div className="h-full rounded-full" style={{ width: `${Math.max(2, s.part)}%`, background: s.cle === 'particuliers' ? ENCRE_2 : VERT }} />
          </div>
        </div>
      ))}
      <div className="mt-auto pt-2 space-y-1.5">
        {dominante && (
          <p className="m-0 text-xs flex items-start gap-1.5" style={{ color: '#B7791F' }}>
            <AlertTriangle size={13} className="flex-shrink-0 mt-px" />
            {dominante.libelle} pèse {dominante.part} % de votre chiffre d'affaires : une dépendance à surveiller.
          </p>
        )}
        {partPremier !== null && (
          <p className="m-0 text-xs text-gray-500">Votre premier bénéficiaire représente {partPremier} % du CA.</p>
        )}
      </div>
    </div>
  );
}

// ─── Temps ───────────────────────────────────────────────────────────────────

function GraphiqueTemps({ semaines }: { semaines: { libelle: string; heures: number; heuresAnnulees: number }[] }) {
  return (
    <div style={{ height: 240 }} data-testid="graphique">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={semaines} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="rgba(0,0,0,0.05)" />
          <XAxis dataKey="libelle" tick={{ fontSize: 10, fill: ENCRE_2 }} tickLine={false} axisLine={false} interval={1} />
          <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: ENCRE_3 }} tickLine={false} axisLine={false} width={28} unit=" h" />
          <Tooltip cursor={{ fill: 'rgba(43,184,154,0.06)' }} labelFormatter={l => `Semaine du ${l}`}
            formatter={(value, name) => [formaterHeures(Number(value ?? 0) * 60), name]} />
          <Bar dataKey="heures" name="Heures réalisées" stackId="h" fill={VERT} maxBarSize={22} isAnimationActive={false}>
            {semaines.map((_, i) => <Cell key={i} fill={i === semaines.length - 1 ? VERT_PALE : VERT} />)}
          </Bar>
          <Bar dataKey="heuresAnnulees" name="Heures annulées" stackId="h" fill={ROUGE_PALE} radius={[5, 5, 0, 0]} maxBarSize={22} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function SectionAnnulations({ a, manqueAGagner }: {
  a: { annulees: number; total: number; minutesPerdues: number; motifs: { motif: string; libelle: string; n: number }[] };
  manqueAGagner: { montant: number; sansTarif: number };
}) {
  if (a.total === 0) return <p className="text-sm text-gray-400 m-0 py-4">Pas encore de séance passée sur la période.</p>;
  const tauxAnnulation = Math.round((a.annulees / a.total) * 100);
  const max = Math.max(1, ...a.motifs.map(m => m.n));
  return (
    <div className="flex flex-col gap-4 flex-1">
      <div className="grid grid-cols-3 gap-3">
        <Mini libelle="Annulées" valeur={`${tauxAnnulation} %`} detail={`${a.annulees} sur ${a.total}`} ton={tauxAnnulation >= 15 ? ROUGE : undefined} />
        <Mini libelle="Heures perdues" valeur={formaterHeures(a.minutesPerdues)} />
        <Mini libelle="Non facturé" valeur={euros(manqueAGagner.montant)}
          detail={manqueAGagner.sansTarif > 0 ? `${manqueAGagner.sansTarif} sans tarif` : 'au tarif du contrat'} />
      </div>
      {a.motifs.length > 0 && (
        <div className="space-y-2">
          {a.motifs.slice(0, 5).map(m => (
            <div key={m.motif} className="flex items-center gap-2 text-xs">
              <span className="w-40 flex-shrink-0 truncate text-gray-600">{m.libelle}</span>
              <span className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ background: GRIS }}>
                <span className="block h-full rounded-full" style={{ width: `${(m.n / max) * 100}%`, background: m.motif === 'non_renseigne' ? ENCRE_3 : ROUGE_PALE }} />
              </span>
              <span className="w-6 text-right font-semibold text-gray-700">{m.n}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Par structure ───────────────────────────────────────────────────────────

function TableauStructures({ lignes }: {
  lignes: { cle: string; libelle: string; beneficiaires: number; minutesMois: number; coursMois: number; presence: number | null; ca12Mois: number }[];
}) {
  const th = 'text-left text-xs font-medium text-gray-500 py-2 px-3 whitespace-nowrap';
  const td = 'py-2.5 px-3 text-sm text-gray-800 whitespace-nowrap';
  return (
    <div className="overflow-x-auto -mx-2">
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-b border-gray-100">
            <th className={th}>Origine</th>
            <th className={`${th} text-right`}>Bénéficiaires suivis</th>
            <th className={`${th} text-right`}>Heures ce mois</th>
            <th className={`${th} text-right`}>Cours collectifs ce mois</th>
            <th className={`${th} text-right`}>Présence 90 j</th>
            <th className={`${th} text-right`}>CA 12 mois (HT)</th>
          </tr>
        </thead>
        <tbody>
          {lignes.map(l => (
            <tr key={l.cle} className="border-b border-gray-50 last:border-0">
              <td className={`${td} font-medium`}>
                {l.cle === 'particuliers'
                  ? l.libelle
                  : <Link to={`/structures/${l.cle}`} className="text-gray-800 hover:text-primary no-underline">{l.libelle}</Link>}
              </td>
              <td className={`${td} text-right`}>{l.beneficiaires}</td>
              <td className={`${td} text-right`}>{l.minutesMois > 0 ? formaterHeures(l.minutesMois) : '—'}</td>
              <td className={`${td} text-right`}>{l.cle === 'particuliers' ? '' : l.coursMois || '—'}</td>
              <td className={`${td} text-right`} style={{ color: l.presence !== null && l.presence < SEUIL_ASSIDUITE ? AMBRE : undefined }}>
                {l.presence === null ? '—' : `${l.presence} %`}
              </td>
              <td className={`${td} text-right font-semibold`}>{l.ca12Mois > 0 ? euros(l.ca12Mois) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ─── Le mois en quelques mots ────────────────────────────────────────────────

function BandeauDuMois({ prenom, phrases, progres }: {
  prenom: string;
  phrases: string[];
  progres: { participant: Participant; progres: Progres }[];
}) {
  return (
    <section className="rounded-3xl p-6 mt-5 grid gap-5 lg:grid-cols-5 items-center"
      style={{ background: 'linear-gradient(135deg, #E6F5F1 0%, #F3FAF8 60%, #FFFFFF 100%)', border: `1px solid ${VERT_PALE}` }}>
      <div className="lg:col-span-3">
        <div className="flex items-center gap-2 text-sm font-bold" style={{ color: '#147A64' }}>
          <Sparkles size={16} />
          {prenom ? `Bonjour ${prenom}, voici votre mois` : 'Votre mois en quelques mots'}
        </div>
        <div className="mt-2 space-y-1.5">
          {phrases.map((p, i) => (
            <p key={i} className={`m-0 leading-relaxed ${i === 0 ? 'text-[17px] font-semibold text-gray-900' : 'text-[15px]'}`} style={i === 0 ? undefined : { color: '#3D4C5A' }}>{p}</p>
          ))}
        </div>
      </div>
      {progres.length > 0 && (
        <div className="lg:col-span-2">
          <div className="text-xs font-semibold mb-2" style={{ color: ENCRE_2 }}>Ils ont progressé ces 3 derniers mois</div>
          <ul className="list-none m-0 p-0 grid gap-2">
            {progres.map(({ participant: p, progres: g }) => (
              <li key={p.id}>
                <Link to={`/participant/${p.id}/comparaison`} className="flex items-center gap-3 bg-white rounded-2xl px-3.5 py-2.5 no-underline shadow-sm hover:shadow transition-shadow">
                  <span className="w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0" style={{ background: '#E6F5F1', color: VERT_FONCE }}>
                    {(p.prenom?.[0] ?? '?').toUpperCase()}{(p.nom?.[0] ?? '?').toUpperCase()}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm text-gray-800 truncate">
                      <span className="font-semibold">{p.prenom}</span> : <span className="font-extrabold" style={{ color: '#147A64' }}>{g.delta}</span> {g.test}
                    </span>
                    <span className="block text-xs text-gray-500 truncate">{g.sens}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

// ─── Page principale ──────────────────────────────────────────────────────────

function dateCourte(jour: string): string {
  return new Date(`${jour}T12:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
}

function moisLong(cle: string): string {
  return MOIS_LONGS[Number(cle.slice(5, 7)) - 1].toLowerCase();
}

export default function StatsPage() {
  const { participants: rawParticipants } = useParticipants();
  const { seances: rawSeances } = useAgenda();
  const {
    contratActifDeParticipant, contrats: rawContrats,
    contratsARenouveler: contratsARenouvelerTous, contratsSansJours: contratsSansJoursTous,
  } = useContrats();
  const { statsPro, sauvegarder } = useStatsPro();
  const { lignes: lignesCA } = useCaDouzeMois();
  const { brouillons } = useFacturesAValider();
  const { factures } = useFacturesValidees();
  const { structures } = useStructures();
  const { coursCollectifs } = useCoursCollectifs();
  const [objectifsOuverts, setObjectifsOuverts] = useState(false);

  const participants = rawParticipants ?? [];
  const seances = rawSeances ?? [];
  const contrats = rawContrats ?? [];
  const cours = coursCollectifs ?? [];

  const aujourdhui = dateCivileParis();
  const annee = Number(aujourdhui.slice(0, 4));
  const cleMois = aujourdhui.slice(0, 7);
  const moisIndex = Number(aujourdhui.slice(5, 7)) - 1;
  const clePrec = moisDecale(cleMois, -1);

  // Bénéficiaires suivis (non archivés) pour l'action et le suivi ; le CA et les résultats des
  // bilans gardent tout l'historique.
  const suivis = separerParArchivage(participants).actifs;
  const contextesBilans = useContextesBilans(suivis, seances, aujourdhui);
  const idsSuivis = new Set(suivis.map(p => p.id));
  const seancesSuivies = seances.filter(s => idsSuivis.has(s.participantId));
  const parId = new Map(participants.map(p => [p.id, p]));
  const nomDe = (id: string) => parId.get(id) ?? null;
  const nomComplet = (id: string) => { const p = parId.get(id); return p ? `${p.prenom} ${p.nom}` : '—'; };

  // ── Argent
  const douzeMois = derniersMois(aujourdhui, 12);
  const ca = calculerCaParMois(lignesCA, brouillons, douzeMois, useEnPreparation(`${clePrec}-01,${cleMois}-01`));
  const caCourant = ca[ca.length - 1];
  const caMoisPrec = ca[ca.length - 2];
  const debut90 = ajouterJours(aujourdhui, -90);
  const annulees90 = seances.filter(s => s.statut === 'annulee' && s.date >= debut90 && s.date < aujourdhui);
  const tarifs = useTarifsDesContrats(annulees90.map(s => s.contratId).filter((x): x is string => !!x));
  // Même prévision que « Mon année » (prevision_mois), pour annoncer la même fin de mois.
  const prevision = usePrevisionMois(`${cleMois}-01`, true) ?? { nbSeances: 0, montant: 0, sansTarif: 0 };
  const nbPrevues = prevision.nbSeances - prevision.sansTarif;
  const finDeMoisEstimee = caCourant.total + prevision.montant;
  const enc = encaissements(factures, aujourdhui);
  const brouillonsAValider = brouillons.filter(b => b.periode.slice(0, 7) < cleMois);
  const montantAValider = brouillonsAValider.reduce((t, b) => t + b.totalHt, 0);

  // Ce que rapporte une heure : sur les mois terminés (le mois en cours n'est ni fini ni facturé).
  const revenuHoraire = (m: string) => {
    const min = minutesRealisees(seances, cours, `${m}-01`, `${m}-31`);
    const total = ca.find(x => x.mois === m)?.total ?? 0;
    return min > 0 && total > 0 ? total / (min / 60) : null;
  };
  const minutesMoisPrec = minutesRealisees(seances, cours, `${clePrec}-01`, `${clePrec}-31`);
  const horairePrec = revenuHoraire(clePrec);
  const horaireTendance = douzeMois.slice(-7, -1).map(revenuHoraire);

  const sources = sourcesCA(lignesCA, participants, structures);
  const partPremier = partPremierBeneficiaire(lignesCA);

  // ── Temps
  const activite = activiteMoisADate(seances, cours, aujourdhui);
  const ecartMinutes = activite.minutes - activite.minutesMoisPrecedent;
  const sem = calculerSemaines(seances, cours, aujourdhui);
  const presence = presenceRecente(seances, aujourdhui);
  const annul = calculerAnnulations(seances, aujourdhui);
  const manqueAGagner = valeurSeances(annulees90, tarifs);

  // ── Bénéficiaires
  const pf = calculerPortefeuille(contrats, aujourdhui);
  const avecContrat = suivis.filter(p => contratActifDeParticipant(p.id));
  const bilansAJour = avecContrat.filter(p => !bilanAFaire(p.bilans, aujourdhui, contextesBilans.get(p.id))).length;

  // Le mois en quelques mots : les progrès RÉCENTS (dernier bilan de moins de 90 jours), pour ne pas
  // répéter l'accueil, qui montre les progrès depuis le bilan initial sans condition de date.
  const progresRecents = suivis
    .filter(p => p.bilans.some(b => b.date.slice(0, 10) >= debut90))
    .map(p => ({ participant: p, progres: progresDepuisInitial(p.bilans) }))
    .filter((x): x is { participant: Participant; progres: Progres } => x.progres !== null);
  const phrases = phrasesDuMois({
    mois: moisLong(cleMois), minutes: activite.minutes, minutesMoisPrecedent: activite.minutesMoisPrecedent,
    realise: caCourant.total, objectif: statsPro.objectifMensuel ?? 0, presence: presence.taux,
    progressent: progresRecents.length, arrivees: pf.arrivees,
  });
  const prenomPraticien = (chargerSettingsPraticien().prenom ?? '').trim();

  // ── À faire : mêmes règles que l'accueil (Dashboard.tsx)
  const contratsARenouveler = contratsDesBeneficiairesActifs(contratsARenouvelerTous, participants);
  const contratsSansJours = contratsDesBeneficiairesActifs(contratsSansJoursTous, participants);
  const groupesAFaire = [
    {
      cle: 'bilans', titre: 'Bilans à faire', couleur: AMBRE, icone: <ClipboardList size={15} />,
      lignes: suivis.filter(p => bilanAFaire(p.bilans, aujourdhui, contextesBilans.get(p.id)))
        .map(p => ({ id: p.id, nom: `${p.prenom} ${p.nom}`, detail: echeanceBilan(p.bilans, aujourdhui, contextesBilans.get(p.id)).libelle })),
    },
    {
      cle: 'renouveler', titre: 'Contrats à renouveler', couleur: AMBRE, icone: <FileClock size={15} />,
      lignes: contratsARenouveler.map(c => ({ id: c.participantId, nom: nomComplet(c.participantId), detail: c.joursRestants < 0 ? `Terminé le ${dateCourte(c.dateFin)}, pas de contrat en cours` : `Fin le ${dateCourte(c.dateFin)}` })),
    },
    {
      cle: 'sansJours', titre: 'Contrats sans jours de séance', couleur: ROUGE, icone: <CalendarX2 size={15} />,
      lignes: contratsSansJours.map(c => ({ id: c.participantId, nom: nomComplet(c.participantId), detail: 'Ne se renouvelle pas' })),
    },
    {
      cle: 'relancer', titre: 'Sans séance depuis 3 semaines', couleur: ENCRE_2, icone: <UserRoundX size={15} />,
      lignes: beneficiairesARelancer(participants, seances).filter(p => idsSuivis.has(p.id)).map(p => {
        const derniere = seances.filter(s => s.participantId === p.id && s.statut === 'realisee').map(s => s.date).sort().at(-1);
        return { id: p.id, nom: `${p.prenom} ${p.nom}`, detail: derniere ? `Dernière le ${dateCourte(derniere)}` : 'Aucune séance' };
      }),
    },
  ];

  const lignesStructures = structures.length > 0
    ? parStructure({ structures, suivis, seances, cours, lignes: lignesCA, participants, aujourdhui })
    : [];

  return (
    <PageWrapper>
      {/* ── En-tête ────────────────────────────────────────────────── */}
      <header className="flex flex-wrap items-end justify-between gap-4 mb-2">
        <div>
          <p className="m-0 text-[13px] font-bold" style={{ color: '#147A64' }}>{MOIS_LONGS[moisIndex]} {annee}</p>
          <h1 className="font-heading font-extrabold m-0 mt-0.5 text-gray-900" style={{ fontSize: 28, letterSpacing: '-0.3px' }}>
            Mes statistiques
          </h1>
          <p className="m-0 mt-1 text-sm text-gray-500">
            {pf.actifs} bénéficiaire{pf.actifs > 1 ? 's' : ''} avec un contrat actif
            {structures.length > 0 && <> · {structures.length} structure{structures.length > 1 ? 's' : ''}</>}
          </p>
        </div>
        <FormulaireObjectifs statsPro={statsPro} onSave={sauvegarder} ouvert={objectifsOuverts} setOuvert={setObjectifsOuverts} />
      </header>

      <BandeauDuMois prenom={prenomPraticien} phrases={phrases} progres={progresRecents.slice(0, 3)} />

      {/* ── Chiffres clés ──────────────────────────────────────────── */}
      <TitreSection detail="Montants HT sauf « À encaisser » (TTC)">Ce mois-ci</TitreSection>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <ChiffreCle
          libelle={`Réalisé en ${moisLong(cleMois)}`}
          valeur={euros(caCourant.total)}
          detail={
            <>
              Fin de mois estimée : <span className="font-semibold text-gray-700">{euros(finDeMoisEstimee)}</span>
              {nbPrevues > 0 && <> avec {nbPrevues} séance{nbPrevues > 1 ? 's' : ''} prévue{nbPrevues > 1 ? 's' : ''}</>}
              {prevision.sansTarif > 0 && <span style={{ color: '#B7791F' }}> · {prevision.sansTarif} sans tarif, non comptée{prevision.sansTarif > 1 ? 's' : ''}</span>}
            </>
          }
          valeurs={ca.slice(0, -1).map(m => m.total)}
        >
          {statsPro.objectifMensuel > 0
            ? <JaugeObjectif realise={caCourant.total} objectif={statsPro.objectifMensuel} libelle="Objectif du mois" />
            : (
              <button onClick={() => setObjectifsOuverts(true)}
                className="mt-3 self-start inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline">
                <Target size={13} /> Fixer un objectif
              </button>
            )}
        </ChiffreCle>

        <ChiffreCle
          libelle="À encaisser"
          valeur={euros(enc.resteDu)}
          detail={enc.nbAttente > 0
            ? `${enc.nbAttente} facture${enc.nbAttente > 1 ? 's' : ''} émise${enc.nbAttente > 1 ? 's' : ''} non réglée${enc.nbAttente > 1 ? 's' : ''}`
            : 'Toutes vos factures émises sont réglées'}
        >
          <div className="mt-2 space-y-1 text-xs">
            {enc.nbEnRetard > 0 && (
              <Link to="/factures" className="block font-medium hover:underline" style={{ color: ROUGE }}>
                dont {euros(enc.enRetard)} en retard ({enc.nbEnRetard} facture{enc.nbEnRetard > 1 ? 's' : ''})
              </Link>
            )}
            {brouillonsAValider.length > 0 && (
              <Link to="/factures/a-valider" className="block font-medium hover:underline" style={{ color: '#B7791F' }}>
                + {euros(montantAValider)} à valider ({brouillonsAValider.length} brouillon{brouillonsAValider.length > 1 ? 's' : ''})
              </Link>
            )}
            {enc.delaiMoyen !== null && <div className="text-gray-500">Payé en {enc.delaiMoyen} jours en moyenne</div>}
          </div>
        </ChiffreCle>

        <ChiffreCle
          libelle={`Heures de séance en ${moisLong(cleMois)}`}
          valeur={formaterHeures(activite.minutes)}
          detail={
            <>
              {ecartMinutes === 0
                ? 'Autant que le mois dernier à la même date'
                : (
                  <>
                    <span className="font-semibold" style={{ color: ecartMinutes > 0 ? VERT_FONCE : undefined }}>
                      {ecartMinutes > 0 ? '+' : '−'}{formaterHeures(Math.abs(ecartMinutes))}
                    </span>{' '}par rapport au mois dernier à la même date
                  </>
                )}
              {activite.minutesPrevues > 0 && <> · {formaterHeures(activite.minutesPrevues)} encore prévues</>}
            </>
          }
          valeurs={sem.slice(0, -1).map(s => s.heures)}
        />

        <ChiffreCle
          libelle="Ce que rapporte une heure de séance"
          valeur={horairePrec === null ? '—' : `${Math.round(horairePrec)} €/h`}
          detail={horairePrec === null
            ? `Pas assez de données pour ${moisLong(clePrec)}`
            : `En ${moisLong(clePrec)} : ${euros(caMoisPrec.total)} pour ${formaterHeures(minutesMoisPrec)} de séance, trajets non comptés`}
          valeurs={horaireTendance}
        />
      </div>

      <div className="mt-5">
        <SectionAFaire groupes={groupesAFaire} />
      </div>

      {/* ── Chiffre d'affaires ─────────────────────────────────────── */}
      <TitreSection detail="12 derniers mois, HT">Chiffre d'affaires</TitreSection>
      <div className="grid gap-4 lg:grid-cols-5">
        <Carte
          className="lg:col-span-3"
          titre="Par mois"
          sousTitre={<Legende elements={[
            { libelle: 'Facturé', couleur: VERT },
            { libelle: 'En préparation', couleur: VERT_PALE },
            ...(statsPro.objectifMensuel > 0 ? [{ libelle: 'Objectif mensuel', couleur: AMBRE, pointille: true }] : []),
          ]} />}
          droite={
            <div className="text-right flex-shrink-0">
              <div className="text-xs text-gray-400">Sur 12 mois</div>
              <div className="text-sm font-bold text-gray-900">{euros(ca.reduce((t, m) => t + m.total, 0))}</div>
              {statsPro.objectifAnnuel > 0 && (() => {
                const depuisJanvier = ca.filter(m => m.mois.startsWith(`${annee}-`)).reduce((t, m) => t + m.total, 0);
                return <div className="text-xs text-gray-400">{annee} : {euros(depuisJanvier)} sur {euros(statsPro.objectifAnnuel)} ({Math.round((depuisJanvier / statsPro.objectifAnnuel) * 100)} %)</div>;
              })()}
            </div>
          }
        >
          <ErrorBoundary>
            <GraphiqueCA mois={ca} objectif={statsPro.objectifMensuel ?? 0} moisCourant={cleMois} />
          </ErrorBoundary>
        </Carte>

        <Carte className="lg:col-span-2" titre="D'où il vient" sousTitre="Factures émises, par origine des bénéficiaires">
          <SectionSourcesCA sources={sources} partPremier={partPremier} />
        </Carte>
      </div>

      {/* ── Temps ──────────────────────────────────────────────────── */}
      <TitreSection detail="Séances individuelles et cours collectifs">Votre temps</TitreSection>
      <div className="grid gap-4 lg:grid-cols-5">
        <Carte
          className="lg:col-span-3"
          titre="Heures de séance par semaine"
          sousTitre={<Legende elements={[
            { libelle: 'Réalisées', couleur: VERT }, { libelle: 'Annulées', couleur: ROUGE_PALE }, { libelle: 'Semaine en cours', couleur: VERT_PALE },
          ]} />}
          droite={
            <div className="text-right flex-shrink-0">
              <div className="text-xs text-gray-400">Présence sur 30 jours</div>
              <div className="text-sm font-bold text-gray-900">{presence.taux === null ? '—' : `${presence.taux} %`}</div>
              {presence.nonPointees > 0 && (
                <Link to="/agenda" className="text-xs font-medium hover:underline" style={{ color: '#B7791F' }}>
                  {presence.nonPointees} séance{presence.nonPointees > 1 ? 's' : ''} à pointer
                </Link>
              )}
            </div>
          }
        >
          <ErrorBoundary>
            <GraphiqueTemps semaines={sem} />
          </ErrorBoundary>
        </Carte>

        <Carte className="lg:col-span-2" titre="Annulations" sousTitre="Séances individuelles des 90 derniers jours">
          <SectionAnnulations a={annul} manqueAGagner={manqueAGagner} />
        </Carte>
      </div>

      {/* ── Bénéficiaires ──────────────────────────────────────────── */}
      <TitreSection detail="Bénéficiaires suivis">Vos bénéficiaires</TitreSection>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Carte titre="Portefeuille" sousTitre="Sur les 90 derniers jours">
          <div className="grid grid-cols-2 gap-x-4 gap-y-5">
            <Mini libelle="Contrat actif" valeur={String(pf.actifs)} />
            <Mini libelle="Ancienneté moyenne" valeur={pf.ancienneteMois === null ? '—' : `${pf.ancienneteMois} mois`} />
            <Mini libelle="Arrivées" valeur={`+${pf.arrivees}`} ton={pf.arrivees > 0 ? VERT_FONCE : undefined} detail="premier contrat" />
            <Mini libelle="Fins de suivi" valeur={String(pf.departs)} detail="dernier contrat terminé" />
          </div>
          <div className="mt-5 pt-4 border-t border-gray-100">
            <div className="flex justify-between text-xs mb-1.5">
              <span className="text-gray-600">Bilans à jour (selon la fréquence de chaque fiche)</span>
              <span className="font-semibold text-gray-800">{bilansAJour} sur {avecContrat.length}</span>
            </div>
            <div className="h-2 rounded-full overflow-hidden" style={{ background: GRIS }}>
              <div className="h-full rounded-full" style={{ width: `${avecContrat.length > 0 ? (bilansAJour / avecContrat.length) * 100 : 0}%`, background: VERT }} />
            </div>
          </div>
        </Carte>

        <Carte titre="Assiduité à surveiller" sousTitre={`Moins de ${SEUIL_ASSIDUITE} % de présence sur 90 jours`}>
          <ErrorBoundary>
            <SectionAssiduite lignes={assiduiteParBeneficiaire(seancesSuivies, aujourdhui)} nomDe={nomDe} />
          </ErrorBoundary>
        </Carte>

        <Carte titre="Résultats des bilans" sousTitre="Entre le premier et le dernier bilan de chaque bénéficiaire">
          <ErrorBoundary>
            <SectionResultats participants={participants} />
          </ErrorBoundary>
        </Carte>
      </div>

      {/* ── Structures ─────────────────────────────────────────────── */}
      {lignesStructures.length > 0 && (
        <>
          <TitreSection detail="Pour rendre compte à chaque structure">Par structure</TitreSection>
          <Carte titre="Activité par origine" sousTitre="Heures et cours du mois en cours, présence sur 90 jours, CA facturé sur 12 mois" className="mb-5">
            <TableauStructures lignes={lignesStructures} />
          </Carte>
        </>
      )}
    </PageWrapper>
  );
}
