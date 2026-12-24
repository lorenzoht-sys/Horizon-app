import { useState, type ReactNode } from 'react';
import { FileDown } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import type { Participant, Bilan, ProgrammeV2 } from '../../types';
import { patientUrlPdfFacture } from '../../lib/patientApi';
import { etatPourBeneficiaire, trierFacturesPatient, type FacturePatient } from '../../lib/facturesPatient';
import { exportCarteSantePatient, exportFicheBilanPDF, exportRapportEvolutionPDF } from '../../components/export/pdfALaDemande';
import type { PdfPraticienSettings } from '../../components/export/PdfShared';
import { libelleBilan } from '../../lib/libelleBilan';
import { bilanADuContenuVisible, ficheBilanPartagee, rapportPartage } from '../../lib/partageBeneficiaire';
import { purgerSessionPatient } from '../../hooks/useAccesPatients';
import { oublierSeanceEnCours } from '../../lib/seanceEnCours';
import MarkdownRendu from '../../components/ui/MarkdownRendu';
import { C, enTeteDocuments, fmtCourt, fmtMoisAnnee, loadPraticien } from './communs';
import { aujourdhui } from '../../lib/dates';

// ── ÉCRAN 4 — Documents ───────────────────────────────────────────────────────

// Factures et avoirs émis (point D, D2) : liste déjà filtrée par le serveur (documents_du_beneficiaire).
// Le PDF s'ouvre par une URL signée de 60 s, demandée au clic et jamais conservée.
function SectionFactures({ factures, token }: { factures: FacturePatient[]; token: string }) {
  const [enCours, setEnCours] = useState<string | null>(null);
  const fmtEuro = (n: number) => n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
  async function ouvrir(f: FacturePatient) {
    setEnCours(f.id);
    const r = await patientUrlPdfFacture(token, f.id);
    setEnCours(null);
    if (r.ok) { window.location.assign(r.url); return; }
    toast.error(r.status === 409 ? 'Le PDF est en préparation, réessayez dans quelques minutes.'
      : r.status === 429 ? 'Trop de demandes. Réessayez dans quelques minutes.'
      : r.error ?? 'Téléchargement impossible. Réessayez plus tard.');
  }
  return (
    <>
      <TitreGroupe>Vos factures</TitreGroupe>
      {trierFacturesPatient(factures).map(f => {
        const etat = etatPourBeneficiaire(f);
        const couleur = etat.ton === 'ok' ? C.green : etat.ton === 'attente' ? C.orange : C.gray;
        return (
          <div key={f.id} data-testid="facture-patient" style={{
            background: 'white', border: `1.5px solid ${C.border}`, borderRadius: 18, padding: '14px 16px',
            display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12,
          }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: C.dark }}>
                🧾 {f.type === 'avoir' ? 'Avoir' : 'Facture'} · {fmtMoisAnnee(f.periode)}
              </div>
              <div style={{ fontSize: 13, color: C.muted, marginTop: 2 }}>
                N° {f.numero} · {fmtCourt(f.dateEmission)} · {fmtEuro(f.total)}
              </div>
              <span style={{ display: 'inline-block', marginTop: 6, fontSize: 13, fontWeight: 700, color: couleur, background: `${couleur}1A`, padding: '3px 8px', borderRadius: 20 }}>
                {etat.libelle}
              </span>
            </div>
            {f.pdfDisponible ? (
              <button
                data-testid="facture-patient-pdf"
                onClick={() => void ouvrir(f)}
                disabled={enCours === f.id}
                style={{
                  flexShrink: 0, background: C.action, color: 'white', border: 'none', borderRadius: 12,
                  padding: '9px 14px', fontSize: 13, fontWeight: 600, cursor: enCours === f.id ? 'not-allowed' : 'pointer',
                  opacity: enCours === f.id ? 0.6 : 1,
                }}
              >
                {enCours === f.id ? '…' : 'PDF'}
              </button>
            ) : (
              <span style={{ flexShrink: 0, fontSize: 13, color: C.muted }}>PDF en préparation</span>
            )}
          </div>
        );
      })}
    </>
  );
}

