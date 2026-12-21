// Résultats d'un bilan que le praticien peut partager avec le bénéficiaire, test par test, et
// colonnes de la table `bilans` que chacun libère (21/12/2026, retour de Pierre du 20/12).
//
// Avant : cinq résultats seulement se partageaient (équilibre, force des jambes, force des mains,
// mobilité, endurance), sous des noms de catégories. Les autres tests ne se partageaient pas, et
// certains de leurs résultats partaient pourtant vers le navigateur du bénéficiaire sans
// condition. Désormais chaque test du catalogue a sa case, au nom du test ; une colonne n'est
// envoyée que si la case de son test est cochée sur ce bilan.
//
// Sans import : ce fichier est lu par api/patient/me.ts (NodeNext) comme par l'écran.
// Les cinq premières clés sont celles déjà enregistrées dans `bilans.visible_beneficiaire`
// (jsonb) : elles ne changent pas, les partages existants restent valables.

export const CLES_PARTAGE = [
  'equilibre', 'force', 'handGrip', 'mobilite', 'endurance',
  'souplesse', 'marche10m', 'berg', 'tinetti', 'apley', 'adl', 'memoire', 'moca', 'eva',
] as const;

export type ClePartage = (typeof CLES_PARTAGE)[number];

/** Colonnes de `bilans` retirées de la réponse au bénéficiaire tant que le test n'est pas partagé. */
export const COLONNES_PAR_RESULTAT: Record<ClePartage, readonly string[]> = {
  equilibre: ['equilibre_droite', 'equilibre_gauche'],
  force: ['chair_stand_30'],
  handGrip: ['hand_grip_droite', 'hand_grip_gauche'],
  mobilite: ['tug_3m'],
  endurance: [
    'tm6_distance_metres', 'tm6_repetitions', 'tm6_fc_avant', 'tm6_fc_apres',
    'tm6_fc_1min', 'tm6_fc_2min', 'tm6_spo2_avant', 'tm6_spo2_apres',
    'tm6_spo2_1min', 'tm6_spo2_2min', 'tm6_borg_rpe',
    'tm6_mode', 'tm6_nb_pas', 'tm6_nb_tours', 'tm6_duree_mode', 'tm6_duree_cible_secondes',
    'tm6_duree_reelle_secondes', 'tm6_nb_pauses', 'tm6_duree_pauses_secondes', 'tm6_pauses_detail',
    'tm6_mesures_par_minute', 'tm6_variante_id',
  ],
  souplesse: ['souplesse_methode', 'souplesse_valeur'],
  marche10m: ['marche10m_habituel', 'marche10m_max'],
  berg: ['berg_data'],
  tinetti: ['tinetti_data'],
  apley: ['apley_data'],
  adl: ['adl_data', 'iadl_data'],
  memoire: ['memoire_score_immediat', 'memoire_score_differe', 'memoire_dubois'],
  moca: ['moca_score'],
  eva: ['douleur_eva'],
};
