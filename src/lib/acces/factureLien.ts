// Edge Function facture-lien : lien personnel d'une facture envoyée par e-mail (2026-12-03).
// Appelée sans compte (verify_jwt = false) depuis la page publique /facture/<jeton> ; le jeton est la seule
// autorisation. `telecharger` demande en plus une URL signée de 60 s du PDF.
import { supabase } from '../supabase';
import { lireFactureDuLien, messageRefus, type FactureDuLien } from '../factureLien';

type ReponseLien =
  | { ok: true; facture: FactureDuLien; url: string | null }
  | { ok: false; expire: boolean; erreur: string };

export async function lireLienFacture(jeton: string, telecharger = false): Promise<ReponseLien> {
  const { data, error } = await supabase.functions.invoke('facture-lien', { body: { jeton, telecharger } });
  if (error) {
    // FunctionsHttpError : le corps JSON de la fonction porte le message lisible et le motif.
    const contexte = (error as { context?: Response }).context;
    const corps = await contexte?.json?.().catch(() => null);
    return { ok: false, expire: corps?.motif === 'expire', erreur: messageRefus(contexte?.status, corps?.erreur) };
  }
  const facture = lireFactureDuLien(data);
  if (!facture) return { ok: false, expire: false, erreur: messageRefus(500, null) };
  return { ok: true, facture, url: typeof data?.url === 'string' ? data.url : null };
}