/** Un document à télécharger : ce que c'est, de quand, et un bouton. */
function LigneDocument({ titre, detail, enCours, onOuvrir }: { titre: string; detail: string; enCours: boolean; onOuvrir: () => void }) {
  return (
    <div data-testid="document-pdf" style={{
      background: 'white', border: `1px solid ${C.border}`, borderRadius: 18, padding: 16,
      display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12,
    }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 16, fontWeight: 700, color: C.dark }}>{titre}</div>
        <div style={{ fontSize: 14, color: C.muted, marginTop: 2, lineHeight: 1.4 }}>{detail}</div>
      </div>
      <button type="button" onClick={onOuvrir} disabled={enCours} aria-label={`Télécharger : ${titre}`} style={{
        flexShrink: 0, minHeight: 44, display: 'flex', alignItems: 'center', gap: 6, background: C.action, color: 'white', border: 'none',
        borderRadius: 12, padding: '0 14px', fontSize: 14, fontWeight: 700, fontFamily: 'inherit', cursor: enCours ? 'wait' : 'pointer', opacity: enCours ? 0.6 : 1,
      }}>
        <FileDown aria-hidden size={18} /> {enCours ? '…' : 'PDF'}
      </button>
    </div>
  );
}

const TitreGroupe = ({ children }: { children: ReactNode }) => (
  <h2 style={{ fontSize: 14, fontWeight: 700, color: C.muted, margin: '8px 0 0', paddingLeft: 2 }}>{children}</h2>
);

