// Table `indisponibilites` : créneaux où le praticien n'est pas disponible.
import { supabase } from '../supabase';
import type { Indisponibilite } from '../../types';

/** D'anciennes lignes portent le jour en entier (« lundi ») : sans cela, le créneau s'affichait sans jour et l'agenda l'ignorait. */
export const lireIndisponibilite = (row: Record<string, unknown>): Indisponibilite => ({
  id: String(row.id),
  jour: String(row.jour).slice(0, 3) as Indisponibilite['jour'],
  heureDebut: String(row.heure_debut),
  heureFin: String(row.heure_fin),
  recurrente: row.recurrente !== false,
  label: typeof row.label === 'string' ? row.label : undefined,
});

export const listerIndisponibilites = () => supabase.from('indisponibilites').select('*').order('jour');

export const ajouterIndisponibilite = (ligne: object) => supabase.from('indisponibilites').insert(ligne);

export const supprimerIndisponibilite = (id: string) => supabase.from('indisponibilites').delete().eq('id', id).select('id');
