import { useState, useEffect, useCallback } from 'react';
import { toast } from 'sonner';
import { supabase } from '../lib/supabase';
import { erreurEcriture } from '../lib/ecritureCiblee';
import { enregistrerModele, type ClientModeles, type ModeleAEnregistrer } from '../lib/acces/modelesProgramme';
import { rowToProgrammeModele } from '../lib/modelesProgrammeLecture';
import type { ProgrammeModele } from '../types';

// ── Hook ─────────────────────────────────────────────────────────────────────

/** Données du formulaire de modèle (ModelesProgrammePage, AppliquerModeleModal). */
export type ProgrammeModeleFormData = ModeleAEnregistrer;

// Relais du client réel vers l'interface minimale de modelesProgramme.ts.
const clientModeles: ClientModeles = {
  rpc: async (fonction, args) => {
    const { data, error } = await supabase.rpc(fonction, args);
    return { data, error };
  },
};

export function useProgrammesModeles() {
  const [modeles, setModeles] = useState<ProgrammeModele[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);

    // RLS scope déjà à praticien_id = auth.uid(), pas de filtre applicatif nécessaire.
    const { data: modeleRows, error } = await supabase
      .from('programmes_modeles')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Erreur chargement modèles:', error.message);
      toast.error('Vos modèles n’ont pas pu être chargés. Vérifiez votre connexion et rechargez la page.', { id: 'modeles-lecture' });
      setLoading(false);
      return;
    }

    // Séances, exercices et planning arrivent avec la ligne (colonne `contenu`).
    setModeles((modeleRows ?? []).map(row => rowToProgrammeModele(row as Record<string, unknown>)));
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  // ── Create / Update ─────────────────────────────────────────────────────────
  // Une seule fonction SQL, une transaction (lot Q-51, second volet) : le modèle est écrit en entier ou pas
  // du tout. Avant, une erreur en cours de route laissait un modèle vidé ou incomplet.

  // Renvoie l'identifiant du modèle créé, ou null en cas d'échec (rien n'est créé).
  const createModele = useCallback(async (data: ProgrammeModeleFormData): Promise<string | null> => {
    const modeleId = await enregistrerModele(clientModeles, null, data);
    await load();
    return modeleId;
  }, [load]);

  // Renvoie false en cas d'échec : le modèle est alors inchangé.
  const updateModele = useCallback(async (id: string, data: ProgrammeModeleFormData): Promise<boolean> => {
    const modeleId = await enregistrerModele(clientModeles, id, data);
    await load();
    return modeleId !== null;
  }, [load]);

  // ── Delete ───────────────────────────────────────────────────────────────────

  /** Vrai si le modèle a été supprimé ; sinon l'erreur a été affichée. */
  const deleteModele = useCallback(async (id: string): Promise<boolean> => {
    const error = erreurEcriture(await supabase.from('programmes_modeles').delete().eq('id', id).select('id'));
    if (error) {
      console.error('Erreur suppression modèle:', error);
      toast.error('Le modèle n’a pas pu être supprimé. Réessayez.');
      return false;
    }
    setModeles(prev => prev.filter(m => m.id !== id));
    return true;
  }, []);

  // ── Appliquer à un bénéficiaire ────────────────────────────────────────────
  // Un seul appel réseau : toute la copie en profondeur se fait dans la
  // fonction Postgres dupliquer_programme_modele (transaction unique).

  const appliquerModele = useCallback(async (modeleId: string, participantId: string): Promise<string | null> => {
    const { data, error } = await supabase.rpc('dupliquer_programme_modele', {
      p_modele_id: modeleId,
      p_participant_id: participantId,
    });
    if (error) { console.error('Erreur application du modèle:', error); return null; }
    return (data as string) ?? null;
  }, []);

  return {
    modeles,
    loading,
    createModele,
    updateModele,
    deleteModele,
    appliquerModele,
    reload: load,
  };
}