export function EcranDocuments({ bilans, participant, programmes, documentsPatient, factures, token, praticienPrenom }: {
  bilans: Bilan[];
  participant: Participant;
  programmes: ProgrammeV2[];
  documentsPatient: { id: string; titre: string; contenu: string; date_creation: string }[];
  factures: FacturePatient[];
  token: string;
  praticienPrenom: string | null;
}) {
  const navigate = useNavigate();
  const [enCours, setEnCours] = useState<string | null>(null);
  const [documentsDeplies, setDocumentsDeplies] = useState<Set<string>>(new Set());
  const praticien = loadPraticien(praticienPrenom);
  const parDate = [...bilans].sort((a, b) => a.date.localeCompare(b.date));
  // Les résultats se lisent dans « Progrès » ; ici, seulement ce qui se télécharge (24/12/2026, retour de Pierre).
  const fiches = [...parDate].reverse().filter(ficheBilanPartagee);
  const avecRapport = rapportPartage(participant.visibiliteBeneficiaire, parDate);
  const carteSanteAutorisee = participant.visibiliteBeneficiaire?.carteSante !== false;
  const hasContent = documentsPatient.length > 0 || factures.length > 0 || fiches.length > 0 || avecRapport || carteSanteAutorisee;
  // Les documents relisent le bilan initial dans la fiche, où le serveur ne le range pas.
  const dossier: Participant = { ...participant, bilans: parDate };
  const nomFichier = (quoi: string) => `${quoi}_${participant.prenom}_${participant.nom}.pdf`;

  async function telecharger(cle: string, composer: (settings: PdfPraticienSettings) => Promise<void>) {
    setEnCours(cle);
    try {
      await composer(await enTeteDocuments(token, praticienPrenom));
    } catch (err) {
      console.error('[documents] PDF non composé :', err);
      toast.error('Le document n’a pas pu être préparé. Réessayez.');
    } finally { setEnCours(null); }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>

      {(fiches.length > 0 || avecRapport) && <TitreGroupe>Vos bilans</TitreGroupe>}
      {avecRapport && (
        <LigneDocument titre="Rapport d’évolution" detail="Tous vos bilans comparés" enCours={enCours === 'rapport'}
          onOuvrir={() => void telecharger('rapport', settings => exportRapportEvolutionPDF(
            { participant: dossier, bilans: parDate.filter(bilanADuContenuVisible), settings, pour: 'beneficiaire' }, nomFichier('Rapport_Evolution')))} />
      )}
      {fiches.map(b => (
        <LigneDocument key={b.id} titre="Fiche bilan" detail={`${libelleBilan(b)}, ${fmtCourt(b.date)}`} enCours={enCours === b.id}
          onOuvrir={() => void telecharger(b.id, settings => exportFicheBilanPDF(
            { bilan: b, participant: dossier, settings, pour: 'beneficiaire' }, nomFichier(`Fiche_Bilan_${b.date}`)))} />
      ))}

      {carteSanteAutorisee && (
        <>
          {(fiches.length > 0 || avecRapport) && <TitreGroupe>À montrer à un médecin</TitreGroupe>}
          <LigneDocument titre="Ma carte de santé" detail="Identité, profil de santé et dernier bilan" enCours={enCours === 'carte'}
            onOuvrir={() => void telecharger('carte', settings => exportCarteSantePatient(
              { participant: dossier, bilans: parDate, contratActif: null, programmes, compteRendus: [], settings }, nomFichier(`Carte_Sante_${aujourdhui()}`)))} />
        </>
      )}

      {/* Documents partagés explicitement par le praticien */}
      {documentsPatient.length > 0 && (
        <>
          <TitreGroupe>Transmis par {praticien.prenom}</TitreGroupe>
          {documentsPatient.map(doc => {
            const deplie = documentsDeplies.has(doc.id);
            const long = doc.contenu.length > 320;
            return (
              <div key={doc.id} style={{
                background: 'white', border: `1.5px solid rgba(43,191,191,0.3)`,
                borderRadius: 18, padding: '18px 16px',
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10 }}>
                  <div>
                    <div style={{ fontSize: 15, fontWeight: 700, color: C.dark }}>
                      📝 {doc.titre}
                    </div>
                    <div style={{ fontSize: 13, color: C.muted, marginTop: 2 }}>
                      {fmtCourt(doc.date_creation?.slice(0, 10) ?? '')} · {praticien.prenom}
                    </div>
                  </div>
                  <span style={{ fontSize: 13, fontWeight: 700, background: 'rgba(43,191,191,0.1)', color: C.action, padding: '3px 8px', borderRadius: 20 }}>
                    Partagé
                  </span>
                </div>
                <div style={{
                  fontSize: 13, color: C.text,
                  maxHeight: !deplie && long ? 150 : undefined,
                  overflow: 'hidden', position: 'relative',
                }}>
                  <MarkdownRendu>{doc.contenu}</MarkdownRendu>
                  {!deplie && long && (
                    <div style={{
                      position: 'absolute', bottom: 0, left: 0, right: 0, height: 44,
                      background: 'linear-gradient(transparent, white)',
                    }} />
                  )}
                </div>
                {long && (
                  <button
                    onClick={() => setDocumentsDeplies(prev => {
                      const next = new Set(prev);
                      if (next.has(doc.id)) next.delete(doc.id); else next.add(doc.id);
                      return next;
                    })}
                    style={{
                      marginTop: 6, background: 'none', border: 'none', padding: 0,
                      fontSize: 13, fontWeight: 700, color: C.action, cursor: 'pointer',
                    }}
                  >
                    {deplie ? 'Voir moins ▲' : 'Voir plus ▾'}
                  </button>
                )}
              </div>
            );
          })}
        </>
      )}

      {/* Factures et avoirs (point D, D2) */}
      {factures.length > 0 && <SectionFactures factures={factures} token={token} />}

      {!hasContent && (
        <div style={{ textAlign: 'center', padding: '40px 20px' }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>📋</div>
          <div style={{ fontSize: 16, fontWeight: 700, color: C.dark, marginBottom: 8 }}>
            Pas encore de documents
          </div>
          <div style={{ fontSize: 14, color: C.muted, lineHeight: 1.6 }}>
            Les documents que {praticien.prenom} partage avec vous<br />apparaîtront ici.
          </div>
        </div>
      )}

      {/* Changer de patient — utile sur un appareil partagé entre plusieurs
          personnes (la session reste sinon mémorisée sur cet appareil). */}
      <button
        onClick={() => { purgerSessionPatient(); oublierSeanceEnCours(); navigate('/patient', { replace: true }); }}
        style={{
          width: '100%', padding: '14px 16px', marginTop: 4,
          background: 'none', border: `1px solid ${C.border}`,
          borderRadius: 12, cursor: 'pointer',
          fontSize: 13, fontWeight: 600, color: C.muted,
        }}
      >
        🔄 Changer de bénéficiaire
      </button>
    </div>
  );
}
