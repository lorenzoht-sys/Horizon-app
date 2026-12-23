import { useState, useEffect } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../../lib/supabase';
import { utilisateurCourant } from '../../lib/session';
import { activerRappelsPush, desactiverRappelsPush, etatAbonnementPush, estIOS, estInstalleeSurEcranAccueil, pushSupporte } from '../../lib/push';
import { praticienEnregistrerAbonnementPush, praticienSupprimerAbonnementPush } from '../../lib/praticienPush';
import { Section, BOUTON_PRINCIPAL, BOUTON_SECONDAIRE } from './communs';

// ── Alertes praticien (notifications push) ──────────────────────────────────
// Chantier « push praticien », lot 1 (fondations) : abonnement du PRATICIEN à
// ses propres alertes sur cet appareil — distinct de SectionRappelsGlobal
// ci-dessus, qui configure les rappels ENVOYÉS AUX bénéficiaires. Aucun envoi
// réel dans ce lot, seulement la mécanique d'abonnement.
//
// Même patron d'états que SectionRappels (EspacePatient.tsx), même
// détection support/iOS/permission (src/lib/push.ts, générique, réutilisé
// tel quel). Seule différence : l'enregistrement se fait par écriture
// DIRECTE Supabase (praticienPush.ts, RLS praticien_id = auth.uid()) plutôt
// que par un appel à une route API — le praticien a déjà une session
// Supabase, contrairement au bénéficiaire (jeton JWT maison).

type EtatAlertesPraticien = 'verification' | 'actif' | 'inactif' | 'ios' | 'non_supporte' | 'refuse' | 'erreur';

export function SectionAlertesPraticien() {
  const [etat, setEtat] = useState<EtatAlertesPraticien>('verification');
  const [enCours, setEnCours] = useState(false);

  useEffect(() => {
    void (async () => {
      if (estIOS() && !estInstalleeSurEcranAccueil()) { setEtat('ios'); return; }
      if (!pushSupporte()) { setEtat('non_supporte'); return; }
      if (typeof Notification !== 'undefined' && Notification.permission === 'denied') { setEtat('refuse'); return; }
      const statut = await etatAbonnementPush();
      if (statut === 'non_supporte') setEtat('non_supporte');
      else setEtat(statut === 'abonne' ? 'actif' : 'inactif');
    })();
  }, []);

  async function activer() {
    setEnCours(true);
    const res = await activerRappelsPush();
    if (res.ok) {
      const user = await utilisateurCourant();
      const ok = user ? await praticienEnregistrerAbonnementPush(supabase, user.id, res.subscription) : false;
      if (ok) {
        setEtat('actif');
        toast.success('Alertes activées !');
      } else {
        setEtat('erreur');
        toast.error("Erreur lors de l'activation. Réessayez plus tard.");
      }
    } else if (res.raison === 'permission_refusee') {
      setEtat('refuse');
    } else if (res.raison === 'ios_non_installee') {
      setEtat('ios');
    } else if (res.raison === 'non_supporte' || res.raison === 'cle_manquante') {
      setEtat('non_supporte');
    } else {
      setEtat('erreur');
      toast.error("Erreur lors de l'activation. Réessayez plus tard.");
    }
    setEnCours(false);
  }

  async function desactiver() {
    setEnCours(true);
    const endpoint = await desactiverRappelsPush();
    if (endpoint) {
      const user = await utilisateurCourant();
      if (user) await praticienSupprimerAbonnementPush(supabase, user.id, endpoint);
    }
    setEtat('inactif');
    toast('Alertes désactivées sur cet appareil.');
    setEnCours(false);
  }

  const contenu = (() => {
    switch (etat) {
      case 'verification': return <p className="m-0 text-sm text-gray-500">Chargement…</p>;
      case 'actif': return (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="flex items-center gap-2 text-sm font-semibold text-[#147A64]"><CheckCircle2 size={16} aria-hidden="true" /> Activées sur cet appareil</span>
          <button type="button" onClick={desactiver} disabled={enCours} className={BOUTON_SECONDAIRE}>Désactiver</button>
        </div>
      );
      case 'inactif': return (
        <button type="button" onClick={activer} disabled={enCours} className={BOUTON_PRINCIPAL}>{enCours ? 'Activation…' : 'Activer les alertes'}</button>
      );
      case 'ios': return (
        <p className="m-0 text-sm text-gray-600">Sur iPhone et iPad, installez d'abord Horizon : dans Safari, <strong>Partager</strong>, puis <strong>Sur l'écran d'accueil</strong>. Revenez ensuite ici.</p>
      );
      case 'refuse': return (
        <p className="m-0 text-sm text-gray-600">Les notifications sont bloquées pour Horizon. Autorisez-les dans les réglages de votre navigateur, puis revenez ici.</p>
      );
      case 'non_supporte': return (
        <p className="m-0 text-sm text-gray-600">Ce navigateur ne permet pas les notifications. Essayez avec Chrome ou Safari à jour.</p>
      );
      case 'erreur': return (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-gray-600">Les alertes n'ont pas pu être activées.</span>
          <button type="button" onClick={activer} disabled={enCours} className={BOUTON_SECONDAIRE}>Réessayer</button>
        </div>
      );
    }
  })();

  return (
    <Section titre="Vos alertes" aide="Une notification sur cet appareil quand un bénéficiaire signale une absence.">
      {contenu}
    </Section>
  );
}
