// Écritures d'un changement de tarif de contrat (tarifs_contrats), selon le plan calculé par
// planChangementTarif (src/lib/tarifsContrats.ts).
//
// Historique (2026-12-16, repéré par le test sur base locale de la PR 308) : le remplacement d'une
// version qui commence le jour même se faisait par un DELETE puis un INSERT. Or `authenticated` n'a
// que SELECT, INSERT et UPDATE sur tarifs_contrats (baseline 20260528000000) : le DELETE était refusé
// (42501) et changer deux fois le tarif d'un contrat le même jour échouait avec un message d'erreur
// technique. On met désormais à jour les montants de cette version, en une seule requête :
//   - aucun droit nouveau (pas de migration), et plus de fenêtre où le contrat n'a aucun tarif si
//     l'INSERT échoue après le DELETE ;
//   - l'inaltérabilité est la même : le trigger tarifs_utilises_inalterables (20261006100300) refuse
//     de changer le tarif ou les frais d'une version utilisée par une facture émise, comme il en
//     refusait la suppression ;
//   - les brouillons gardent leur référence à la version et sont recalculés par le trigger
//     tarifs_recalcul_brouillons_maj (20261011100000).
// Le client est passé en paramètre pour que tests/db/tarif-meme-jour.spec.ts rejoue ce code exact
// avec la session d'un vrai praticien.
import type { SupabaseClient } from '@supabase/supabase-js';
import { tarifContratToDb } from '../mappers';
import type { planChangementTarif } from '../tarifsContrats';

type Plan = Exclude<ReturnType<typeof planChangementTarif>, { erreur: string }>;

export type ResultatChangementTarif =
  | { ok: true }
  | { ok: false; etape: 'remplacement' | 'fermeture' | 'creation'; message: string };

export async function appliquerChangementTarif(
  client: SupabaseClient,
  contratId: string,
  plan: Plan,
  tarifSeance: number,
  fraisDeplacement: number,
): Promise<ResultatChangementTarif> {
  if (plan.remplacer) {
    const { data, error } = await client
      .from('tarifs_contrats')
      .update({ tarif_seance: tarifSeance, frais_deplacement: fraisDeplacement })
      .eq('id', plan.remplacer)
      .select('id');
    if (error) return { ok: false, etape: 'remplacement', message: error.message };
    // Une ligne filtrée par la RLS (ou déjà supprimée) ne renvoie pas d'erreur : rien n'a changé.
    if (!data || data.length === 0) return { ok: false, etape: 'remplacement', message: 'Version de tarif introuvable' };
    return { ok: true };
  }

  if (plan.fermer) {
    const { error } = await client
      .from('tarifs_contrats')
      .update({ date_fin_validite: plan.fermer.dateFin })
      .eq('id', plan.fermer.id);
    if (error) return { ok: false, etape: 'fermeture', message: error.message };
  }

  const { error } = await client.from('tarifs_contrats').insert(
    tarifContratToDb({ contratId, tarifSeance, fraisDeplacement, dateDebutValidite: plan.dateDebut, dateFinValidite: undefined }),
  );
  if (error) return { ok: false, etape: 'creation', message: error.message };
  return { ok: true };
}
