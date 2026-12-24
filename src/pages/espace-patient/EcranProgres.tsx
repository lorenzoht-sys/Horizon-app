import type { Participant, Bilan, Seance } from '../../types';
import { getTestsAutonomie } from '../../lib/anamnese';
import { libelleSedentariteBeneficiaire, libelleFatigueBeneficiaire } from '../../lib/formulationBienveillante';
import { etatSedentarite, etatFatigue, getSedProfil, getFSSProfil } from '../../lib/scoresAutonomie';
import { etatProgresBeneficiaire } from '../../lib/partageBeneficiaire';
import { calculerProgressions, type ProgItem } from '../../lib/progressionsBeneficiaire';
import { TitreSection } from './Elements';
import { C, fmtCourt, fmtMoisAnnee } from './communs';

// ── ÉCRAN 2 — Mes progrès ─────────────────────────────────────────────────────

// Cartes de progression : une par test partagé sur les deux bilans (src/lib/progressionsBeneficiaire.ts).

function CarteProgression({ item }: { item: ProgItem }) {
  const delta = item.lowerBetter ? item.val0 - item.val1 : item.val1 - item.val0;
  const improved = delta > 0;
  const stable = Math.abs(delta) < 0.1;
  const regression = delta < -0.1;

  const deltaAbs = Math.abs(+delta.toFixed(1));
  const message = improved
    ? `Vous avez gagné ${deltaAbs}${item.unite.trim()} ! 🎉`
    : stable
    ? 'On continue à travailler dessus 💪'
    : `Encore ${deltaAbs}${item.unite.trim()} à récupérer — c'est le chemin !`;

  const badge = improved ? '✅ Progression' : stable ? '➡️ Stable' : '⬇️ En cours';

  return (
    <div style={{
      background: 'white', border: `1px solid ${C.border}`,
      borderRadius: 18, overflow: 'hidden',
    }}>
      {/* En-tête */}
      <div style={{
        padding: '14px 16px 10px',
        borderBottom: `1px solid ${C.border}`,
        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 20 }}>{item.emoji}</span>
          <span style={{ fontSize: 15, fontWeight: 700, color: C.dark }}>{item.label}</span>
        </div>
        <span style={{
          fontSize: 13, fontWeight: 700, padding: '3px 8px', borderRadius: 20,
          background: improved ? '#DCFCE7' : stable ? '#F1F5F9' : '#FEF3C7',
          color: improved ? C.green : stable ? C.gray : C.orange,
        }}>
          {badge}
        </span>
      </div>
      {/* Corps */}
      <div style={{ padding: '14px 16px' }}>
        {/* Valeurs */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 13, color: C.muted, marginBottom: 2 }}>Départ</div>
            <div style={{ fontSize: 18, fontWeight: 700, color: '#94A3B8' }}>{item.val0}{item.unite}</div>
          </div>
          <div style={{ flex: 1, textAlign: 'center', fontSize: 16, color: C.muted }}>→</div>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 13, color: C.muted, marginBottom: 2 }}>Aujourd'hui</div>
            <div style={{ fontSize: 18, fontWeight: 700, color: C.dark }}>{item.val1}{item.unite}</div>
          </div>
        </div>
        {/* Message */}
        <div style={{ fontSize: 13, color: improved ? C.green : regression ? C.orange : C.muted }}>
          {message}
        </div>
        {item.aQuoiCaSert && <div style={{ fontSize: 14, color: C.muted, lineHeight: 1.5, marginTop: 6 }}>{item.aQuoiCaSert}</div>}
      </div>
    </div>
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


