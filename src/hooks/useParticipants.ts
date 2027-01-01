import { useState, useEffect, useCallback, useRef } from 'react';
import type { Participant, Bilan } from '../types';
import { v4 as uuidv4 } from 'uuid';
import { genererCodeAcces } from '../utils/codeAcces';
import { geocodeAdresse } from '../utils/geocodeAdresse';
import { supabase } from '../lib/supabase';
import { utilisateurCourant } from '../lib/session';
import { dbToParticipant, participantToDb, bilanToDb } from '../lib/mappers';
import { champsModifies } from '../lib/champsModifies';
import { erreurEcriture, MESSAGE_LIGNE_INTROUVABLE } from '../lib/ecritureCiblee';
import { listerMesBeneficiaires } from '../lib/acces/mesDonnees';
import { lireDossier } from '../lib/acces/dossier';
import { separerParArchivage } from '../lib/archivage';
import { messageSuppressionBeneficiaire } from '../lib/suppressionBeneficiaire';
import { supprimerBrouillon } from './useBrouillonBilan';
import { dateCivileParis } from '../lib/tarifsContrats';
import { couperBilansAutomatiques, supprimerBrouillonBilanEnLigne, supprimerRendezVousAVenir } from '../lib/acces/archivage';

function hasAddress(p: Pick<Participant, 'adresseRue' | 'adresseVille'>): boolean {
  return Boolean(p.adresseRue?.trim() && p.adresseVille?.trim());
}

// Nombre d'essais en cas de collision improbable sur code_acces (espace de
// 31^8 codes possibles — voir src/utils/codeAcces.ts). Le code est tiré par la
// base (20261220120000) : un nouvel essai en fait tirer un autre.
const MAX_TENTATIVES_CODE_ACCES = 5;

type Lecture = { data: unknown[] | null; error: { message: string } | null };

/** Tous les bénéficiaires du praticien connecté : accueil, listes, agenda, statistiques. */
export function useParticipants() {
  const { fiches, ...reste } = useFiches('liste', listerMesBeneficiaires);
  // Vue par défaut pour les écrans du quotidien (tournée, dashboard,
  // sélecteurs) : exclut les bénéficiaires archivés. `participants` reste
  // volontairement complet et inchangé — les écrans de stats/facturation
  // (StatsPage.tsx, DossierPDF.tsx) doivent continuer à
  // tout compter, archivage ou non.
  const { actifs: participantsActifs, archives: participantsArchives } = separerParArchivage(fiches);
  return { participants: fiches, participantsActifs, participantsArchives, ...reste };
}

/**
 * UN bénéficiaire, avec les mêmes actions que la liste. Pour toute page qui n'affiche qu'un dossier (2026-12-22) :
 * elles chargeaient toute la liste pour y chercher une ligne, donc ne pouvaient ouvrir que ses propres dossiers.
 */
export function useDossier(participantId: string | undefined) {
  const { fiches, loading, ...actions } = useFiches(participantId ?? '', async () => {
    if (!participantId) return { data: [], error: null };
    const { data, error } = await lireDossier(participantId);
    return error ? { data: null, error } : { data: data ? [data] : [], error: null };
  });
  // Le temps d'un rendu après un changement d'adresse, la fiche en mémoire est encore la précédente.
  const participant = fiches.find(p => p.id === participantId);
  return { participant, loading, ...actions };
}

