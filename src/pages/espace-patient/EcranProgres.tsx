import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { Participant, Bilan, Seance } from '../../types';
import { getTestsAutonomie } from '../../lib/anamnese';
import { libelleSedentariteBeneficiaire, libelleFatigueBeneficiaire } from '../../lib/formulationBienveillante';
import { etatSedentarite, etatFatigue, getSedProfil, getFSSProfil } from '../../lib/scoresAutonomie';
import { bilanADuContenuVisible } from '../../lib/partageBeneficiaire';
import { planRadar } from '../../lib/radarBilan';
import { nombreEnProgres, resultatsBeneficiaire, type CarteResultat, type LigneResultat } from '../../lib/resultatsBeneficiaire';
import MarkdownRendu from '../../components/ui/MarkdownRendu';
import { CourbeReleves, RadarBeneficiaire } from './Graphiques';
import { TitreSection } from './Elements';
import { C, fmtCourt, fmtMoisAnnee } from './communs';

// ── ÉCRAN 2 — Mes progrès ─────────────────────────────────────────────────────
//
// Les résultats partagés, dès le premier bilan (24/12/2026, retour de Pierre). « Documents » garde les fichiers à
// télécharger ; ici, on regarde et on compare.

const EVOLUTION = {
  mieux: { mot: 'En progrès', fond: '#DCFCE7', encre: '#166534' },
  stable: { mot: 'Stable', fond: '#F1F5F9', encre: '#334155' },
  moins: { mot: 'À retravailler', fond: '#FEF3C7', encre: '#92400E' },
} as const;

function LigneMesure({ ligne }: { ligne: LigneResultat }) {
  const premier = ligne.releves[0], dernier = ligne.releves[ligne.releves.length - 1];
  const evolution = ligne.evolution && EVOLUTION[ligne.evolution.sens];
  return (
    <div style={{ padding: '10px 0', borderTop: `1px solid ${C.border}` }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: '2px 12px' }}>
        <span style={{ fontSize: 15, color: C.muted }}>{ligne.detail ?? 'Résultat'}</span>
        <span style={{ fontSize: 15, color: C.muted }}>
          {ligne.releves.length > 1 && <>{premier.texte}{premier.precision && ` ${premier.precision}`} <span aria-label="puis">→</span> </>}
          <strong style={{ fontSize: 20, color: C.dark }}>{dernier.texte}</strong>{dernier.precision && ` ${dernier.precision}`}
        </span>
      </div>
      {evolution && ligne.evolution && (
        <span style={{ display: 'inline-block', marginTop: 6, fontSize: 14, fontWeight: 700, padding: '3px 10px', borderRadius: 20, background: evolution.fond, color: evolution.encre }}>
          {evolution.mot}{ligne.evolution.sens !== 'stable' && ` : ${ligne.evolution.texte}`}
        </span>
      )}
      {ligne.releves.length > 1 && !evolution && (
        <p style={{ fontSize: 14, color: C.muted, margin: '6px 0 0' }}>Les deux tests n’ont pas duré le même temps : ils ne se comparent pas.</p>
      )}
    </div>
  );
}

