import { useState } from 'react';
import { CalendarCheck, CalendarClock, CalendarDays, Download, FileText, TableProperties } from 'lucide-react';
import { resumeMois, seancesAVenir, seancesRealiseesDuMois } from '../../lib/portailStructure';
import { Carte, PaveDate, Vide } from './communs';
import { T, dateCourte, dateLongue, dureeTexte, moisLong, styleBoutonLien } from './style';
import { LIBELLES_DOCUMENTS, telechargerDocument, type DonneesPortail } from './donnees';

/** Les `n` derniers mois (AAAA-MM), du plus récent au plus ancien. */
function moisPrecedents(mois: string, n: number): string[] {
  const [a, m] = mois.split('-').map(Number);
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(a, m - 1 - i, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
}

export function VueSeances({ d, isMobile }: { d: DonneesPortail; isMobile: boolean }) {
  const moisCourant = d.aujourdhui.slice(0, 7);
  const [mois, setMois] = useState(moisCourant);
  const aVenir = seancesAVenir(d.aujourdhui, d.seances, d.cours, d.presences).slice(0, 10);
  const realisees = seancesRealiseesDuMois(mois, d.seances, d.cours, d.presences);
  const ids = d.beneficiaires.map(b => b.id);
  const historique = moisPrecedents(moisCourant, 6);

  const carteAVenir = (
    <Carte titre="À venir" icone={CalendarClock}>
      {aVenir.length === 0 ? <Vide icone={CalendarDays} texte="Aucune séance planifiée pour le moment." /> : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {aVenir.map(s => (
            <li key={s.cle} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <PaveDate iso={s.date} />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: T.encre }}>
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

  const carteRealisees = (
    <Carte titre="Réalisées" icone={CalendarCheck} action={
      <select value={mois} onChange={e => setMois(e.target.value)} aria-label="Mois"
        style={{ border: `1px solid var(--trait-champ)`, borderRadius: 8, padding: '6px 10px', fontSize: 13, background: T.surface, color: T.encre, fontFamily: 'inherit' }}>
        {historique.map(m => <option key={m} value={m}>{moisLong(m)}</option>)}
      </select>
    }>
      <div style={{ fontSize: 13, color: T.encre2, marginBottom: 8 }}>
        {realisees.length} séance{realisees.length !== 1 ? 's' : ''} réalisée{realisees.length !== 1 ? 's' : ''} en {moisLong(mois).toLowerCase()}
      </div>
      {realisees.length === 0 ? <Vide icone={CalendarCheck} texte="Aucune séance réalisée ce mois-ci." /> : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {realisees.slice(0, 30).map(l => (
            <li key={l.cle} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '10px 0', borderTop: `1px solid ${T.trait}`, fontSize: 14 }}>
              <span style={{ minWidth: 0, color: T.encre }}>
                <span style={{ color: T.encre2 }}>{dateCourte(l.date)} · </span>
                <strong>{l.nature === 'collective' ? l.titre : d.nomDe(l.participantId)}</strong>
              </span>
              {l.nature === 'collective' && (
                <span style={{ color: T.encre2, fontSize: 13, flexShrink: 0 }}>{l.presents}/{l.inscrits} présent{l.presents !== 1 ? 's' : ''}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </Carte>
  );

  const carteHistorique = (
    <Carte titre="Mois par mois" icone={TableProperties}>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ color: T.encre2, textAlign: 'right' }}>
              <th style={{ textAlign: 'left', fontWeight: 600, padding: '0 0 8px' }}>Mois</th>
              <th style={{ fontWeight: 600, padding: '0 0 8px' }}>Séances</th>
              <th style={{ fontWeight: 600, padding: '0 0 8px' }}>Venus</th>
              <th style={{ fontWeight: 600, padding: '0 0 8px' }}>Présence</th>
            </tr>
          </thead>
          <tbody>
            {historique.slice(0, 4).map(m => {
              const r = resumeMois(m, ids, d.seances, d.cours, d.presences);
              return (
                <tr key={m} style={{ borderTop: `1px solid ${T.trait}`, textAlign: 'right', color: T.encre }}>
                  <td style={{ textAlign: 'left', padding: '10px 0', fontWeight: 600 }}>{moisLong(m)}</td>
                  <td>{r.seancesRealisees}</td>
                  <td>{r.beneficiairesPresents}</td>
                  <td>{r.taux != null ? `${r.taux} %` : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div style={{ fontSize: 11, color: T.encre2, marginTop: 8 }}>
        « Venus » : bénéficiaires présents au moins une fois. Présence : présences divisées par les séances prévues pour eux (une annulation de l'enseignant ne compte pas).
      </div>
    </Carte>
  );

  return isMobile ? (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>{carteAVenir}{carteRealisees}{carteHistorique}</div>
  ) : (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 16, alignItems: 'start' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>{carteAVenir}{carteHistorique}</div>
      {carteRealisees}
    </div>
  );
}

export function VueDocuments({ d }: { d: DonneesPortail }) {
  return (
    <Carte titre="Documents partagés" icone={FileText}>
      {d.documents.length === 0 ? (
        <Vide icone={FileText} texte="Aucun document partagé pour le moment. Les comptes rendus que votre enseignant APA partage avec vous apparaîtront ici." />
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {d.documents.map(doc => {
            const nom = doc.participantId ? d.nomDe(doc.participantId) : '';
            return (
              <li key={doc.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderTop: `1px solid ${T.trait}` }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 600, color: T.encre }}>{(doc.type && LIBELLES_DOCUMENTS[doc.type]) || 'Document'}</div>
                  <div style={{ fontSize: 12, color: T.encre2 }}>{[nom, doc.date ? dateLongue(doc.date) : null].filter(Boolean).join(' · ')}</div>
                </div>
                <button type="button" onClick={() => telechargerDocument(doc, nom || 'beneficiaire')} style={styleBoutonLien}>
                  <Download size={14} aria-hidden="true" /> Télécharger
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Carte>
  );
}
