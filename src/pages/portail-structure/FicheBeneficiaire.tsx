import { ArrowDownRight, ArrowLeft, ArrowRight, ArrowUpRight, CalendarClock, ClipboardList, Download, Dumbbell, FileText, Info, Target } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { bilansReperes, entreesSuivi, jourLocal, libelleProchainBilan, seancesAVenir, statutBeneficiaire, tauxPresence, type EtatSuivi } from '../../lib/portailStructure';
import { LIBELLE_NIVEAU, REPERES, evolutionParRepere, niveauDeNote, pointsFaibles, type Evolution } from '../../lib/profilPortail';
import { libelleAge } from '../../lib/age';
import { Avatar, Carte, Pastille, PaveDate, Vide } from './communs';
import { COULEURS_NIVEAU, COULEURS_TON, T, dateCourte, dateLongue, dureeTexte, moisLong, styleBoutonLien } from './style';
import { LIBELLES_DOCUMENTS, telechargerDocument, type BeneficiairePortail, type DonneesPortail } from './donnees';

const EVOLUTION: Record<Evolution, { icone: LucideIcon; texte: string; couleur: string }> = {
  mieux: { icone: ArrowUpRight, texte: 'En progrès', couleur: '#147A64' },
  stable: { icone: ArrowRight, texte: 'Stable', couleur: '#5A6B7A' },
  moins_bien: { icone: ArrowDownRight, texte: 'En baisse', couleur: '#B42318' },
};

const COULEUR_JOUR: Record<EtatSuivi, { fond: string; texte: string; libelle: string }> = {
  present: { fond: '#1CA48C', texte: '#FFFFFF', libelle: 'Présent' },
  absent: { fond: '#FEF0EF', texte: '#B42318', libelle: 'Absent' },
  excuse: { fond: '#FEF5E7', texte: '#8A5300', libelle: 'Excusé' },
  annule: { fond: '#F2F4F6', texte: '#5A6B7A', libelle: 'Annulée' },
  prevu: { fond: '#EAF2FA', texte: '#1A5F9E', libelle: 'Prévue' },
};

function CarteBilan({ b, d }: { b: BeneficiairePortail; d: DonneesPortail }) {
  const { initial, dernier } = bilansReperes(b.bilans);
  const prochain = libelleProchainBilan(b.bilans, d.aujourdhui, d.contexteDe(b));
  if (!initial) {
    return (
      <Carte titre="Bilan" icone={ClipboardList}>
        <Vide icone={ClipboardList} texte="Pas encore de bilan. Le bilan initial mesurera les capacités de départ et fixera les objectifs." />
        {prochain && <div style={{ fontSize: 12, color: T.encre2, textAlign: 'center' }}>{prochain}</div>}
      </Carte>
    );
  }
  const bilan = dernier ?? initial;
  const evolution = dernier ? evolutionParRepere(initial.profil, dernier.profil) : {};
  const faibles = pointsFaibles(bilan.profil);
  const mesures = REPERES.filter(r => bilan.profil[r.cle] != null);

  return (
    <Carte titre={dernier ? 'Évolution depuis le bilan initial' : 'Bilan initial'} icone={ClipboardList}>
      <div style={{ fontSize: 13, color: T.encre2, marginBottom: 12, lineHeight: 1.5 }}>
        {dernier
          ? <>Dernier bilan le {dateLongue(dernier.date)}, comparé au bilan initial du {dateLongue(initial.date)}.</>
          : <>Réalisé le {dateLongue(initial.date)} : c'est le point de départ. La progression sera mesurée au prochain bilan.</>}
      </div>

      {faibles.length > 0 && (
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', background: '#FEF5E7', borderRadius: 8, padding: '10px 12px', marginBottom: 12 }}>
          <Target size={16} style={{ color: '#8A5300', flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
          <div style={{ fontSize: 13, color: '#5C3A00', lineHeight: 1.5 }}>
            <strong>À travailler en priorité : </strong>
            {faibles.map(c => REPERES.find(r => r.cle === c)!.libelle.toLowerCase()).join(', ')}.
          </div>
        </div>
      )}

      {mesures.length === 0 ? (
        <div style={{ fontSize: 13, color: T.encre2 }}>Ce bilan ne comporte pas de test de condition physique.</div>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {mesures.map(r => {
            const niveau = niveauDeNote(bilan.profil[r.cle]!);
            const evo = evolution[r.cle];
            const E = evo ? EVOLUTION[evo] : null;
            return (
              <li key={r.cle} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderTop: `1px solid ${T.trait}` }}>
                <span style={{ flex: 1, minWidth: 0, fontSize: 14, color: T.encre }}>{r.libelle}</span>
                {E && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, fontSize: 12, fontWeight: 600, color: E.couleur }}>
                    <E.icone size={14} aria-hidden="true" />{E.texte}
                  </span>
                )}
                <Pastille texte={LIBELLE_NIVEAU[niveau]} couleur={COULEURS_NIVEAU[niveau].texte} fond={COULEURS_NIVEAU[niveau].fond} />
              </li>
            );
          })}
        </ul>
      )}

      <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start', fontSize: 11, color: T.encre2, marginTop: 12, lineHeight: 1.5 }}>
        <Info size={12} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
        Niveaux tirés de tests standardisés, comparés aux repères habituels pour les 60-80 ans. Les mesures détaillées restent dans le dossier de l'enseignant APA.
      </div>
      {prochain && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: T.encre, marginTop: 12, paddingTop: 12, borderTop: `1px solid ${T.trait}` }}>
          <CalendarClock size={14} style={{ color: T.action }} aria-hidden="true" /> {prochain}
        </div>
      )}
    </Carte>
  );
}

