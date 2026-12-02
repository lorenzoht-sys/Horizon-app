import { AlertTriangle, CalendarClock, CalendarDays, CheckCircle2, ChevronRight, ClipboardList, Mail, Phone, Users } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { bilanEstAFaire, bilansReperes, resumeMois, seancesAVenir, seancesRealiseesDuMois, statutBeneficiaire } from '../../lib/portailStructure';
import { LIBELLE_NIVEAU, REPERES, niveauDeNote, pointsFaibles } from '../../lib/profilPortail';
import { Carte, PaveDate, Vide } from './communs';
import { T, dateCourte, dureeTexte, styleBoutonLien } from './style';
import type { BeneficiairePortail, DonneesPortail } from './donnees';

function Indicateur({ icone: Icone, valeur, libelle, detail }: { icone: LucideIcon; valeur: string; libelle: string; detail?: string }) {
  return (
    <div style={{ background: T.surface, border: `1px solid ${T.trait}`, borderRadius: 12, boxShadow: T.ombre, padding: 14, minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: T.encre2, fontSize: 12, fontWeight: 600 }}>
        <Icone size={14} strokeWidth={2.2} style={{ color: T.action }} aria-hidden="true" />
        {libelle}
      </div>
      <div style={{ fontSize: 24, fontWeight: 800, color: T.encre, marginTop: 6, lineHeight: 1.1 }}>{valeur}</div>
      {detail && <div style={{ fontSize: 12, color: T.encre2, marginTop: 4 }}>{detail}</div>}
    </div>
  );
}

/** Points d'attention : bilan à faire, ou repère en difficulté au dernier bilan. */
function attentionDe(b: BeneficiairePortail, d: DonneesPortail): string | null {
  if (bilanEstAFaire(b.bilans, d.aujourdhui, d.contexteDe(b))) {
    return statutBeneficiaire(b.bilans, d.aujourdhui, d.contexteDe(b)).label;
  }
  const { initial, dernier } = bilansReperes(b.bilans);
  const bilan = dernier ?? initial;
  if (!bilan) return null;
  const faibles = pointsFaibles(bilan.profil).filter(c => niveauDeNote(bilan.profil[c]!) === 'difficulte');
  if (faibles.length === 0) return null;
  const libelles = faibles.map(c => REPERES.find(r => r.cle === c)!.libelle.toLowerCase());
  return `${libelles.join(', ').replace(/^./, x => x.toUpperCase())} : ${LIBELLE_NIVEAU.difficulte.toLowerCase()}`;
}

