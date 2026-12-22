// Portail structure : ce qu'une structure partenaire (association, EHPAD…) voit de ses
// bénéficiaires, par un lien à jeton (api/structure/data.ts, lecture seule).
//
// Refonte du 02/12/2026 (demande de Lorenzo, d'après les retours de Pierre) :
//   - charte d'Horizon (tokens.css), icônes lucide au lieu d'émojis, mise en page en cartes ;
//   - un accueil : indicateurs du mois, prochaines séances, points d'attention, contact ;
//   - séances à venir (titre, horaire, durée des cours de la structure) ;
//   - bilans lus par repère (« dans la norme », « à surveiller », « en difficulté ») avec le point
//     le plus faible et l'évolution depuis le bilan initial, à la place d'un score sur 100 aux
//     plafonds arbitraires. Les niveaux sont calculés côté serveur (src/lib/profilPortail.ts).
// Les calculs vivent dans src/lib/portailStructure.ts et src/lib/profilPortail.ts (testés), les
// vues dans src/pages/portail-structure/.

import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CalendarDays, CloudOff, FileText, LayoutDashboard, Lock, Users } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { fetchStructureData } from '../lib/structureApi';
import { dbToSeance } from '../lib/mappers';
import { useDevice } from '../hooks/useDevice';
import type { Seance, SuiviBilans } from '../types';
import { dateCivileParis } from '../lib/tarifsContrats';
import { contexteBilanPortail, type CoursPortail, type PresencePortail, type ReglageBilansPortail } from '../lib/portailStructure';
import type { BilanPortail } from '../lib/profilPortail';
import { T, moisLong } from './portail-structure/style';
// Le préambule de Tailwind met `img` et `svg` en `display: block` : un pictogramme posé dans un bloc
// `text-align: center` reste collé à gauche (« décalage du logo » au chargement, signalé le
// 03/12/2026). D'où `margin: auto` sur ceux qu'on veut centrés.
import type { BeneficiairePortail, DocumentPortail, DonneesPortail, PraticienPortail } from './portail-structure/donnees';
import { VueAccueil } from './portail-structure/VueAccueil';
import { VueBeneficiaires } from './portail-structure/VueBeneficiaires';
import { FicheBeneficiaire } from './portail-structure/FicheBeneficiaire';
import { VueDocuments, VueSeances } from './portail-structure/VueSeances';

type Onglet = 'accueil' | 'beneficiaires' | 'seances' | 'documents';

// Icône d'Horizon (fond vert) : logo-horizon.svg est l'ancien pictogramme, logo-horizon.png le logo
// en blanc pour fond sombre.
const ICONE_HORIZON = '/icon-horizon.png.png';

const ONGLETS: { id: Onglet; label: string; icone: LucideIcon }[] = [
  { id: 'accueil', label: 'Accueil', icone: LayoutDashboard },
  { id: 'beneficiaires', label: 'Bénéficiaires', icone: Users },
  { id: 'seances', label: 'Séances', icone: CalendarDays },
  { id: 'documents', label: 'Documents', icone: FileText },
];

interface Chargees {
  structureNom: string;
  praticien: PraticienPortail | null;
  beneficiaires: BeneficiairePortail[];
  seances: Seance[];
  cours: CoursPortail[];
  presences: PresencePortail[];
  documents: DocumentPortail[];
  reglages: ReadonlyMap<string, ReglageBilansPortail>;
  bilansPlanifies: ReadonlyMap<string, string[]>;
}

type Ligne = Record<string, unknown>;
const texte = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

function lireBeneficiaire(row: Ligne): BeneficiairePortail {
  const programmes = (Array.isArray(row.programmes) ? row.programmes : []) as Ligne[];
  return {
    id: String(row.id),
    prenom: texte(row.prenom) ?? '',
    nom: texte(row.nom) ?? '',
    dateNaissance: texte(row.date_naissance),
    dateCreation: texte(row.date_creation),
    archive: row.archive === true,
    bilans: (Array.isArray(row.bilans) ? row.bilans : []) as BilanPortail[],
    programmes: programmes.map(p => ({
      id: String(p.id),
      titre: texte(p.titre) ?? texte(p.nom) ?? 'Programme',
      objectif: texte(p.objectif),
      actif: p.actif === true,
      dateCreation: texte(p.date_creation) ?? '',
    })),
  };
}

