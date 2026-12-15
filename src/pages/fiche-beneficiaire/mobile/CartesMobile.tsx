import { useState } from 'react';
import { IconMail, IconMapPin, IconPhone, IconShieldCheck, type TablerIcon } from '@tabler/icons-react';
import type { Participant } from '../../../types';
import { lienItineraire, METHODE_LABEL } from '../../../lib/ficheBeneficiaire';

// Informations d'identité sorties de l'en-tête sur téléphone (15/12/2026).

export function CarteCoordonnees({ participant, geocodeParticipant }: {
  participant: Participant;
  geocodeParticipant: (participantId: string) => void;
}) {
  const [localisation, setLocalisation] = useState(false);
  const itineraire = lienItineraire(participant);
  const rgpd = participant.rgpd;
  if (!participant.telephone && !participant.email && !itineraire && !rgpd?.consentementObtenu) return null;
  return (
    <section aria-labelledby="f-coordonnees" className="carte-fiche bg-white">
      <h2 id="f-coordonnees" className="titre-fiche mb-1">Coordonnées</h2>
      {participant.telephone && <Ligne Icone={IconPhone} href={`tel:${participant.telephone}`}>{participant.telephone}</Ligne>}
      {participant.email && <Ligne Icone={IconMail} href={`mailto:${participant.email}`}>{participant.email}</Ligne>}
      {itineraire && (
        <Ligne Icone={IconMapPin} href={itineraire} externe>
          {participant.adresseRue}<br />{participant.adresseCodePostal} {participant.adresseVille}
        </Ligne>
      )}
      {itineraire && !participant.coordonnees && (
        <button type="button" disabled={localisation} className="ml-8 text-sm font-bold text-primary disabled:opacity-60"
          onClick={() => { setLocalisation(true); geocodeParticipant(participant.id); setTimeout(() => setLocalisation(false), 4000); }}>
          {localisation ? 'Localisation…' : 'Localiser sur la carte'}
        </button>
      )}
      {rgpd?.consentementObtenu && (
        <Ligne Icone={IconShieldCheck}>Consentement RGPD {METHODE_LABEL[rgpd.methodeConsentement] ?? 'recueilli'}</Ligne>
      )}
    </section>
  );
}

function Ligne({ Icone, href, externe, children }: { Icone: TablerIcon; href?: string; externe?: boolean; children: React.ReactNode }) {
  const classes = 'flex items-center gap-3 min-h-[44px] py-1.5 text-[15px] leading-snug';
  const contenu = (
    <>
      <Icone size={20} aria-hidden="true" className="flex-shrink-0" style={{ color: '#1A9A7F' }} />
      <span className="min-w-0" style={{ color: 'var(--encre)', overflowWrap: 'anywhere' }}>{children}</span>
    </>
  );
  return href
    ? <a href={href} className={classes} {...(externe ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{contenu}</a>
    : <div className={classes}>{contenu}</div>;
}

export function CarteReperes({ participant, imc }: { participant: Participant; imc: number | null }) {
  const reperes = [
    { terme: 'Né(e) le', valeur: participant.dateNaissance && new Date(participant.dateNaissance + 'T12:00').toLocaleDateString('fr-FR') },
    { terme: 'Taille', valeur: participant.taille && `${participant.taille} cm` },
    { terme: 'Poids', valeur: participant.poids && `${participant.poids} kg` },
    // Valeur seule, sans classification : décision du 25/11/2026 (l'écran peut être vu en entretien).
    { terme: 'IMC', valeur: imc && String(imc).replace('.', ',') },
  ].filter(r => r.valeur);
  if (reperes.length === 0) return null;
  return (
    <section aria-labelledby="f-reperes" className="carte-fiche bg-white">
      <h2 id="f-reperes" className="titre-fiche mb-3">Repères</h2>
      <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-3">
        {reperes.map(r => (
          <div key={r.terme}>
            <dt className="text-[13px]" style={{ color: 'var(--encre-2)' }}>{r.terme}</dt>
            <dd className="m-0 text-base font-extrabold" style={{ color: 'var(--encre)' }}>{r.valeur}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
