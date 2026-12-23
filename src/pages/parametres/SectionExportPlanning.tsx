import { useState, useEffect } from 'react';
import { Copy, RefreshCw, CalendarDays } from 'lucide-react';
import { toast } from 'sonner';
import { lirePraticien, majTokenPlanning } from '../../lib/acces/praticien';
import { utilisateurCourant } from '../../lib/session';
import { getAppHost } from '../../lib/config';
import { BOUTON_PRINCIPAL, BOUTON_SECONDAIRE, Section } from './communs';

// ── Export du planning (flux iCalendar / webcal) ────────────────────────────────

export function SectionExportPlanning() {
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);

  useEffect(() => {
    void (async () => {
      const user = await utilisateurCourant();
      if (!user) { setLoading(false); return; }
      const { data } = await lirePraticien(user.id, 'token_planning_ics');
      setToken(data?.token_planning_ics ?? null);
      setLoading(false);
    })();
  }, []);

  function genToken(): string {
    const arr = new Uint8Array(32);
    crypto.getRandomValues(arr);
    return Array.from(arr).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  async function activerOuRegenerer(regeneration: boolean) {
    if (regeneration && !window.confirm(
      "L'ancien lien ne marchera plus : il faudra remettre le nouveau dans votre calendrier. Continuer ?"
    )) {
      return;
    }
    setWorking(true);
    const user = await utilisateurCourant();
    if (!user) { setWorking(false); toast.error('Utilisateur non connecté'); return; }
    const nouveauToken = genToken();
    const { error } = await majTokenPlanning(user.id, nouveauToken);
    setWorking(false);
    if (error) { toast.error(`Erreur : ${error.message}`); return; }
    setToken(nouveauToken);
    toast.success(regeneration ? 'Nouveau lien créé' : 'Lien de calendrier créé');
  }

  const urlHttps = token ? `https://${getAppHost()}/api/planning/ics?token=${token}` : '';
  const urlWebcal = token ? `webcal://${getAppHost()}/api/planning/ics?token=${token}` : '';

  return (
    <Section titre="Voir mon agenda dans Google Agenda ou sur iPhone"
      aide="Vos rendez-vous Horizon apparaissent dans votre calendrier personnel. L'inverse n'est pas vrai : pour changer un rendez-vous, passez par Horizon.">
      {loading ? <p className="m-0 text-sm text-gray-500">Chargement…</p> : !token ? (
        <button type="button" onClick={() => activerOuRegenerer(false)} disabled={working} className={BOUTON_SECONDAIRE}>
          <CalendarDays size={16} aria-hidden="true" />{working ? 'Création…' : 'Créer mon lien de calendrier'}
        </button>
      ) : (<>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => { navigator.clipboard.writeText(urlHttps).then(() => toast('Lien copié'), () => toast.error('Copie refusée par le navigateur')); }} className={BOUTON_PRINCIPAL}>
            <Copy size={16} aria-hidden="true" />Copier le lien
          </button>
          <a href={urlWebcal} className={BOUTON_SECONDAIRE}><CalendarDays size={16} aria-hidden="true" />Ouvrir dans mon calendrier</a>
        </div>
        <details className="text-sm text-gray-600">
          <summary className="cursor-pointer font-semibold">Comment faire ?</summary>
          <div className="mt-2 space-y-2">
            <p className="m-0"><strong>iPhone</strong> : touchez « Ouvrir dans mon calendrier », puis « S'abonner ».</p>
            <p className="m-0"><strong>Google Agenda</strong> : sur agenda.google.com, à côté de « Autres agendas », cliquez sur « + », puis « À partir de l'URL », et collez le lien. Google met plusieurs heures à afficher un changement.</p>
          </div>
        </details>
        <details className="text-sm text-gray-600">
          <summary className="cursor-pointer font-semibold">Quelqu'un d'autre a ce lien ?</summary>
          <p className="m-0 mt-2 mb-3">Toute personne qui a ce lien voit votre agenda. Un nouveau lien coupe l'ancien : vous devrez le remettre dans votre calendrier.</p>
          <button type="button" onClick={() => activerOuRegenerer(true)} disabled={working} className={BOUTON_SECONDAIRE}><RefreshCw size={16} aria-hidden="true" />Créer un nouveau lien</button>
        </details>
      </>)}
    </Section>
  );
}