export default function PortailStructure() {
  const { token, patientId } = useParams<{ token: string; patientId?: string }>();
  const { isMobile } = useDevice();
  const [donnees, setDonnees] = useState<Chargees | null>(null);
  // Sans jeton dans l'adresse, rien à charger : l'erreur est l'état de départ.
  const [etat, setEtat] = useState<'chargement' | 'ok' | 'refuse' | 'indisponible'>(token ? 'chargement' : 'refuse');
  const [onglet, setOnglet] = useState<Onglet>('accueil');
  const [ouvert, setOuvert] = useState<string | null>(patientId ?? null);
  // Jour civil à Paris : toISOString (UTC) changeait de mois une heure trop tôt la nuit du 1er.
  const aujourdhui = dateCivileParis();

  useEffect(() => {
    if (!token) return;
    let annule = false;
    // Le jeton est vérifié côté serveur (clé service_role) et chaque accès est journalisé.
    fetchStructureData(token).then(r => {
      if (annule) return;
      if (!r.ok) { setEtat(r.motif); return; }
      const d = r.data;
      const planifies = new Map<string, string[]>();
      for (const b of d.bilansPlanifies ?? []) planifies.set(b.participant_id, [...(planifies.get(b.participant_id) ?? []), b.date]);
      setDonnees({
        structureNom: d.structure.nom,
        praticien: d.praticien,
        beneficiaires: (d.participants ?? []).map(lireBeneficiaire),
        seances: (d.seances ?? []).map(dbToSeance),
        cours: (d.cours ?? []).map(c => ({ id: c.id, date: c.date, statut: c.statut, titre: c.titre ?? undefined, heureDebut: c.heure_debut, dureeMinutes: c.duree_minutes })),
        presences: (d.presences ?? []).map(x => ({ coursId: x.cours_id, participantId: x.participant_id, statutPresence: x.statut_presence })),
        documents: (d.documents ?? []).map(x => ({
          id: String(x.id), participantId: texte(x.participant_id), type: texte(x.type_document),
          contenu: texte(x.contenu) ?? '', date: texte(x.date_document),
        })),
        reglages: new Map((d.suiviBilans ?? []).map(r2 => {
          // Même lecture que dbToBilansAuto (src/lib/mappers.ts) : sans valeur, « réguliers ».
          const suivi: SuiviBilans = r2.suivi === 'ponctuel' || r2.suivi === 'aucun' ? r2.suivi : 'regulier';
          return [r2.participant_id, { suivi, frequenceMois: r2.frequence_mois ?? undefined, datePonctuel: r2.date_ponctuel ?? undefined }];
        })),
        bilansPlanifies: planifies,
      });
      setEtat('ok');
    }).catch(() => { if (!annule) setEtat('indisponible'); });
    return () => { annule = true; };
  }, [token]);

  const d: DonneesPortail | null = useMemo(() => {
    if (!donnees) return null;
    const noms = new Map(donnees.beneficiaires.map(b => [b.id, `${b.prenom} ${b.nom}`.trim()]));
    return {
      aujourdhui,
      structureNom: donnees.structureNom,
      praticien: donnees.praticien,
      beneficiaires: donnees.beneficiaires,
      seances: donnees.seances,
      cours: donnees.cours,
      presences: donnees.presences,
      documents: donnees.documents,
      // Rappel de bilan : la règle de tout Horizon (fréquence de la fiche, ponctuel ou aucun, bilan planifié).
      contexteDe: b => contexteBilanPortail(b.archive, donnees.reglages.get(b.id), donnees.bilansPlanifies.get(b.id) ?? [], aujourdhui),
      nomDe: id => noms.get(id) ?? '—',
    };
  }, [donnees, aujourdhui]);

  if (etat === 'chargement') {
    return (
      <div style={{ minHeight: '100vh', background: T.fond, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: T.police }}>
        <div style={{ textAlign: 'center', color: T.encre2 }}>
          <img src={ICONE_HORIZON} alt="" width={44} height={44} style={{ display: 'block', margin: '0 auto 12px', borderRadius: 12 }} />
          <div style={{ fontSize: 15, fontWeight: 600 }}>Chargement…</div>
        </div>
      </div>
    );
  }

  if (etat !== 'ok' || !d) {
    const refuse = etat === 'refuse';
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: T.police, background: T.fond, padding: 20 }}>
        <div style={{ textAlign: 'center', maxWidth: 360, background: T.surface, borderRadius: 12, border: `1px solid ${T.trait}`, padding: '32px 24px', boxShadow: T.ombre }}>
          {refuse
            ? <Lock size={32} style={{ display: 'block', margin: '0 auto 12px', color: T.encre2 }} aria-hidden="true" />
            : <CloudOff size={32} style={{ display: 'block', margin: '0 auto 12px', color: T.encre2 }} aria-hidden="true" />}
          <div style={{ fontSize: 20, fontWeight: 700, color: T.encre, marginBottom: 8 }}>{refuse ? 'Accès non autorisé' : 'Suivi momentanément indisponible'}</div>
          <div style={{ fontSize: 14, color: T.encre2, lineHeight: 1.6 }}>
            {refuse
              ? <>Ce lien est invalide ou a expiré.<br />Contactez votre enseignant APA.</>
              : <>Votre lien fonctionne toujours. Vérifiez votre connexion et réessayez dans un instant.</>}
          </div>
          {!refuse && (
            <button type="button" onClick={() => window.location.reload()}
              style={{ marginTop: 18, height: 44, padding: '0 22px', borderRadius: 10, border: 'none', background: '#147A64', color: 'white', fontFamily: T.police, fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>
              Réessayer
            </button>
          )}
        </div>
      </div>
    );
  }

  const beneficiaireOuvert = ouvert ? d.beneficiaires.find(b => b.id === ouvert) ?? null : null;
  const ouvrir = (id: string) => { setOuvert(id); window.scrollTo(0, 0); };
  const changerOnglet = (o: Onglet) => { setOnglet(o); setOuvert(null); window.scrollTo(0, 0); };
  const actif: Onglet = beneficiaireOuvert ? 'beneficiaires' : onglet;

  const entete = (
    <header style={{ background: T.surface, borderBottom: `1px solid ${T.trait}`, position: 'sticky', top: 0, zIndex: 20 }}>
      <div style={{ maxWidth: 1120, margin: '0 auto', padding: isMobile ? '12px 16px' : '16px 24px 0' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <img src={ICONE_HORIZON} alt="Horizon" width={isMobile ? 36 : 44} height={isMobile ? 36 : 44} style={{ flexShrink: 0, borderRadius: isMobile ? 10 : 12 }} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: isMobile ? 16 : 20, fontWeight: 800, color: T.encre, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.structureNom}</div>
            <div style={{ fontSize: 12, color: T.encre2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              Suivi en activité physique adaptée{d.praticien ? ` · ${d.praticien.prenom} ${d.praticien.nom}` : ''}
            </div>
          </div>
          {!isMobile && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: T.encre2, flexShrink: 0 }}>
              <Lock size={12} aria-hidden="true" /> Lecture seule · {moisLong(aujourdhui.slice(0, 7))}
            </div>
          )}
        </div>
        {!isMobile && (
          <nav aria-label="Rubriques" style={{ display: 'flex', gap: 4, marginTop: 12 }}>
            {ONGLETS.map(o => (
              <button key={o.id} type="button" onClick={() => changerOnglet(o.id)} aria-current={actif === o.id ? 'page' : undefined} style={{
                display: 'inline-flex', alignItems: 'center', gap: 6, padding: '10px 14px', background: 'none', border: 'none', cursor: 'pointer',
                borderBottom: `2px solid ${actif === o.id ? T.action : 'transparent'}`, color: actif === o.id ? T.action : T.encre2,
                fontSize: 14, fontWeight: actif === o.id ? 700 : 500, fontFamily: 'inherit',
              }}>
                <o.icone size={16} aria-hidden="true" /> {o.label}
              </button>
            ))}
          </nav>
        )}
      </div>
    </header>
  );

  const barreBas = isMobile && (
    <nav aria-label="Rubriques" style={{
      position: 'fixed', bottom: 0, left: 0, right: 0, zIndex: 30, background: T.surface, borderTop: `1px solid ${T.trait}`,
      display: 'grid', gridTemplateColumns: `repeat(${ONGLETS.length}, 1fr)`, padding: '6px 0 calc(6px + env(safe-area-inset-bottom))',
      boxShadow: '0 -2px 12px rgba(13,43,43,0.06)',
    }}>
      {ONGLETS.map(o => (
        <button key={o.id} type="button" onClick={() => changerOnglet(o.id)} aria-current={actif === o.id ? 'page' : undefined} style={{
          display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, background: 'none', border: 'none', cursor: 'pointer',
          color: actif === o.id ? T.action : T.encre2, fontSize: 11, fontWeight: actif === o.id ? 700 : 500, padding: '4px 0', fontFamily: 'inherit',
        }}>
          <o.icone size={20} aria-hidden="true" /> {o.label}
        </button>
      ))}
    </nav>
  );

  let contenu;
  if (beneficiaireOuvert) {
    contenu = <FicheBeneficiaire b={beneficiaireOuvert} d={d} isMobile={isMobile} onRetour={() => { setOuvert(null); setOnglet('beneficiaires'); }} />;
  } else if (onglet === 'beneficiaires') {
    contenu = <VueBeneficiaires d={d} isMobile={isMobile} onOuvrir={ouvrir} />;
  } else if (onglet === 'seances') {
    contenu = <VueSeances d={d} isMobile={isMobile} />;
  } else if (onglet === 'documents') {
    contenu = <VueDocuments d={d} />;
  } else {
    contenu = <VueAccueil d={d} isMobile={isMobile} onOuvrir={ouvrir} onVoirSeances={() => changerOnglet('seances')} />;
  }

  return (
    <div style={{ background: T.fond, minHeight: '100vh', fontFamily: T.police, color: T.encre }}>
      {entete}
      <main style={{ maxWidth: 1120, margin: '0 auto', padding: isMobile ? '16px 16px 96px' : '24px 24px 48px' }}>
        {contenu}
      </main>
      {barreBas}
    </div>
  );
}