function CarteTest({ carte }: { carte: CarteResultat }) {
  const [courbe, setCourbe] = useState(false);
  const suivies = carte.lignes.filter(l => l.evolution);
  // Même échelle pour les deux côtés d'un test ; une unité différente (/5, /10) garde la sienne.
  const bornes = (l: LigneResultat): [number, number] => {
    const unite = (x: LigneResultat) => x.releves[0].texte.replace(/[-−+\d,]+/, '');
    const v = suivies.filter(x => unite(x) === unite(l)).flatMap(x => x.releves.map(r => r.valeur));
    return [Math.min(...v), Math.max(...v)];
  };
  return (
    <section data-testid="resultat-test" style={{ background: 'white', border: `1px solid ${C.border}`, borderRadius: 18, padding: 16 }}>
      <h3 style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 16, fontWeight: 800, color: C.dark, margin: 0 }}>
        <span aria-hidden style={{ fontSize: 20 }}>{carte.emoji}</span>{carte.titre}
      </h3>
      {carte.aQuoiCaSert && <p style={{ fontSize: 14, color: C.muted, lineHeight: 1.5, margin: '4px 0 10px' }}>{carte.aQuoiCaSert}</p>}
      {carte.niveau && (
        <div style={{ margin: '0 0 12px' }}>
          <div aria-hidden style={{ display: 'flex', gap: 4, marginBottom: 5 }}>
            {[1, 2, 3, 4, 5].map(n => <span key={n} style={{ flex: 1, height: 7, borderRadius: 7, background: n <= carte.niveau!.note ? C.action : C.border }} />)}
          </div>
          <span style={{ fontSize: 14, fontWeight: 700, color: C.dark }}>{carte.niveau.libelle}</span>
        </div>
      )}
      {carte.lignes.map(l => <LigneMesure key={l.cle} ligne={l} />)}
      {carte.lignes.length === 0 && <p style={{ fontSize: 15, color: C.muted, margin: 0 }}>Test commencé, à terminer lors d’une prochaine séance.</p>}
      {suivies.length > 0 && (
        <button type="button" onClick={() => setCourbe(v => !v)} aria-expanded={courbe}
          style={{ display: 'flex', alignItems: 'center', gap: 6, minHeight: 44, background: 'none', border: 'none', padding: 0, fontSize: 15, fontWeight: 700, color: C.action, cursor: 'pointer', fontFamily: 'inherit' }}>
          {courbe ? 'Masquer la courbe' : 'Voir la courbe'}
          <ChevronDown aria-hidden size={18} style={{ transform: courbe ? 'rotate(180deg)' : undefined }} />
        </button>
      )}
      {courbe && suivies.map(l => (
        <div key={l.cle} style={{ marginTop: 6 }}>
          {l.detail && <div style={{ fontSize: 14, fontWeight: 700, color: C.dark }}>{l.detail}</div>}
          <CourbeReleves ligne={l} bornes={bornes(l)} />
        </div>
      ))}
    </section>
  );
}

/**
 * Questionnaire entamé mais incomplet, côté bénéficiaire.
 *
 * Aucun score n'est affiché : un total calculé sur des réponses manquantes
 * serait indistinguable d'un résultat fiable (src/lib/scoresAutonomie.ts).
 * On dit qu'il manque des réponses, sans chiffre et sans jugement — et sans
 * demander au bénéficiaire une action qui revient au praticien.
 */
function LigneQuestionnaireIncomplet({ libelle }: { libelle: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
      <span style={{ fontSize: 13, color: C.muted }}>{libelle}</span>
      <span style={{ fontSize: 13, fontWeight: 600, color: '#BA7517' }}>
        Questionnaire à compléter ⏳
      </span>
    </div>
  );
}

/** Page « Progrès » sans contenu à montrer. Le texte dit POURQUOI elle est
 *  vide : « aucun bilan » et « bilans non partagés » se ressemblent à l'écran
 *  mais ne veulent pas dire la même chose. */
function EtatVideProgres({ emoji, titre, texte }: { emoji: string; titre: string; texte: React.ReactNode }) {
  return (
    <div style={{ textAlign: 'center', padding: '24px 16px', background: 'white', border: `1px solid ${C.border}`, borderRadius: 18 }}>
      <div aria-hidden style={{ fontSize: 32, marginBottom: 8 }}>{emoji}</div>
      <div style={{ fontSize: 16, fontWeight: 700, color: C.dark, marginBottom: 8 }}>
        {titre}
      </div>
      <div style={{ fontSize: 14, color: C.muted, lineHeight: 1.6 }}>
        {texte}
      </div>
    </div>
  );
}


