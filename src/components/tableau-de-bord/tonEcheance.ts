import type { EtatEcheance } from '../../lib/tableauDeBord';
import type { TonPastille } from '../ui/Carte';

/** Couleur d'une échéance de bilan, la même sur l'accueil de l'ordinateur et du téléphone. */
export const TON_ECHEANCE: Record<EtatEcheance, TonPastille> = { retard: 'rouge', a_saisir: 'orange', a_confirmer: 'orange', initial: 'orange', bientot: 'orange', planifie: 'vert', a_jour: 'neutre', aucun: 'neutre' };
