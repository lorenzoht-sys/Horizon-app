import { useCallback, useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { CheckCircle2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { APPAREILS_MAX, commencerAjout, lireAppareils, retirerAppareil, SECOND_FACTEUR_DISPONIBLE, type AppareilDeCodes } from '../../lib/auth/secondFacteur';
import { BOUTON_PRINCIPAL, BOUTON_SECONDAIRE, Section } from './communs';
import { SaisieCode } from './SaisieCode';

/** Code du téléphone demandé après le mot de passe (2027-01-04). Facultatif tant que Lorenzo et Pierre n'en décident pas autrement. */
export function SectionDoubleAuthentification() {
  const [appareils, setAppareils] = useState<AppareilDeCodes[] | null>(null);
  const [echec, setEchec] = useState(false);
  const [ajout, setAjout] = useState<{ id: string; adresse: string; cle: string } | null>(null);
  const [occupe, setOccupe] = useState(false);

  const charger = useCallback(async () => {
    try { setAppareils(await lireAppareils()); setEchec(false); } catch { setEchec(true); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- premier chargement
  useEffect(() => { if (SECOND_FACTEUR_DISPONIBLE) void charger(); }, [charger]);

  async function agir(action: () => Promise<void>, messageEchec: string) {
    setOccupe(true);
    try { await action(); } catch (err) {
      console.error('[double authentification]', err instanceof Error ? err.message : 'erreur');
      toast.error(messageEchec);
    } finally { setOccupe(false); }
  }
  const ajouter = () => agir(async () => setAjout(await commencerAjout()), "L'activation n'a pas pu commencer. Réessayez dans un instant.");
  const retirer = (a: AppareilDeCodes) => {
    const dernier = appareils?.length === 1;
    if (!window.confirm(dernier ? 'Désactiver la double authentification ? Votre mot de passe suffira de nouveau pour ouvrir vos dossiers.' : `Retirer « ${a.nom} » ?`)) return;
    void agir(async () => { await retirerAppareil(a.id); await charger(); toast.success(dernier ? 'Double authentification désactivée' : 'Téléphone retiré'); }, "Le retrait n'a pas abouti. Réessayez.");
  };

  if (!SECOND_FACTEUR_DISPONIBLE) return null;
  const active = (appareils?.length ?? 0) > 0;
  return (
    <Section titre="Double authentification" aide="Après votre mot de passe, Horizon demande un code affiché sur votre téléphone. Un mot de passe volé ne suffit plus pour ouvrir vos dossiers.">
      {echec && <p role="alert" className="m-0 text-sm text-red-700">L'état n'a pas pu être lu. <button type="button" className="underline font-semibold" onClick={() => { void charger(); }}>Réessayer</button></p>}
      {!echec && !appareils && <p className="m-0 text-sm text-gray-500">Chargement…</p>}

      {active && <>
        <p className="m-0 flex items-center gap-2 text-sm font-semibold text-[#147A64]"><CheckCircle2 size={16} aria-hidden="true" /> Activée</p>
        <ul className="m-0 p-0 list-none space-y-2">
          {appareils!.map(a => (
            <li key={a.id} className="flex items-center justify-between gap-3 rounded-xl border border-gray-200 px-4 py-2">
              <span className="text-sm text-dark">{a.nom}<span className="block text-xs text-gray-500">Ajouté le {new Date(a.ajouteLe).toLocaleDateString('fr-FR')}</span></span>
              <button type="button" disabled={occupe} onClick={() => retirer(a)} aria-label={`Retirer ${a.nom}`} className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-xl text-red-700 hover:bg-red-50"><Trash2 size={16} aria-hidden="true" /></button>
            </li>
          ))}
        </ul>
        {appareils!.length < APPAREILS_MAX && !ajout && <p className="m-0 text-sm text-gray-600">Ajoutez un second téléphone : si vous perdez le premier, vous pourrez encore vous connecter.</p>}
      </>}

      {ajout ? (
        <div className="space-y-4">
          <p className="m-0 text-sm text-gray-700"><strong>1.</strong> Dans votre application de codes (Google Authenticator, Microsoft Authenticator, Mots de passe d'Apple…), ajoutez un compte et scannez cette image.</p>
          <div className="inline-block rounded-xl border border-gray-200 bg-white p-3"><QRCodeSVG value={ajout.adresse} size={176} level="M" aria-label="QR code à scanner avec l'application de codes" /></div>
          <p className="m-0 text-sm text-gray-700">Vous êtes déjà sur ce téléphone ? Saisissez cette clé dans l'application : <code className="break-all font-semibold select-all">{ajout.cle}</code></p>
          <p className="m-0 text-sm text-gray-700"><strong>2.</strong> Recopiez le code affiché.</p>
          <SaisieCode appareilId={ajout.id} libelle="Activer" onValide={() => { setAjout(null); void charger(); toast.success('Double authentification activée'); }} />
          <button type="button" className={BOUTON_SECONDAIRE} onClick={() => setAjout(null)}>Annuler</button>
        </div>
      ) : appareils && appareils.length < APPAREILS_MAX && (
        <button type="button" disabled={occupe} onClick={() => { void ajouter(); }} className={active ? BOUTON_SECONDAIRE : BOUTON_PRINCIPAL}>{active ? 'Ajouter un second téléphone' : 'Activer'}</button>
      )}
    </Section>
  );
}
