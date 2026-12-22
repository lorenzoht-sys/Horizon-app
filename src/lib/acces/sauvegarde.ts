// Restauration des données du praticien (Paramètres → Sauvegarde). L'export lit listerMesBeneficiaires (mesDonnees.ts).
import { supabase } from '../supabase';

export const restaurerParticipant = (ligne: object) => supabase.from('participants').upsert(ligne);

export const restaurerBilan = (ligne: object) => supabase.from('bilans').upsert(ligne);

export const restaurerProgramme = (ligne: object) => supabase.from('programmes').upsert(ligne);