function CarteSeances({ b, d }: { b: BeneficiairePortail; d: DonneesPortail }) {
  const entrees = entreesSuivi(b.id, d.seances, d.cours, d.presences);
  const aVenir = b.archive ? [] : seancesAVenir(d.aujourdhui, d.seances, d.cours, d.presences, b.id).slice(0, 3);
  const mois = d.aujourdhui.slice(0, 7);
  const duMois = entrees.filter(e => e.date.startsWith(mois));
  const presentsMois = duMois.filter(e => e.etat === 'present').length;
  const tauxMois = tauxPresence(duMois);
  const tauxTotal = tauxPresence(entrees);

  // Deux dernières semaines, du lundi au dimanche.
  const ajd = new Date(`${d.aujourdhui}T12:00`);
  const lundi = new Date(ajd); lundi.setDate(ajd.getDate() - ((ajd.getDay() + 6) % 7));
  const semaines = [1, 0].map(i => Array.from({ length: 7 }, (_, j) => {
    const jour = new Date(lundi); jour.setDate(lundi.getDate() - i * 7 + j);
    const iso = jourLocal(jour);
    const du = entrees.filter(e => e.date === iso);
    const e = du.find(x => x.etat === 'present') ?? du.find(x => x.etat !== 'prevu') ?? du[0] ?? null;
    return { iso, etat: e?.etat ?? null, jour: jour.getDate() };
  }));

  return (
    <Carte titre="Séances" icone={CalendarClock}>
      {aVenir.length > 0 && (
        <div style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: T.encre2, marginBottom: 8 }}>À venir</div>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {aVenir.map(s => (
              <li key={s.cle} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <PaveDate iso={s.date} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 600, color: T.encre }}>{s.nature === 'collective' ? s.titre : 'Séance individuelle'}</div>
                  <div style={{ fontSize: 12, color: T.encre2 }}>{[dateCourte(s.date), s.heure, dureeTexte(s.dureeMinutes)].filter(Boolean).join(' · ')}</div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div style={{ fontSize: 12, fontWeight: 700, color: T.encre2, marginBottom: 8 }}>Deux dernières semaines</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 4, marginBottom: 4 }}>
        {['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((j, i) => <div key={i} style={{ textAlign: 'center', fontSize: 11, color: T.encre2 }}>{j}</div>)}
        {semaines.flat().map(c => {
          const style = c.etat ? COULEUR_JOUR[c.etat] : null;
          const futur = c.iso > d.aujourdhui;
          return (
            <div key={c.iso} title={style ? `${dateCourte(c.iso)} : ${style.libelle}` : dateCourte(c.iso)} style={{
              height: 32, borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: style ? 700 : 500,
              background: style ? style.fond : futur ? 'transparent' : T.surfaceDouce, color: style ? style.texte : '#9DAFC0',
              outline: c.iso === d.aujourdhui ? `2px solid ${T.action}` : 'none', outlineOffset: -2,
            }}>{c.jour}</div>
          );
        })}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, fontSize: 11, color: T.encre2, margin: '8px 0 12px' }}>
        {(['present', 'absent', 'excuse', 'prevu'] as const).map(e => (
          <span key={e} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <span style={{ width: 10, height: 10, borderRadius: 3, background: COULEUR_JOUR[e].fond, border: `1px solid ${COULEUR_JOUR[e].texte}33` }} aria-hidden="true" />
            {COULEUR_JOUR[e].libelle}
          </span>
        ))}
      </div>
      <div style={{ fontSize: 13, color: T.encre, paddingTop: 12, borderTop: `1px solid ${T.trait}` }}>
        {moisLong(mois)} : <strong>{presentsMois}</strong> séance{presentsMois !== 1 ? 's' : ''} suivie{presentsMois !== 1 ? 's' : ''}
        {tauxMois != null && <> · présence <strong>{tauxMois} %</strong></>}
        {tauxTotal != null && <span style={{ color: T.encre2 }}> (depuis le début : {tauxTotal} %)</span>}
      </div>
    </Carte>
  );
}