/** Fiches en mémoire et écritures, communes à la liste et au dossier seul. `cle` : ce qui est lu ; en changer relit. */
function useFiches(cle: string, lire: () => Promise<Lecture>) {
  const [participants, setParticipants] = useState<Participant[]>([]);
  // Clé de la dernière lecture terminée : vrai « en chargement » dès le rendu où la clé change, sans clignoter
  // sur « introuvable ».
  const [cleLue, setCleLue] = useState<string | null>(null);
  const loading = cleLue !== cle;
  const participantsRef = useRef(participants);
  const lireRef = useRef(lire);
  useEffect(() => { lireRef.current = lire; });

  useEffect(() => {
    participantsRef.current = participants;
  }, [participants]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error } = await lireRef.current();
      if (cancelled) return;
      // Échec : on reste « en chargement », le bandeau le dit (src/lib/lectureRatee.ts). Une liste vide serait fausse.
      if (error) { console.error('Erreur chargement participants:', error); return; }
      setParticipants((data ?? []).map(dbToParticipant));
      setCleLue(cle);
    })();
    return () => { cancelled = true; };
  }, [cle]);

  function runGeocode(id: string, rue: string, cp: string, ville: string) {
    void geocodeAdresse(rue, cp, ville).then(async coords => {
      if (coords) {
        const { error } = await supabase.from('participants')
          .update({ coordonnees_lat: coords.lat, coordonnees_lng: coords.lng })
          .eq('id', id);
        if (error) console.error('Erreur enregistrement de la position:', error); // la carte la recalculera
      }
      setParticipants(prev =>
        prev.map(p =>
          p.id === id
            ? coords
              ? { ...p, geocodeFailed: false, coordonnees: { lat: coords.lat, lng: coords.lng, geocodeeAt: '' } }
              : { ...p, geocodeFailed: true }
            : p
        )
      );
    });
  }

  const addParticipant = useCallback(async (data: Omit<Participant, 'id' | 'bilans'>) => {
    const newP: Participant = { tags: [], ...data, id: uuidv4(), codeAcces: genererCodeAcces(), bilans: [] };
    const user = await utilisateurCourant();
    for (let tentative = 0; tentative < MAX_TENTATIVES_CODE_ACCES; tentative++) {
      const dbRow = { ...participantToDb(newP), praticien_id: user?.id ?? null };
      // Le code retenu est celui que renvoie la base : depuis 20261220120000, un
      // trigger remplace le code proposé par un code tiré côté serveur (audit du
      // 2026-12-09, F201). Avant cette migration, c'est le même que celui envoyé.
      const { data, error } = await supabase.from('participants').insert(dbRow).select('code_acces').single();
      if (!error) {
        newP.codeAcces = data?.code_acces ?? newP.codeAcces;
        break;
      }
      const collisionCodeAcces = error.code === '23505' && error.message.includes('code_acces');
      if (!collisionCodeAcces || tentative === MAX_TENTATIVES_CODE_ACCES - 1) {
        console.error('Erreur ajout participant:', error); throw error;
      }
      newP.codeAcces = genererCodeAcces();
    }
    if (hasAddress(newP)) runGeocode(newP.id, newP.adresseRue!, newP.adresseCodePostal ?? '', newP.adresseVille!);
    setParticipants(prev => {
      const next = [newP, ...prev];
      return next;
    });
    return newP;
  }, []);

  const updateParticipant = useCallback(async (id: string, data: Partial<Omit<Participant, 'id'>>) => {
    const current = participantsRef.current.find(p => p.id === id);
    if (!current) throw new Error(MESSAGE_LIGNE_INTROUVABLE);
    const merged = { ...current, ...data };
    const modifies = champsModifies(participantToDb(current), participantToDb(merged));
    const error = Object.keys(modifies).length > 0
      ? erreurEcriture(await supabase.from('participants').update(modifies).eq('id', id).select('id'))
      : null;
    if (error) {
      console.error('Erreur mise à jour participant:', error);
      throw new Error(error.message);
    }
    const addressChanged = 'adresseRue' in data || 'adresseVille' in data || 'adresseCodePostal' in data;
    if (addressChanged) {
      const rue = data.adresseRue ?? current.adresseRue ?? '';
      const cp  = data.adresseCodePostal ?? current.adresseCodePostal ?? '';
      const ville = data.adresseVille ?? current.adresseVille ?? '';
      if (rue.trim() && ville.trim()) runGeocode(id, rue, cp, ville);
    }
    setParticipants(prev => prev.map(p => p.id === id ? { ...p, ...data } : p));
  }, []);

  const geocodeParticipant = useCallback((id: string) => {
    const p = participantsRef.current.find(pp => pp.id === id);
    if (!p || !hasAddress(p)) return;
    runGeocode(id, p.adresseRue!, p.adresseCodePostal ?? '', p.adresseVille!);
  }, []);

  // Ne retire le bénéficiaire de la liste QUE si la base a réellement supprimé la ligne. Avant le
  // 2026-10-20, l'erreur était ignorée : une suppression refusée (historique financier) faisait quand même
  // disparaître la fiche jusqu'au rechargement. `select('id')` : sans lui, une suppression qui ne touche
  // aucune ligne (RLS) passerait pour un succès.
  const deleteParticipant = useCallback(async (id: string): Promise<{ ok: true } | { erreur: string }> => {
    const { data, error } = await supabase.from('participants').delete().eq('id', id).select('id');
    if (error) return { erreur: messageSuppressionBeneficiaire(error) };
    if (!data || data.length === 0) return { erreur: 'Suppression impossible : ce bénéficiaire n\'a pas été trouvé.' };
    setParticipants(prev => prev.filter(p => p.id !== id));
    return { ok: true };
  }, []);

  const addBilan = useCallback(async (participantId: string, bilan: Omit<Bilan, 'id'>) => {
    const newBilan: Bilan = { ...bilan, id: uuidv4() };
    const { error } = await supabase.from('bilans').insert(bilanToDb(participantId, newBilan));
    if (error) {
      console.error('Erreur ajout bilan:', error);
      throw new Error(error.message);
    }
    setParticipants(prev => prev.map(p =>
      p.id === participantId ? { ...p, bilans: [...p.bilans, newBilan] } : p
    ));
    return newBilan;
  }, []);

  const updateBilan = useCallback(async (participantId: string, bilanId: string, data: Partial<Bilan>) => {
    const current = participantsRef.current.find(p => p.id === participantId)?.bilans.find(b => b.id === bilanId);
    if (!current) throw new Error(MESSAGE_LIGNE_INTROUVABLE);
    const merged = { ...current, ...data };
    const modifies = champsModifies(bilanToDb(participantId, current), bilanToDb(participantId, merged));
    const error = Object.keys(modifies).length > 0
      ? erreurEcriture(await supabase.from('bilans').update(modifies).eq('id', bilanId).select('id'))
      : null;
    if (error) {
      console.error('Erreur mise à jour bilan:', error);
      throw new Error(error.message);
    }
    setParticipants(prev => prev.map(p =>
      p.id === participantId
        ? { ...p, bilans: p.bilans.map(b => b.id === bilanId ? { ...b, ...data } : b) }
        : p
    ));
  }, []);

  const deleteBilan = useCallback(async (participantId: string, bilanId: string) => {
    // Même règle que deleteParticipant : un refus de la base ne doit pas faire disparaître le bilan de l'écran.
    const error = erreurEcriture(await supabase.from('bilans').delete().eq('id', bilanId).select('id'));
    if (error) {
      console.error('Erreur suppression bilan:', error);
      throw new Error(error.message);
    }
    setParticipants(prev => prev.map(p =>
      p.id === participantId
        ? { ...p, bilans: p.bilans.filter(b => b.id !== bilanId) }
        : p
    ));
  }, []);

  // Archivage : bascule manuelle, distincte du statut des contrats (voir
  // Participant.archive, types/index.ts). date_archivage posée/vidée avec
  // le flag pour tracer depuis quand — jamais dérivée de l'absence de
  // contrat actif ailleurs dans le code.
  /**
   * Archive (ou désarchive) un bénéficiaire. À l'archivage, retire aussi ce qui appelle encore une
   * action (demande de Pierre du 30/11/2026) : bilan commencé (sur cet appareil et en ligne), bilans
   * automatiques, et, si `retirerRendezVous`, les rendez-vous encore planifiés à partir d'aujourd'hui.
   * Le dossier, les bilans saisis, les séances passées et les factures ne bougent pas. Le
   * désarchivage ne recrée rien. Un échec du nettoyage n'annule pas l'archivage : il est signalé.
   */
  const archiverParticipant = useCallback(async (
    id: string,
    archive: boolean,
    options: { retirerRendezVous?: boolean } = {},
  ): Promise<{ rendezVousRetires: number; nettoyageIncomplet: boolean }> => {
    const aujourdhui = dateCivileParis();
    await updateParticipant(id, { archive, dateArchivage: archive ? aujourdhui : undefined });
    const resultat = { rendezVousRetires: 0, nettoyageIncomplet: false };
    if (!archive) return resultat;

    supprimerBrouillon(id);
    const [brouillon, bilansAuto] = await Promise.all([supprimerBrouillonBilanEnLigne(id), couperBilansAutomatiques(id)]);
    for (const { error } of [brouillon, bilansAuto]) {
      if (error) { console.error('Archivage : nettoyage incomplet', error); resultat.nettoyageIncomplet = true; }
    }
    if (options.retirerRendezVous) {
      const { data, error } = await supprimerRendezVousAVenir(id, aujourdhui);
      if (error) { console.error('Archivage : rendez-vous non retirés', error); resultat.nettoyageIncomplet = true; }
      else resultat.rendezVousRetires = data?.length ?? 0;
    }
    return resultat;
  }, [updateParticipant]);

  return {
    fiches: participants,
    loading,
    addParticipant,
    updateParticipant,
    deleteParticipant,
    archiverParticipant,
    geocodeParticipant,
    addBilan,
    updateBilan,
    deleteBilan,
  };
}