export function VueAccueil({ d, isMobile, onOuvrir, onVoirSeances }: {
  d: DonneesPortail; isMobile: boolean; onOuvrir: (id: string) => void; onVoirSeances: () => void;
}) {
  const suivis = d.beneficiaires.filter(b => !b.archive);
  const mois = d.aujourdhui.slice(0, 7);
  const resume = resumeMois(mois, suivis.map(b => b.id), d.seances, d.cours, d.presences);
  const total = seancesRealiseesDuMois('', d.seances, d.cours, d.presences).length;
  const aFaire = suivis.filter(b => bilanEstAFaire(b.bilans, d.aujourdhui, d.contexteDe(b))).length;
  const aVenir = seancesAVenir(d.aujourdhui, d.seances, d.cours, d.presences).slice(0, 5);
  const attention = suivis.map(b => ({ b, texte: attentionDe(b, d) })).filter((x): x is { b: BeneficiairePortail; texte: string } => x.texte != null);
  const dernieres = seancesRealiseesDuMois('', d.seances, d.cours, d.presences).slice(0, 3);

  const prochaines = (
    <Carte titre="Prochaines séances" icone={CalendarClock}
      action={aVenir.length > 0 ? <button type="button" onClick={onVoirSeances} style={styleBoutonLien}>Toutes <ChevronRight size={14} aria-hidden="true" /></button> : undefined}>
      {aVenir.length === 0 ? <Vide icone={CalendarDays} texte="Aucune séance planifiée pour le moment." /> : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {aVenir.map(s => (
            <li key={s.cle} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <PaveDate iso={s.date} />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: T.encre, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {s.nature === 'collective' ? s.titre : `Séance individuelle · ${d.nomDe(s.participantId)}`}
                </div>
                <div style={{ fontSize: 12, color: T.encre2 }}>
                  {[dateCourte(s.date), s.heure, dureeTexte(s.dureeMinutes)].filter(Boolean).join(' · ')}
                  {s.nature === 'collective' && s.inscrits > 0 && ` · ${s.inscrits} inscrit${s.inscrits > 1 ? 's' : ''}`}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Carte>
  );

  const pointsAttention = (
    <Carte titre="Points d'attention" icone={AlertTriangle}>
      {attention.length === 0 ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: T.encre2 }}>
          <CheckCircle2 size={16} style={{ color: T.action }} aria-hidden="true" /> Rien à signaler pour l'instant.
        </div>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {attention.map(({ b, texte }) => (
            <li key={b.id}>
              <button type="button" onClick={() => onOuvrir(b.id)} style={{
                width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', background: 'none', border: 'none',
                borderTop: `1px solid ${T.trait}`, cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit',
              }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#E8951A', flexShrink: 0 }} aria-hidden="true" />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: 14, fontWeight: 600, color: T.encre }}>{b.prenom} {b.nom}</span>
                  <span style={{ display: 'block', fontSize: 12, color: T.encre2 }}>{texte}</span>
                </span>
                <ChevronRight size={16} style={{ color: '#9DAFC0' }} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Carte>
  );

  const praticien = d.praticien && (
    <Carte titre="Votre enseignant APA" icone={Users}>
      <div style={{ fontSize: 15, fontWeight: 700, color: T.encre }}>{d.praticien.prenom} {d.praticien.nom}</div>
      <div style={{ fontSize: 12, color: T.encre2, marginBottom: 10 }}>{d.praticien.titre || 'Enseignant en activité physique adaptée'}</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {d.praticien.telephone && (
          <a href={`tel:${d.praticien.telephone.replace(/\s+/g, '')}`} style={{ ...styleBoutonLien, textDecoration: 'none' }}>
            <Phone size={14} aria-hidden="true" /> {d.praticien.telephone}
          </a>
        )}
        {d.praticien.email && (
          <a href={`mailto:${d.praticien.email}`} style={{ ...styleBoutonLien, textDecoration: 'none', wordBreak: 'break-all' }}>
            <Mail size={14} aria-hidden="true" /> {d.praticien.email}
          </a>
        )}
      </div>
    </Carte>
  );

  const recentes = (
    <Carte titre="Dernières séances" icone={ClipboardList}>
      {dernieres.length === 0 ? <Vide icone={ClipboardList} texte="Les séances apparaîtront ici dès qu'elles seront réalisées." /> : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {dernieres.map(l => (
            <li key={l.cle} style={{ fontSize: 13, color: T.encre, display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {l.nature === 'collective' ? l.titre : d.nomDe(l.participantId)}
              </span>
              <span style={{ color: T.encre2, flexShrink: 0 }}>
                {dateCourte(l.date)}{l.nature === 'collective' && ` · ${l.presents}/${l.inscrits}`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Carte>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'repeat(2, minmax(0, 1fr))' : 'repeat(4, minmax(0, 1fr))', gap: 12 }}>
        <Indicateur icone={Users} libelle="Bénéficiaires suivis" valeur={String(suivis.length)} />
        <Indicateur icone={CalendarDays} libelle="Séances ce mois" valeur={String(resume.seancesRealisees)}
          detail={total > resume.seancesRealisees ? `${total} depuis le début` : undefined} />
        <Indicateur icone={CheckCircle2} libelle="Présence ce mois" valeur={resume.taux != null ? `${resume.taux} %` : '—'}
          detail={resume.taux == null ? 'Pas encore de séance ce mois' : undefined} />
        <Indicateur icone={ClipboardList} libelle="Bilans à faire" valeur={String(aFaire)} />
      </div>
      {isMobile ? (
        <>{prochaines}{pointsAttention}{recentes}{praticien}</>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1fr)', gap: 16, alignItems: 'start' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>{prochaines}{pointsAttention}</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>{praticien}{recentes}</div>
        </div>
      )}
    </div>
  );
}
