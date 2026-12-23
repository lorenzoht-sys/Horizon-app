import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { MapPin, RefreshCw, Phone, Mail, ShieldCheck, Clock, Building2 } from 'lucide-react';
import type { Bilan, Participant, Structure } from '../../types';
import type { BrouillonBilan } from '../../hooks/useBrouillonBilan';
import { TAG_CONFIG } from '../../data/profiles';
import { bilanASignaler, echeanceBilan, type ContexteBilan } from '../../lib/tableauDeBord';
import { formatDateLongue, METHODE_LABEL } from '../../lib/ficheBeneficiaire';
import { PROFILS_HANDICAP } from './profilsHandicap';

// Nom, badges, coordonnées, échéances et contre-indications, en tête de fiche.
export function IdentiteBeneficiaire({
  participant, age, imc, hasAddress, contreIndicationsTexte, structures,
  today, contexteBilan, brouillon, latestBilan, geocodeParticipant, onRgpd, onNouveauBilan,
}: {
  participant: Participant;
  age: string;
  imc: number | null;
  hasAddress: boolean;
  contreIndicationsTexte: string | null;
  structures: Structure[];
  today: string;
  contexteBilan: ContexteBilan | undefined;
  brouillon: BrouillonBilan | null;
  latestBilan: Bilan | null;
  geocodeParticipant: (participantId: string) => void;
  onRgpd: () => void;
  onNouveauBilan: () => void;
}) {
  const [geocoding, setGeocoding] = useState(false);

  function handleGeocode() {
    setGeocoding(true);
    geocodeParticipant(participant.id);
    setTimeout(() => setGeocoding(false), 4000);
  }

  return (
    <div className="flex-1 min-w-0">
      <div className="flex items-center gap-2 flex-wrap">
        <h1 className="font-heading font-bold text-gray-900 text-xl leading-tight">
          {participant.prenom} {participant.nom}
        </h1>
        {participant.tags?.includes('senior') && (
          <span className="text-[12px] font-medium px-2.5 py-0.5 rounded-full" style={{ background: '#E6F1FB', color: '#185FA5' }}>
            Sénior
          </span>
        )}
        {participant.tags?.includes('chronique') && (
          <span className="text-[12px] font-medium px-2.5 py-0.5 rounded-full" style={{ background: '#E1F5EE', color: '#0F6E56' }}>
            Pathologie chronique
          </span>
        )}
        {participant.tags?.filter(t => t in TAG_CONFIG && t !== 'senior' && t !== 'chronique').map(tag => (
          <span key={tag}
            className="text-[12px] font-medium px-2.5 py-0.5 rounded-full text-white"
            style={{ background: TAG_CONFIG[tag].color }}
          >
            {TAG_CONFIG[tag].emoji} {TAG_CONFIG[tag].label}
          </span>
        ))}
        {contreIndicationsTexte && (
          <span className="inline-flex items-center gap-1 text-[12px] font-medium px-2.5 py-0.5 rounded-full" style={{ background: '#FCEBEB', color: '#A32D2D' }}>
            ⚠️ CI active
          </span>
        )}
        {participant.profilHandicap && (() => {
          const ph = PROFILS_HANDICAP.find(x => x.id === participant.profilHandicap);
          return ph ? (
            <span className="text-[12px] font-medium px-2.5 py-0.5 rounded-full" style={{ background: '#F0F4F4', color: '#0D5050' }}>
              {ph.emoji} {ph.label}
            </span>
          ) : null;
        })()}
        {!participant.rgpd?.consentementObtenu && (
          <button
            onClick={onRgpd}
            className="inline-flex items-center gap-0.5 text-[11px] font-bold px-2 py-0.5 rounded-full border transition-colors hover:bg-red-light"
            style={{ borderColor: '#E24B4A', color: '#E24B4A' }}
          >
            RGPD ⚠
          </button>
        )}
      </div>

      <div className="flex items-center gap-1.5 flex-wrap mt-1 text-[13px] text-gray-500">
        <span>
          {age} · né(e) le {new Date(participant.dateNaissance).toLocaleDateString('fr-FR')}
        </span>
        {participant.taille && <><span className="text-gray-300">·</span><span>{participant.taille} cm</span></>}
        {participant.poids && <><span className="text-gray-300">·</span><span>{participant.poids} kg</span></>}
        {imc && <><span className="text-gray-300">·</span><span>IMC {imc}</span></>}
        {participant.telephone && (
          <>
            <span className="text-gray-300">·</span>
            <a
              href={`tel:${participant.telephone}`}
              className="hover:text-gray-800 transition-colors"
              style={{ whiteSpace: 'nowrap', display: 'inline-block', maxWidth: '100%' }}
            >
              <Phone size={12} className="inline -mt-0.5 mr-1" style={{ color: 'var(--color-teal)' }} aria-hidden="true" />{participant.telephone}
            </a>
          </>
        )}
        {participant.email && (
          <>
            <span className="text-gray-300">·</span>
            <span className="inline-flex items-center gap-1"><Mail size={12} style={{ color: 'var(--color-teal)' }} aria-hidden="true" />{participant.email}</span>
          </>
        )}
        {hasAddress && (
          <>
            <span className="text-gray-300">·</span>
            <a
              href={`https://maps.google.com/?q=${encodeURIComponent(`${participant.adresseRue}, ${participant.adresseCodePostal} ${participant.adresseVille}`)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-gray-800 transition-colors inline-flex items-center gap-1"
            >
              <MapPin size={12} style={{ color: 'var(--color-teal)' }} aria-hidden="true" />{participant.adresseRue}, {participant.adresseCodePostal} {participant.adresseVille}
              {participant.coordonnees
                ? <MapPin size={10} className="text-green-500" />
                : !geocoding
                  ? <button onClick={e => { e.preventDefault(); handleGeocode(); }} className="text-[#2BBFBF] underline text-[11px]">Localiser</button>
                  : <RefreshCw size={10} className="animate-spin" style={{ color: 'var(--color-teal)' }} />
              }
            </a>
          </>
        )}
        {participant.rgpd?.consentementObtenu && (
          <><span className="text-gray-300">·</span>
          <span className="text-[12px] inline-flex items-center gap-1" style={{ color: '#0F6E56' }}>
            <ShieldCheck size={12} aria-hidden="true" /> Consentement {METHODE_LABEL[participant.rgpd.methodeConsentement] ?? ''}
          </span></>
        )}
      </div>

      {/* Échéances (refonte du 23/11/2026) : bilan à prévoir et bilan commencé, sur une
          ligne et dans les mêmes pastilles. Même règle que le tableau de bord (useContextesBilans). */}
      <PastillesEcheances
        participant={participant}
        today={today}
        contexteBilan={contexteBilan}
        brouillon={brouillon}
        latestBilan={latestBilan}
        onNouveauBilan={onNouveauBilan}
      />

      {participant.structureId && (() => {
        const str = structures.find(s => s.id === participant.structureId);
        return str ? (
          <div className="mt-1.5">
            <Link
              to={`/structures/${str.id}`}
              className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full hover:opacity-80 transition-opacity"
              style={{ background: '#EEF2FF', color: '#4F46E5' }}
            >
              <Building2 size={11} aria-hidden="true" /> {str.nom}
            </Link>
          </div>
        ) : null;
      })()}

      {participant.contexteClinic && (
        <p className="mt-1 text-[12px] text-gray-400 italic">"{participant.contexteClinic}"</p>
      )}

      {contreIndicationsTexte && (
        <div className="mt-2 flex items-start gap-2 rounded-lg px-3 py-2" style={{ background: '#FCEBEB' }}>
          <span className="flex-shrink-0 text-sm">⚠️</span>
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wide" style={{ color: '#A32D2D' }}>Contre-indications à l'effort</span>
            <p className="text-[12px] mt-0.5 leading-relaxed" style={{ color: '#A32D2D' }}>{contreIndicationsTexte}</p>
          </div>
        </div>
      )}
    </div>
  );
}

function PastillesEcheances({ participant, today, contexteBilan, brouillon, latestBilan, onNouveauBilan }: {
  participant: Participant;
  today: string;
  contexteBilan: ContexteBilan | undefined;
  brouillon: BrouillonBilan | null;
  latestBilan: Bilan | null;
  onNouveauBilan: () => void;
}) {
  const navigate = useNavigate();
  const echeance = echeanceBilan(participant.bilans, today, contexteBilan);
  const aPrevoir = bilanASignaler(echeance.etat);
  // Bilan posé dans l'agenda : on ouvre son jour, pour le confirmer, le déplacer ou l'annuler.
  const dateAgenda = echeance.etat === 'a_confirmer' ? contexteBilan?.aConfirmer : echeance.etat === 'planifie' ? contexteBilan?.prochainPlanifie : null;
  if (!aPrevoir && !brouillon && !latestBilan) return null;
  return (
    <div className="mt-2.5 flex flex-wrap gap-2">
      {aPrevoir ? (
        <button
          onClick={() => navigate(dateAgenda ? `/agenda-v2?date=${dateAgenda}` : '/agenda-v2')}
          className="inline-flex items-center gap-2 text-[12px] font-bold px-3 py-1.5 rounded-[10px] hover:opacity-90 transition-opacity"
          style={echeance.etat === 'bientot' || echeance.etat === 'planifie' ? { background: '#E6F5F1', color: '#147A64' } : { background: '#FEF5E7', color: '#8A5300' }}
        >
          <Clock size={13} aria-hidden="true" />
          {echeance.etat === 'initial' ? 'Bilan initial à faire' : `Prochain bilan : ${echeance.libelle.toLowerCase()}`}
        </button>
      ) : latestBilan && (
        <span className="inline-flex items-center gap-2 text-[12px] font-semibold px-3 py-1.5 rounded-[10px]" style={{ background: '#F5F9FB', color: 'var(--color-ink-2)' }}>
          <Clock size={13} aria-hidden="true" />
          Dernier bilan : {formatDateLongue(latestBilan.date)}{echeance.etat === 'aucun' ? '' : ` · prochain ${echeance.libelle.toLowerCase()}`}
        </span>
      )}
      {brouillon && (
        <button
          onClick={onNouveauBilan}
          className="inline-flex items-center gap-2.5 text-[12px] font-bold px-3 py-1.5 rounded-[10px] hover:opacity-90 transition-opacity"
          style={{ background: '#F5F9FB', color: 'var(--color-ink)' }}
        >
          <span className="w-[60px] h-1.5 rounded-full overflow-hidden" style={{ background: '#E2EEEE' }} aria-hidden="true">
            <span className="h-full rounded-full block" style={{ width: `${Math.max(brouillon.completionPct, 8)}%`, background: 'var(--color-teal)' }} />
          </span>
          Bilan commencé, étape {brouillon.etapeActuelle + 1} · Reprendre →
        </button>
      )}
    </div>
  );
}