export function FicheBeneficiaire({ b, d, isMobile, onRetour }: { b: BeneficiairePortail; d: DonneesPortail; isMobile: boolean; onRetour: () => void }) {
  const statut = statutBeneficiaire(b.bilans, d.aujourdhui, d.contexteDe(b));
  const ton = COULEURS_TON[b.archive ? 'neutre' : statut.ton];
  const programme = b.programmes.filter(p => p.actif).sort((x, y) => y.dateCreation.localeCompare(x.dateCreation))[0] ?? null;
  const documents = d.documents.filter(x => x.participantId === b.id);

  const carteProgramme = (
    <Carte titre="Programme en cours" icone={Dumbbell}>
      {programme ? (
        <>
          <div style={{ fontSize: 15, fontWeight: 700, color: T.encre }}>{programme.titre}</div>
          {programme.objectif && <div style={{ fontSize: 13, color: T.encre, marginTop: 6, lineHeight: 1.5 }}>Objectif : {programme.objectif}</div>}
          <div style={{ fontSize: 12, color: T.encre2, marginTop: 6 }}>Mis à jour le {dateLongue(programme.dateCreation)}</div>
        </>
      ) : <div style={{ fontSize: 13, color: T.encre2 }}>Aucun programme en cours.</div>}
    </Carte>
  );

  const carteDocuments = (
    <Carte titre="Documents partagés" icone={FileText}>
      {documents.length === 0 ? <div style={{ fontSize: 13, color: T.encre2 }}>Aucun document partagé pour ce bénéficiaire.</div> : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {documents.map(doc => (
            <li key={doc.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: `1px solid ${T.trait}` }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: T.encre }}>{(doc.type && LIBELLES_DOCUMENTS[doc.type]) || 'Document'}</div>
                {doc.date && <div style={{ fontSize: 12, color: T.encre2 }}>{dateLongue(doc.date)}</div>}
              </div>
              <button type="button" onClick={() => telechargerDocument(doc, `${b.prenom}-${b.nom}`)} style={styleBoutonLien}>
                <Download size={14} aria-hidden="true" /> Télécharger
              </button>
            </li>
          ))}
        </ul>
      )}
    </Carte>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <button type="button" onClick={onRetour} style={{ ...styleBoutonLien, alignSelf: 'flex-start' }}>
        <ArrowLeft size={16} aria-hidden="true" /> Tous les bénéficiaires
      </button>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
        <Avatar prenom={b.prenom} nom={b.nom} attenue={b.archive} taille={52} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1 style={{ margin: 0, fontSize: isMobile ? 20 : 22, fontWeight: 800, color: T.encre }}>{b.prenom} {b.nom}</h1>
          <div style={{ fontSize: 13, color: T.encre2 }}>
            {[b.dateNaissance ? libelleAge(b.dateNaissance) : null, b.dateCreation ? `suivi depuis ${moisLong(b.dateCreation.slice(0, 7)).toLowerCase()}` : null].filter(Boolean).join(' · ')}
          </div>
          {isMobile && <div style={{ marginTop: 6 }}><Pastille texte={b.archive ? 'Accompagnement terminé' : statut.label} couleur={ton.texte} fond={ton.fond} /></div>}
        </div>
        {!isMobile && <Pastille texte={b.archive ? 'Accompagnement terminé' : statut.label} couleur={ton.texte} fond={ton.fond} />}
      </div>
      {isMobile ? (
        <><CarteBilan b={b} d={d} /><CarteSeances b={b} d={d} />{carteProgramme}{carteDocuments}</>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 16, alignItems: 'start' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}><CarteBilan b={b} d={d} />{carteProgramme}</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}><CarteSeances b={b} d={d} />{carteDocuments}</div>
        </div>
      )}
    </div>
  );
}