export function EcranProgres({ participant, bilans, praticienPrenom }: { participant: Participant; bilans: Bilan[]; praticienPrenom: string | null }) {
  const sorted = [...bilans].sort((a, b) => a.date.localeCompare(b.date));
  const bilanInitial = sorted.find(b => b.type === 'initial') ?? sorted[0] ?? null;
  const dernierBilan = sorted[sorted.length - 1] ?? null;
  const { sedentarite, fatigue } = getTestsAutonomie(participant, bilanInitial);

  // ── Profil affiché seulement si le questionnaire est COMPLET ────────────
  //
  // Cet écran lisait `sedentarite.profil` / `fatigue.profil`, c'est-à-dire les
  // valeurs STOCKÉES. Celles calculées avant le 2026-09-14 comptaient les
  // réponses manquantes comme des zéros (Ricci & Gagnon) ou les ignoraient
  // (FSS) : un questionnaire à moitié rempli produisait quand même un profil.
  //
  // Le correctif du matin a couvert la fiche praticien et le contexte de
  // l'assistant, pas cet écran-ci — le plus exposé, puisque c'est le
  // bénéficiaire lui-même qui lit. On dérive donc l'état des RÉPONSES, comme
  // ailleurs, et un questionnaire incomplet n'affiche aucun profil.
  //
  // Réponses absentes : `etat` vaut 'vide' et rien ne s'affiche — c'est aussi
  // le cas quand le praticien n'a pas partagé ces résultats (api/patient/me.ts
  // retire les trois clés ensemble). Ce silence est voulu : ne rien dire d'un
  // résultat non partagé.
  const etatSed = etatSedentarite(sedentarite.reponses);
  const etatFss = etatFatigue(fatigue.reponses);
  const sedLibelle = etatSed.etat === 'complet'
    ? libelleSedentariteBeneficiaire(getSedProfil(etatSed.score).profil)
    : null;
  const fssLibelle = etatFss.etat === 'complet'
    ? libelleFatigueBeneficiaire(getFSSProfil(etatFss.score).profil)
    : null;
  // « À régulariser » s'adresse au praticien : le bénéficiaire ne peut pas
  // régulariser son propre questionnaire. Même état, registre de l'écran.
  const sedIncomplet = etatSed.etat === 'a_regulariser';
  const fssIncomplet = etatFss.etat === 'a_regulariser';
  const afficheProfil = sedLibelle || fssLibelle || sedIncomplet || fssIncomplet;

  const cartes = resultatsBeneficiaire(bilans);
  const partages = sorted.filter(bilanADuContenuVisible);
  const premier = partages[0] ?? null, dernier = partages[partages.length - 1] ?? null;
  const message = [...sorted].reverse().find(b => b.messageClient?.trim());
  const enProgres = nombreEnProgres(cartes);

  if (!dernierBilan) {
    return <EtatVideProgres emoji="📊" titre="Pas encore de résultat" texte="Vos résultats apparaîtront ici après votre bilan." />;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Des bilans existent, rien n'est partagé. On dit qu'ils EXISTENT, jamais ce qu'ils contiennent : le partage
          appartient au praticien, pas à cet écran. */}
      {!dernier && (
        <EtatVideProgres
          emoji="🔒"
          titre="Vos résultats ne sont pas encore partagés"
          texte={<>Votre praticien a réalisé un ou plusieurs bilans.<br />
            Il choisit quels résultats vous sont montrés ici.</>}
        />
      )}

      {premier && dernier && (
        <div style={{ background: C.dark, borderRadius: 18, padding: '18px 16px', color: 'white' }}>
          <h2 style={{ fontSize: 20, fontWeight: 800, margin: 0 }}>{premier === dernier ? 'Vos résultats' : 'Votre évolution'}</h2>
          <div style={{ fontSize: 14, color: 'rgba(255,255,255,0.75)', marginTop: 4 }}>
            {premier === dernier ? `Bilan du ${fmtCourt(dernier.date)}` : `${partages.length} bilans, de ${fmtMoisAnnee(premier.date)} à ${fmtMoisAnnee(dernier.date)}`}
          </div>
          <p style={{ fontSize: 15, lineHeight: 1.5, margin: '10px 0 0' }}>
            {premier === dernier ? 'C’est votre point de départ. Au prochain bilan, vous verrez ici ce qui a changé.'
              : enProgres > 0 ? `Vous progressez sur ${enProgres} test${enProgres > 1 ? 's' : ''}, bravo !`
              : 'Continuez votre programme, chaque séance compte.'}
          </p>
        </div>
      )}

      {message && (
        <section style={{ background: 'white', border: `1px solid ${C.border}`, borderRadius: 18, padding: 16 }}>
          <TitreSection>Le mot de {praticienPrenom ?? 'votre enseignant'}</TitreSection>
          <div style={{ fontSize: 15, color: C.text, lineHeight: 1.6 }}><MarkdownRendu>{message.messageClient}</MarkdownRendu></div>
          <div style={{ fontSize: 14, color: C.muted, marginTop: 8 }}>Bilan du {fmtCourt(message.date)}</div>
        </section>
      )}

      {dernier && planRadar(dernier, premier === dernier ? null : premier).mode === 'radar' && (
        <section style={{ background: 'white', border: `1px solid ${C.border}`, borderRadius: 18, padding: 16 }}>
          <TitreSection>Votre profil</TitreSection>
          <RadarBeneficiaire premier={premier === dernier ? null : premier} dernier={dernier} />
        </section>
      )}

      {cartes.map(c => <CarteTest key={c.test} carte={c} />)}

      {/* Activité physique & Fatigue */}
      {afficheProfil && (
        <div style={{ background: 'white', border: `1px solid ${C.border}`, borderRadius: 18, padding: '16px 16px' }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: C.dark, marginBottom: 10 }}>
            Votre profil de forme
          </div>
          {sedLibelle && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <span style={{ fontSize: 13, color: C.muted }}>Votre niveau d'activité</span>
              <span style={{ fontSize: 13, fontWeight: 600, color: sedLibelle.color }}>
                {sedLibelle.label} {sedLibelle.emoji}
              </span>
            </div>
          )}
          {sedIncomplet && <LigneQuestionnaireIncomplet libelle="Votre niveau d'activité" />}
          {fssLibelle && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
              <span style={{ fontSize: 13, color: C.muted }}>Votre fatigue</span>
              <span style={{ fontSize: 13, fontWeight: 600, color: fssLibelle.color }}>
                {fssLibelle.label} {fssLibelle.emoji}
              </span>
            </div>
          )}
          {fssIncomplet && <LigneQuestionnaireIncomplet libelle="Votre fatigue" />}
          <p style={{ fontSize: 13, color: C.muted, marginTop: 8, lineHeight: 1.5 }}>
            {sedIncomplet || fssIncomplet
              ? 'Votre praticien complétera ce questionnaire avec vous lors d\'une prochaine séance.'
              : 'Votre praticien adapte vos séances en conséquence.'}
          </p>
        </div>
      )}

    </div>
  );
}

/** Le chemin parcouru, visible même quand aucun résultat de bilan n'est partagé. */
export function VotreSuivi({ seances, bilans }: { seances: Seance[]; bilans: Bilan[] }) {
  const dates = bilans.map(b => b.date).sort();
  const realisees = seances.filter(s => s.statut === 'realisee').length;
  const lignes = [
    ...(dates.length > 0 ? [['Suivi depuis', fmtMoisAnnee(dates[0])]] : []),
    ['Séances avec votre enseignant', String(realisees)],
    ...(dates.length > 0 ? [['Dernier bilan', fmtCourt(dates[dates.length - 1])]] : []),
  ];
  return (
    <section style={{ background: 'white', border: `1px solid ${C.border}`, borderRadius: 18, padding: 16 }}>
      <TitreSection>Mon suivi</TitreSection>
      {lignes.map(([nom, valeur]) => (
        <div key={nom} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '5px 0', fontSize: 15 }}>
          <span style={{ color: C.muted }}>{nom}</span><strong style={{ color: C.dark, textAlign: 'right' }}>{valeur}</strong>
        </div>
      ))}
    </section>
  );
}