export function EcranProgres({ participant, bilans }: { participant: Participant; bilans: Bilan[] }) {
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

  const hasDeux = bilanInitial && dernierBilan && bilanInitial.id !== dernierBilan.id;
  const progressions = hasDeux ? calculerProgressions(bilanInitial!, dernierBilan!) : [];
  const nProgressed = progressions.filter(p =>
    (p.lowerBetter ? p.val0 - p.val1 : p.val1 - p.val0) > 0
  ).length;

  // Pourquoi la page est vide, quand elle l'est. Quatre causes distinctes, qui
  // n'appellent ni le même message ni la même action — voir
  // src/lib/partageBeneficiaire.ts.
  const etatPage = etatProgresBeneficiaire(bilans, progressions.length);

  if (etatPage.etat === 'aucun_bilan') {
    return (
      <EtatVideProgres
        emoji="📊"
        titre="Pas encore de bilan"
        texte={<>Votre premier bilan permettra de mesurer<br />vos capacités de départ.</>}
      />
    );
  }

  // Des bilans existent, rien n'est partagé. On dit qu'ils EXISTENT, jamais ce
  // qu'ils contiennent : le partage appartient au praticien, pas à cet écran.
  if (etatPage.etat === 'en_attente_partage') {
    return (
      <EtatVideProgres
        emoji="🔒"
        titre="Vos résultats ne sont pas encore partagés"
        texte={<>Votre praticien a réalisé un ou plusieurs bilans.<br />
          Il choisit quels résultats vous sont montrés ici.</>}
      />
    );
  }


  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>

      {/* Titre + dates */}
      <div style={{ background: C.dark, borderRadius: 18, padding: '18px 16px' }}>
        <div style={{ fontSize: 16, fontWeight: 800, color: 'white', marginBottom: 4 }}>
          Votre évolution 📈
        </div>
        {hasDeux ? (
          <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.5)' }}>
            De {fmtMoisAnnee(bilanInitial!.date)} à {fmtMoisAnnee(dernierBilan!.date)}
          </div>
        ) : (
          <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.5)' }}>
            1er bilan réalisé le {fmtCourt(bilanInitial.date)}
          </div>
        )}
      </div>

      {/* Cas un seul bilan */}
      {etatPage.etat === 'un_seul_bilan' && (
        <div style={{
          background: 'white', border: `1px solid ${C.border}`,
          borderRadius: 18, padding: '24px 20px', textAlign: 'center',
        }}>
          <div style={{ fontSize: 32, marginBottom: 12 }}>🌱</div>
          <div style={{ fontSize: 15, fontWeight: 700, color: C.dark, marginBottom: 8 }}>
            Premier bilan enregistré !
          </div>
          <div style={{ fontSize: 14, color: C.muted, lineHeight: 1.6 }}>
            Votre prochain bilan permettra de mesurer<br />
            vos progrès depuis le départ.
          </div>
        </div>
      )}

      {/* Plusieurs bilans, des résultats partagés, mais aucun test partagé sur
          DEUX bilans : il n'y a pas de quoi tracer une courbe. Ne rien dire
          laisserait croire qu'il n'y a rien. */}
      {etatPage.etat === 'partage_non_comparable' && (
        <div style={{
          background: 'white', border: `1px solid ${C.border}`,
          borderRadius: 18, padding: '24px 20px', textAlign: 'center',
        }}>
          <div style={{ fontSize: 32, marginBottom: 12 }}>⏳</div>
          <div style={{ fontSize: 15, fontWeight: 700, color: C.dark, marginBottom: 8 }}>
            Comparaison bientôt disponible
          </div>
          <div style={{ fontSize: 14, color: C.muted, lineHeight: 1.6 }}>
            Vos progrès s'afficheront dès qu'un même test<br />
            sera partagé sur deux bilans par votre praticien.
          </div>
        </div>
      )}

      {/* Cartes de progression */}
      {progressions.map(item => (
        <CarteProgression key={item.key} item={item} />
      ))}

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

      {/* Message d'encouragement global */}
      {progressions.length > 0 && (
        <div style={{
          background: nProgressed > 0
            ? 'rgba(22,163,74,0.08)'
            : C.bg,
          border: `1px solid ${nProgressed > 0 ? 'rgba(22,163,74,0.2)' : C.border}`,
          borderRadius: 18, padding: '18px 16px', textAlign: 'center',
        }}>
          <div style={{ fontSize: 24, marginBottom: 8 }}>
            {nProgressed >= 3 ? '🌟' : nProgressed >= 1 ? '💪' : '🔄'}
          </div>
          <div style={{ fontSize: 14, fontWeight: 700, color: C.dark, marginBottom: 4 }}>
            {nProgressed >= 3
              ? `Excellent ! Vous progressez sur ${nProgressed} domaine${nProgressed > 1 ? 's' : ''}.`
              : nProgressed >= 1
              ? `Vous progressez sur ${nProgressed} domaine${nProgressed > 1 ? 's' : ''} — continuez !`
              : 'Continuez à suivre votre programme. Les progrès arrivent !'}
          </div>
          <div style={{ fontSize: 13, color: C.muted }}>
            {bilans.length} bilan{bilans.length > 1 ? 's' : ''} réalisé{bilans.length > 1 ? 's' : ''}
          </div>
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
