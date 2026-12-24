// Table `structures` : lecture directe d'une structure partenaire, et sa fiche de facturation.
import { supabase } from '../supabase';
import { SELECT_FACTURATION_STRUCTURE } from '../facturationStructure';

export const lireStructure = (id: string) => supabase.from('structures').select('*').eq('id', id).single();

export const listerStructuresPayeuses = (praticienId: string) =>
  supabase.from('structures').select(SELECT_FACTURATION_STRUCTURE).eq('praticien_id', praticienId).order('nom');

export const majFacturationStructure = (id: string, miseAJour: object) =>
  supabase.from('structures').update(miseAJour).eq('id', id).select(SELECT_FACTURATION_STRUCTURE);
