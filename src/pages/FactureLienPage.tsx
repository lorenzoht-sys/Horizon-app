// Page publique /facture/<jeton> (2026-12-03, décision du 2026-11-18) : le destinataire d'un e-mail de
// facture y arrive par son lien personnel. Elle montre de quoi reconnaître le document (émetteur, numéro,
// période, montant) et le télécharge au clic, par une URL signée de 60 s demandée à ce moment-là : un
// lecteur de messagerie qui « visite » le lien ne télécharge rien. Aucun compte, aucune donnée de santé.
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { FORME_JETON, dateDuLien, moisDuLien, montantDuLien, type FactureDuLien } from '../lib/factureLien';
import { lireLienFacture } from '../lib/acces/factureLien';
import LegalFooterLinks from '../components/legal/LegalFooterLinks';

type Etat =
  | { etape: 'chargement' }
  | { etape: 'pret'; facture: FactureDuLien }
  | { etape: 'refus'; expire: boolean; erreur: string };

export default function FactureLienPage() {
  const { jeton = '' } = useParams();
  const [etat, setEtat] = useState<Etat>({ etape: 'chargement' });
  const [telechargement, setTelechargement] = useState(false);
  const [erreurTelechargement, setErreurTelechargement] = useState('');

  useEffect(() => {
    if (!FORME_JETON.test(jeton)) { setEtat({ etape: 'refus', expire: false, erreur: 'Ce lien est invalide.' }); return; }
    let actif = true;
    void lireLienFacture(jeton).then(r => {
      if (!actif) return;
      setEtat(r.ok ? { etape: 'pret', facture: r.facture } : { etape: 'refus', expire: r.expire, erreur: r.erreur });
    });
    return () => { actif = false; };
  }, [jeton]);

  async function telecharger() {
    setTelechargement(true);
    setErreurTelechargement('');
    const r = await lireLienFacture(jeton, true);
    setTelechargement(false);
    if (r.ok && r.url) { window.location.assign(r.url); return; }
    setErreurTelechargement(r.ok ? 'Le document est momentanément indisponible.' : r.erreur);
  }

  return (
    <div className="min-h-screen bg-[#F5F9FB] flex flex-col items-center justify-center px-5 py-10">
      <img src="/LOGO_noir_pour_login.png" alt="Horizon" className="h-10 mb-8" />
      <div className="w-full max-w-md bg-white rounded-2xl border-t-4 border-primary shadow-sm p-6" data-testid="facture-lien">
        {etat.etape === 'chargement' && <p className="text-sm text-gray-500 text-center">Chargement…</p>}

        {etat.etape === 'refus' && (
          <div className="text-center" data-testid="facture-lien-refus">
            <h1 className="text-lg font-bold text-dark mb-2">{etat.expire ? 'Lien expiré' : 'Document introuvable'}</h1>
            <p className="text-sm text-gray-600">{etat.erreur}</p>
          </div>
        )}

        {etat.etape === 'pret' && (() => {
          const f = etat.facture;
          const avoir = f.type === 'avoir';
          return (
            <>
              <p className="text-sm text-gray-500">{avoir ? 'Avoir' : 'Facture'} de la part de <strong className="text-dark">{f.emetteur}</strong></p>
              <h1 className="text-xl font-bold text-dark mt-1" data-testid="facture-lien-titre">
                {avoir ? 'Avoir' : 'Facture'} n° {f.numero} — {moisDuLien(f.periode)}
              </h1>
              {f.annulee && (
                <p className="mt-3 text-sm bg-amber-50 text-amber-800 rounded-lg px-3 py-2" data-testid="facture-lien-annulee">
                  Cette facture a été annulée par un avoir. Pour toute question, répondez à l'e-mail reçu.
                </p>
              )}
              <div className="mt-4 bg-primary-light rounded-xl px-4 py-2 text-sm">
                <div className="flex justify-between py-1"><span className="text-gray-600">{avoir ? "Montant de l'avoir" : 'Montant'}</span><span className="font-semibold text-dark">{montantDuLien(f.total)}</span></div>
                {!avoir && f.echeance && !f.annulee && (
                  <div className="flex justify-between py-1"><span className="text-gray-600">Échéance de paiement</span><span className="font-semibold text-dark">{dateDuLien(f.echeance)}</span></div>
                )}
              </div>
              <button
                type="button" onClick={() => void telecharger()} disabled={telechargement} data-testid="facture-lien-telecharger"
                className="mt-5 w-full bg-[#147A64] text-white font-semibold rounded-xl py-3 hover:opacity-90 disabled:opacity-60 transition-opacity"
              >
                {telechargement ? 'Préparation…' : `Télécharger ${avoir ? "l'avoir" : 'la facture'} (PDF)`}
              </button>
              {erreurTelechargement && <p className="mt-2 text-sm text-red text-center">{erreurTelechargement}</p>}
              <p className="mt-4 text-xs text-gray-400 text-center">
                Lien personnel valable jusqu'au {dateDuLien(f.expireLe)}. Pour toute question, répondez à l'e-mail reçu.
              </p>
            </>
          );
        })()}
      </div>
      <div className="mt-8"><LegalFooterLinks /></div>
    </div>
  );
}
