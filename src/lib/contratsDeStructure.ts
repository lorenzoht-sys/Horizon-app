// Fiche d'une structure : pour qui paie-t-elle ? (31/12/2026)
//
// Retour de Pierre : après avoir rempli les coordonnées de facturation, il cherchait la facture. Il manquait un choix, fait
// ailleurs (l'onglet Contrats du bénéficiaire). Il se fait maintenant ici, juste après les coordonnées. La règle ne change
// pas : être rattaché à une structure ne la rend jamais payeuse, c'est toujours un choix.
// Logique pure, testée (contratsDeStructure.test.ts).

import { ajouterMois } from './dates';
import { lirePayeur, resumePayeur } from './payeurContrat';
import { sansFacture, REGLEMENTS } from './reglementContrat';

export interface LigneStructure {
  participantId: string;
  contratId: string | null;
  /** « payee » : la structure reçoit la facture ; « a_choisir » : le bénéficiaire paie, un clic suffit ; « autre » : à changer dans le contrat. */
  etat: 'payee' | 'a_choisir' | 'autre' | 'sans_contrat';
  detail: string;
}

const jour = (iso: string) => iso.split('-').reverse().join('/');

export function contratsDeStructure({ structureId, rattaches, contrats, aujourdhui }: {
  structureId: string;
  /** Bénéficiaires rattachés à la structure. */
  rattaches: readonly string[];
  /** Lignes brutes de `contrats`. */
  contrats: readonly Record<string, unknown>[];
  aujourdhui: string;
}): LigneStructure[] {
  // Un contrat fini le mois dernier peut encore avoir sa facture à faire ; plus ancien, il n'est plus utile ici.
  const depuis = `${ajouterMois(aujourdhui, -1).slice(0, 7)}-01`;
  const utiles = contrats.filter(c =>
    (rattaches.includes(String(c.participant_id)) || c.payeur_structure_id === structureId)
    && (c.duree_indeterminee === true || String(c.date_fin ?? '9999') >= depuis));
  const parPersonne = new Map<string, number>();
  for (const c of utiles) parPersonne.set(String(c.participant_id), (parPersonne.get(String(c.participant_id)) ?? 0) + 1);

  const lignes = utiles.map((c): LigneStructure => {
    const participantId = String(c.participant_id);
    const p = lirePayeur(c);
    const base = { participantId, contratId: String(c.id) };
    // Deux contrats pour la même personne : la date dit duquel on parle.
    const quel = (parPersonne.get(participantId) ?? 0) > 1 ? ` · contrat du ${jour(String(c.date_debut))}` : '';
    if (sansFacture(p.reglement)) return { ...base, etat: 'autre', detail: `${REGLEMENTS.find(r => r.valeur === p.reglement)?.titre ?? ''}${quel}` };
    if (p.type === 'structure' && p.structureId === structureId) return { ...base, etat: 'payee', detail: `Une facture par mois à la structure${quel}` };
    if (p.type === 'beneficiaire') return { ...base, etat: 'a_choisir', detail: `Aujourd’hui, le bénéficiaire paie${quel}` };
    return { ...base, etat: 'autre', detail: `Payeur : ${resumePayeur(p, 'une autre structure')}${quel}` };
  });
  const sans = rattaches.filter(id => !parPersonne.has(id)).map((participantId): LigneStructure => ({
    participantId, contratId: null, etat: 'sans_contrat', detail: 'Pas de contrat en cours : aucune facture possible',
  }));
  return [...lignes, ...sans];
}
