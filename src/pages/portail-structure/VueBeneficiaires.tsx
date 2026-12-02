import { useState } from 'react';
import { CalendarClock, ChevronDown, ChevronRight, Search, Users } from 'lucide-react';
import { bilansReperes, entreesSuivi, seancesAVenir, statutBeneficiaire, tauxPresence } from '../../lib/portailStructure';
import { REPERES, niveauDeNote, pointsFaibles } from '../../lib/profilPortail';
import { libelleAge } from '../../lib/age';
import { Avatar, Pastille, Vide } from './communs';
import { COULEURS_NIVEAU, COULEURS_TON, T, dateCourte } from './style';
import type { BeneficiairePortail, DonneesPortail } from './donnees';

/** Les six repères du dernier bilan, en pastilles de couleur (une par repère mesuré). */
function BandeauReperes({ b }: { b: BeneficiairePortail }) {
  const { initial, dernier } = bilansReperes(b.bilans);
  const bilan = dernier ?? initial;
  if (!bilan) return <span style={{ fontSize: 12, color: T.encre2 }}>Pas encore de bilan</span>;
  const mesures = REPERES.filter(r => bilan.profil[r.cle] != null);
  if (mesures.length === 0) return <span style={{ fontSize: 12, color: T.encre2 }}>Bilan sans test de condition physique</span>;
  return (
    <div style={{ display: 'flex', gap: 4 }} role="list" aria-label="Repères du dernier bilan">
      {mesures.map(r => {
        const niveau = niveauDeNote(bilan.profil[r.cle]!);
        return (
          <span key={r.cle} role="listitem" title={`${r.libelle} : ${niveau === 'norme' ? 'dans la norme' : niveau === 'surveiller' ? 'à surveiller' : 'en difficulté'}`}
            style={{ flex: 1, height: 6, borderRadius: 999, background: COULEURS_NIVEAU[niveau].point, minWidth: 14 }} />
        );
      })}
    </div>
  );
}

function CarteBeneficiaire({ b, d, termine, onOuvrir }: { b: BeneficiairePortail; d: DonneesPortail; termine: boolean; onOuvrir: () => void }) {
  const statut = statutBeneficiaire(b.bilans, d.aujourdhui, d.contexteDe(b));
  const entrees = entreesSuivi(b.id, d.seances, d.cours, d.presences);
  const presences = entrees.filter(e => e.etat === 'present').length;
  const taux = tauxPresence(entrees);
  const prochaine = termine ? null : seancesAVenir(d.aujourdhui, d.seances, d.cours, d.presences, b.id)[0] ?? null;
  const { initial, dernier } = bilansReperes(b.bilans);
  const bilan = dernier ?? initial;
  const faibles = bilan ? pointsFaibles(bilan.profil) : [];
  const ton = COULEURS_TON[termine ? 'neutre' : statut.ton];

  return (
    <button type="button" onClick={onOuvrir} style={{
      width: '100%', textAlign: 'left', background: T.surface, border: `1px solid ${T.trait}`, borderRadius: 12, boxShadow: T.ombre,
      padding: 16, cursor: 'pointer', fontFamily: 'inherit', display: 'flex', flexDirection: 'column', gap: 12,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <Avatar prenom={b.prenom} nom={b.nom} attenue={termine} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: T.encre, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{b.prenom} {b.nom}</div>
          <div style={{ fontSize: 12, color: T.encre2 }}>{b.dateNaissance ? libelleAge(b.dateNaissance) : ''}</div>
        </div>
        <Pastille texte={termine ? 'Accompagnement terminé' : statut.label} couleur={ton.texte} fond={ton.fond} />
      </div>
      <BandeauReperes b={b} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: T.encre2 }}>
        {faibles.length > 0 && (
          <div>
            <span style={{ color: T.encre, fontWeight: 600 }}>À travailler : </span>
            {faibles.map(c => REPERES.find(r => r.cle === c)!.libelle.toLowerCase()).join(', ')}
          </div>
        )}
        <div>
          {presences} séance{presences !== 1 ? 's' : ''} suivie{presences !== 1 ? 's' : ''}{taux != null && ` · présence ${taux} %`}
        </div>
        {prochaine && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <CalendarClock size={12} aria-hidden="true" /> Prochaine séance : {dateCourte(prochaine.date)}{prochaine.heure && ` · ${prochaine.heure}`}
          </div>
        )}
      </div>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, color: T.action, fontSize: 13, fontWeight: 600 }}>
        Voir le suivi <ChevronRight size={14} aria-hidden="true" />
      </span>
    </button>
  );
}

export function VueBeneficiaires({ d, isMobile, onOuvrir }: { d: DonneesPortail; isMobile: boolean; onOuvrir: (id: string) => void }) {
  const [recherche, setRecherche] = useState('');
  const [voirTermines, setVoirTermines] = useState(false);
  const q = recherche.trim().toLowerCase();
  const filtre = (b: BeneficiairePortail) => `${b.prenom} ${b.nom}`.toLowerCase().includes(q);
  const suivis = d.beneficiaires.filter(b => !b.archive && filtre(b));
  const termines = d.beneficiaires.filter(b => b.archive && filtre(b));
  const grille = { display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(2, minmax(0, 1fr))', gap: 12 } as const;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {d.beneficiaires.length > 4 && (
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, background: T.surface, border: `1px solid ${T.trait}`, borderRadius: 12, padding: '10px 14px' }}>
          <Search size={16} style={{ color: T.encre2 }} aria-hidden="true" />
          <input type="search" value={recherche} onChange={e => setRecherche(e.target.value)} placeholder="Rechercher un bénéficiaire"
            style={{ flex: 1, border: 'none', outline: 'none', fontSize: 14, fontFamily: 'inherit', background: 'transparent', color: T.encre }} />
        </label>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap', fontSize: 12, color: T.encre2 }}>
        <span style={{ fontWeight: 600, color: T.encre }}>Repères du dernier bilan :</span>
        {(['norme', 'surveiller', 'difficulte'] as const).map(n => (
          <span key={n} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 14, height: 6, borderRadius: 999, background: COULEURS_NIVEAU[n].point }} aria-hidden="true" />
            {n === 'norme' ? 'dans la norme' : n === 'surveiller' ? 'à surveiller' : 'en difficulté'}
          </span>
        ))}
      </div>
      {suivis.length === 0 ? (
        <Vide icone={Users} texte={q ? 'Aucun bénéficiaire ne correspond.' : 'Aucun bénéficiaire suivi en ce moment.'} />
      ) : (
        <div style={grille}>{suivis.map(b => <CarteBeneficiaire key={b.id} b={b} d={d} termine={false} onOuvrir={() => onOuvrir(b.id)} />)}</div>
      )}
      {termines.length > 0 && (
        <div>
          <button type="button" onClick={() => setVoirTermines(v => !v)} aria-expanded={voirTermines} style={{
            width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: T.surface, border: `1px solid ${T.trait}`,
            borderRadius: 12, padding: '12px 16px', cursor: 'pointer', fontSize: 13, fontWeight: 700, color: T.encre, fontFamily: 'inherit',
          }}>
            <span>Accompagnements terminés ({termines.length})</span>
            <ChevronDown size={16} style={{ transform: voirTermines ? 'rotate(180deg)' : 'none', color: T.encre2 }} aria-hidden="true" />
          </button>
          {voirTermines && (
            <div style={{ ...grille, marginTop: 12 }}>
              {termines.map(b => <CarteBeneficiaire key={b.id} b={b} d={d} termine onOuvrir={() => onOuvrir(b.id)} />)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
