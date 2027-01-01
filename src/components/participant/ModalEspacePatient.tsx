import { dePrenom } from '../../lib/elision';
import { useState } from 'react';
import { renouvelerCodeAcces } from '../../lib/acces/dossier';
import { QRCodeSVG } from 'qrcode.react';
import { toast } from 'sonner';
import { ExternalLink } from 'lucide-react';
import type { Bilan, Participant } from '../../types';
import PartageBeneficiaire from './PartageBeneficiaire';
import { getAppHost, getAppOrigin } from '../../lib/config';
import { IconCopy, IconMessage, IconShare } from '@tabler/icons-react';

interface Props {
  participant: Participant;
  /** Ouverte sur ce qu'il voit, ou sur son code d'accès. */
  vue: 'partage' | 'code';
  onVue: (vue: 'partage' | 'code') => void;
  onClose: () => void;
  onUpdate: (data: Partial<Participant>) => Promise<void>;
  onUpdateBilan: (bilanId: string, data: Partial<Bilan>) => Promise<void>;
  onVoirEspace: () => void;
}

const VUES = [{ id: 'partage', libelle: 'Ce qui est partagé' }, { id: 'code', libelle: 'Code d’accès' }] as const;

export default function ModalEspacePatient({ participant, vue, onVue, onClose, onUpdate, onUpdateBilan, onVoirEspace }: Props) {
  // Code renouvelé pendant que la fenêtre est ouverte : la fiche, elle, ne se relit qu'au prochain chargement.
  const [codeRenouvele, setCodeRenouvele] = useState<string | null>(null);
  const [renouvellement, setRenouvellement] = useState<'non' | 'a-confirmer' | 'en-cours'>('non');
  const code = codeRenouvele ?? participant.codeAcces ?? '';
  const hasCode = code.length > 0;
  // Domaine canonique, jamais dérivé de window.location.origin : ce lien (et le QR code
  // qui l'encode) est imprimé/scanné des semaines plus tard — voir getAppOrigin().
  const patientUrl = `${getAppOrigin()}/patient/${participant.id}?code=${code}`;
  const [copiedLink, setCopiedLink] = useState(false);

  async function renouveler() {
    setRenouvellement('en-cours');
    const nouveau = await renouvelerCodeAcces(participant.id);
    setRenouvellement('non');
    if (!nouveau) { toast.error('Le code n’a pas pu être changé. L’ancien reste valable.'); return; }
    setCodeRenouvele(nouveau);
    // Met la fiche à jour à l'écran ; en base, c'est déjà cette valeur. Un échec ici ne change rien au nouveau code.
    await onUpdate({ codeAcces: nouveau }).catch(() => {});
    toast.success('Nouveau code prêt. Pensez à le transmettre.');
  }

  function copier() {
    navigator.clipboard.writeText(code);
    toast('Code copié !');
  }

  function copierLien() {
    navigator.clipboard.writeText(patientUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
    toast('Lien copié !');
  }

  function partager() {
    if (navigator.share) {
      navigator.share({
        title: `Horizon — Portail ${dePrenom(participant.prenom)}`,
        text: `Voici votre accès à votre suivi Horizon`,
        url: patientUrl,
      });
    } else {
      copierLien();
    }
  }

  function envoyerSMS() {
    const msg = encodeURIComponent(
      `Bonjour ${participant.prenom}, votre code d'accès Horizon est : ${code}\nConnectez-vous sur : https://${getAppHost()}/patient`
    );
    window.open(`sms:${participant.telephone}?body=${msg}`);
  }

  const C = { dark: 'var(--color-ink)', teal: 'var(--color-teal)', muted: '#8FA8A8', bg: 'var(--color-bg)', border: '#E0EEEE' };

  return (
    <div
      className="fixed inset-0 bg-black/50 flex items-center justify-center p-4"
      style={{ zIndex: 1010 }}
      onClick={e => e.target === e.currentTarget && onClose()}
    >
      <div style={{
        background: 'white', borderRadius: 16,
        width: '100%', maxWidth: 460,
        maxHeight: '90dvh', overflowY: 'auto', padding: 20,
      }}>

        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
          <div>
            <div style={{ fontSize: 16, fontWeight: 700, color: C.dark }}>Espace bénéficiaire</div>
            <div style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>
              {participant.prenom} {participant.nom}
            </div>
          </div>
          <button onClick={onClose} aria-label="Fermer" style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 22, color: C.muted, lineHeight: 1 }}>
            ×
          </button>
        </div>

        <div role="tablist" aria-label="Espace bénéficiaire" className="flex gap-1 p-1 mb-4 rounded-xl bg-gray-100">
          {VUES.map(v => (
            <button key={v.id} type="button" role="tab" aria-selected={vue === v.id} onClick={() => onVue(v.id)}
              className={`flex-1 min-h-[40px] rounded-lg text-sm font-semibold ${vue === v.id ? 'bg-white text-dark shadow-sm' : 'text-gray-600'}`}>
              {v.libelle}
            </button>
          ))}
        </div>

        {vue === 'partage' && (
          <>
            <PartageBeneficiaire participant={participant} onUpdate={onUpdate} onUpdateBilan={onUpdateBilan} />
            <button type="button" onClick={onVoirEspace} className="mt-3 w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl border border-gray-200 text-sm font-semibold text-dark hover:bg-gray-50">
              <ExternalLink size={15} aria-hidden="true" /> Voir son espace
            </button>
          </>
        )}

        {vue === 'code' && <>
        {/* Code affiché */}
        <div style={{
          background: C.dark, borderRadius: hasCode ? '12px 12px 0 0' : 12,
          padding: '20px', textAlign: 'center',
          borderBottom: hasCode ? '1px solid rgba(255,255,255,0.07)' : 'none',
          marginBottom: hasCode ? 0 : 12,
        }}>
          <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.5)', marginBottom: 8, letterSpacing: '0.1em' }}>
            CODE D'ACCÈS DE {participant.prenom.toUpperCase()}
          </div>
          {hasCode ? (
            <>
              <div style={{
                fontSize: 28, fontWeight: 700, color: C.teal,
                letterSpacing: '0.05em', fontFamily: 'monospace',
              }}>
                {code}
              </div>
              <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.4)', marginTop: 8 }}>
                {getAppHost()}/patient
              </div>
            </>
          ) : (
            <>
              <div style={{ fontSize: 16, fontWeight: 700, color: '#FCA5A5' }}>
                Code non généré
              </div>
              <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.5)', marginTop: 8, lineHeight: 1.5 }}>
                Ce bénéficiaire n'a pas encore de code d'accès. Demandez à votre
                administrateur d'exécuter le script de génération des codes.
              </div>
            </>
          )}
        </div>

        {/* ── QR Code ─────────────────────────────────────────── */}
        {hasCode && (
          <div style={{
            background: C.dark,
            borderRadius: '0 0 12px 12px',
            padding: '20px 16px',
            textAlign: 'center',
            marginBottom: 12,
          }}>
            <div style={{ fontSize: 10, fontWeight: 700, color: 'rgba(255,255,255,0.4)', letterSpacing: '0.07em', textTransform: 'uppercase', marginBottom: 12 }}>
              QR Code — scan = accès direct
            </div>
            <div style={{ background: '#fff', borderRadius: 10, padding: 10, display: 'inline-block', boxShadow: '0 0 0 1px rgba(43,184,154,0.2)' }}>
              <QRCodeSVG
                value={patientUrl}
                size={160}
                bgColor="#ffffff"
                fgColor="#1C2B24"
                level="M"
              />
            </div>
            <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.35)', marginTop: 10, lineHeight: 1.4 }}>
              Le bénéficiaire scanne → ouvre son suivi<br/>sans saisir le code ✓
            </div>
          </div>
        )}

        {/* Boutons lien */}
        {hasCode && (
        <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
          <button onClick={partager} style={{
            flex: 1, padding: '10px', background: '#2BB89A', color: 'white',
            border: 'none', borderRadius: 8, fontSize: 13, fontWeight: 600,
            cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
          }}>
            <IconShare size={15} aria-hidden="true" />
            Envoyer
          </button>
          <button onClick={copierLien} style={{
            flex: 1, padding: '10px', borderRadius: 8, fontSize: 13, fontWeight: 600,
            cursor: 'pointer', transition: 'all 0.2s',
            background: copiedLink ? 'rgba(43,184,154,0.12)' : 'rgba(0,0,0,0.04)',
            color: copiedLink ? '#1D9E75' : 'var(--color-ink-2)',
            border: `1px solid ${copiedLink ? 'rgba(43,184,154,0.3)' : C.border}`,
          }}>
            {copiedLink ? '✓ Copié' : 'Copier le lien'}
          </button>
        </div>
        )}

        {/* Boutons code */}
        {hasCode && (
        <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
          <button onClick={copier} style={{
            flex: 1, padding: '10px', background: C.teal, color: 'white',
            border: 'none', borderRadius: 8, fontSize: 13, fontWeight: 700,
            cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
          }}>
            <IconCopy size={15} aria-hidden="true" />
            Copier le code
          </button>
          {participant.telephone && (
            <button onClick={envoyerSMS} style={{
              flex: 1, padding: '10px', background: C.bg,
              border: `1px solid ${C.border}`, borderRadius: 8,
              fontSize: 13, fontWeight: 600, cursor: 'pointer', color: 'var(--color-ink-2)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
            }}>
              <IconMessage size={15} aria-hidden="true" />
              Envoyer SMS
            </button>
          )}
        </div>
        )}
        {/* Code perdu ou vu par quelqu'un d'autre (2027-01-02) */}
        {hasCode && (renouvellement === 'non' ? (
          <button type="button" onClick={() => setRenouvellement('a-confirmer')}
            className="w-full min-h-[44px] rounded-xl text-sm font-semibold text-gray-600 hover:bg-gray-50">
            Changer le code
          </button>
        ) : (
          <div role="group" aria-label="Changer le code" className="rounded-xl border border-gray-200 p-3">
            <p className="text-sm text-dark mb-3">
              L’ancien code, le lien et le QR code ne marcheront plus, et {participant.prenom} sera déconnecté de tous ses appareils.
              Il faudra lui donner le nouveau code et réactiver ses rappels.
            </p>
            <div className="flex gap-2">
              <button type="button" disabled={renouvellement === 'en-cours'} onClick={() => setRenouvellement('non')}
                className="flex-1 min-h-[44px] rounded-xl border border-gray-200 text-sm font-semibold text-dark">Annuler</button>
              <button type="button" disabled={renouvellement === 'en-cours'} onClick={() => void renouveler()}
                className="flex-1 min-h-[44px] rounded-xl bg-red-600 text-sm font-semibold text-white disabled:opacity-60">
                {renouvellement === 'en-cours' ? 'Changement…' : 'Changer le code'}
              </button>
            </div>
          </div>
        ))}
        </>}

      </div>
    </div>
  );
}
