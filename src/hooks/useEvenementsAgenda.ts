import { useState, useEffect } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { toast } from 'sonner';
import type { EvenementAgenda } from '../types';
import { supabase } from '../lib/supabase';
import { dbToEvenementAgenda, evenementAgendaToDb } from '../lib/mappers';
import { erreurEcriture } from '../lib/ecritureCiblee';
import { lireToutesLesPages } from '../lib/acces/pagination';

export function useEvenementsAgenda() {
  const [evenements, setEvenements] = useState<EvenementAgenda[]>([]);

  useEffect(() => {
    let cancelled = false;
    // Lecture paginée (2026-12-18, Q-61) : PostgREST plafonne à 1000 lignes et
    // taisait le reste. Départage `created_at` (même sens que le premier critère,
    // au plus près de l'ancien ordre des ex aequo) puis `id` (ordre total, pages
    // stables). `created_at` est nullable dans le schéma, d'où `nullsFirst: false`
    // explicite : les lignes sans date de création toujours en dernier.
    lireToutesLesPages((de, a) => supabase
      .from('evenements_agenda')
      .select('*')
      .order('date', { ascending: true })
      .order('created_at', { ascending: true, nullsFirst: false })
      .order('id', { ascending: true })
      .range(de, a))
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) { console.error('Erreur chargement événements agenda:', error); return; }
        setEvenements((data ?? []).map(dbToEvenementAgenda));
      });
    return () => { cancelled = true; };
  }, []);

  async function creerEvenement(data: Omit<EvenementAgenda, 'id'>): Promise<EvenementAgenda> {
    const nouveau: EvenementAgenda = { ...data, id: uuidv4() };
    const { error } = await supabase.from('evenements_agenda').insert(evenementAgendaToDb(nouveau));
    if (error) {
      console.error('Erreur création événement agenda:', error);
      toast.error("Impossible de créer l'événement.");
      throw new Error(error.message);
    }
    setEvenements(prev => [...prev, nouveau]);
    return nouveau;
  }

  /** Plusieurs événements en une seule écriture : tout est créé, ou rien (absence de plusieurs jours). */
  async function creerEvenements(data: Omit<EvenementAgenda, 'id'>[]): Promise<boolean> {
    if (data.length === 0) return true;
    const nouveaux: EvenementAgenda[] = data.map(d => ({ ...d, id: uuidv4() }));
    const { error } = await supabase.from('evenements_agenda').insert(nouveaux.map(e => evenementAgendaToDb(e)));
    if (error) {
      console.error('Erreur création événements agenda:', error);
      toast.error("L'absence n'a pas été enregistrée. Réessayez.");
      return false;
    }
    setEvenements(prev => [...prev, ...nouveaux]);
    return true;
  }

  // Mise à jour de la ligne existante (même id) : l'UID iCal « evenement-<id> » ne change pas,
  // Google Agenda met donc à jour l'événement au lieu d'en créer un second.
  async function modifierEvenement(id: string, data: Omit<EvenementAgenda, 'id'>): Promise<boolean> {
    const { error } = await supabase.from('evenements_agenda').update(evenementAgendaToDb(data)).eq('id', id);
    if (error) {
      console.error('Erreur modification événement agenda:', error);
      toast.error("Impossible de modifier l'événement.");
      return false;
    }
    setEvenements(prev => prev.map(e => (e.id === id ? { ...data, id } : e)));
    return true;
  }

  /** Vrai si la suppression a eu lieu ; « Événement supprimé » s'affichait aussi après un échec (23/12/2026). */
  async function supprimerEvenements(ids: readonly string[]): Promise<boolean> {
    const error = erreurEcriture(await supabase.from('evenements_agenda').delete().in('id', [...ids]).select('id'));
    if (error) {
      console.error('Erreur suppression événement agenda:', error);
      toast.error("Impossible de supprimer l'événement.");
      return false;
    }
    setEvenements(prev => prev.filter(e => !ids.includes(e.id)));
    return true;
  }

  return { evenements, creerEvenement, creerEvenements, modifierEvenement, supprimerEvenements };
}
