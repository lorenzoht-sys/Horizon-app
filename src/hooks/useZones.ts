import { useState, useEffect } from 'react';
import { toast } from 'sonner';
import { v4 as uuidv4 } from 'uuid';
import type { ZoneGeographique, JourSemaine, Participant } from '../types';
import { COULEURS_ZONES } from '../types';
import { kMeans } from '../utils/kmeans';
import { supabase } from '../lib/supabase';
import { erreurEcriture } from '../lib/ecritureCiblee';
import { dbToZone, zoneToDb } from '../lib/mappers';

export function useZones() {
  const [zones, setZones] = useState<ZoneGeographique[]>([]);

  useEffect(() => {
    let cancelled = false;
    supabase
      .from('zones_geographiques')
      .select('*')
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) { console.error('Erreur chargement zones:', error); return; }
        setZones((data ?? []).map(dbToZone));
      });
    return () => { cancelled = true; };
  }, []);

  function signaler(erreur: { message: string }) {
    console.error('Erreur enregistrement zones:', erreur.message);
    toast.error('Vos zones n’ont pas pu être enregistrées. Vérifiez votre connexion et réessayez.');
  }

  /** Faux si rien n'a été enregistré (l'erreur est déjà affichée) : l'écran garde alors l'ancienne valeur. */
  async function modifierZone(id: string, valeurs: { nom?: string; jours_assignes?: JourSemaine[]; participant_ids?: string[] }): Promise<boolean> {
    const erreur = erreurEcriture(await supabase.from('zones_geographiques').update(valeurs).eq('id', id).select('id'));
    if (erreur) { signaler(erreur); return false; }
    return true;
  }

  /** Vrai si les nouvelles zones sont enregistrées. */
  async function calculerZones(participants: Participant[], k: number): Promise<boolean> {
    const points = participants
      .filter(p => p.coordonnees && !p.geocodeFailed)
      .map(p => ({ id: p.id, lat: p.coordonnees!.lat, lng: p.coordonnees!.lng }));

    const clusters = kMeans(points, k);

    const participantById = new Map(participants.map(p => [p.id, p]));

    // Ville dominante de chaque cluster (la plus fréquente parmi les adresseVille)
    const clusterData = clusters
      .filter(cl => cl.points.length > 0)
      .map((cl, i) => {
        const villes = cl.points
          .map(pt => participantById.get(pt.id)?.adresseVille?.trim())
          .filter((v): v is string => !!v);
        const freq = new Map<string, number>();
        for (const v of villes) freq.set(v, (freq.get(v) ?? 0) + 1);
        const villeDominante = [...freq.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
        return { cl, i, villeDominante, centroide: cl.centroide };
      });

    // Grouper par ville pour détecter les homonymes → point cardinal
    const byVille = new Map<string, typeof clusterData>();
    for (const d of clusterData) {
      const key = d.villeDominante ?? '';
      const g = byVille.get(key) ?? [];
      g.push(d);
      byVille.set(key, g);
    }

    // Angle depuis le nord (0°=N, 90°=E) → direction en français
    function cardinal(dlat: number, dlng: number): string {
      const angle = Math.atan2(dlng, dlat) * 180 / Math.PI;
      const dirs = ['Nord', 'Nord-Est', 'Est', 'Sud-Est', 'Sud', 'Sud-Ouest', 'Ouest', 'Nord-Ouest'];
      return dirs[Math.round(((angle % 360) + 360) % 360 / 45) % 8];
    }

    const nouvelles: ZoneGeographique[] = clusterData.map((d, i) => {
      let nom: string;
      if (!d.villeDominante) {
        nom = `Zone ${i + 1}`;
      } else {
        const groupe = byVille.get(d.villeDominante)!;
        if (groupe.length === 1) {
          nom = `Zone ${d.villeDominante}`;
        } else {
          // Centroïde du groupe (moyenne des centroïdes de la même ville)
          const gcLat = groupe.reduce((s, g) => s + g.centroide.lat, 0) / groupe.length;
          const gcLng = groupe.reduce((s, g) => s + g.centroide.lng, 0) / groupe.length;
          nom = `Zone ${d.villeDominante} ${cardinal(d.centroide.lat - gcLat, d.centroide.lng - gcLng)}`;
        }
      }
      return {
        id: uuidv4(),
        nom,
        couleur: COULEURS_ZONES[i % COULEURS_ZONES.length],
        participantIds: d.cl.points.map(p => p.id),
        centroide: d.cl.centroide,
        joursAssignes: [],
      };
    });

    // Les nouvelles zones d'abord, puis le retrait des anciennes par identifiant : l'inverse effaçait
    // noms et jours choisis avant de savoir si les nouvelles étaient enregistrées (22/12/2026).
    if (nouvelles.length > 0) {
      const erreur = erreurEcriture(await supabase.from('zones_geographiques').insert(nouvelles.map(zoneToDb)).select('id'));
      if (erreur) { signaler(erreur); return false; }
    }
    if (zones.length > 0) {
      const erreur = erreurEcriture(await supabase.from('zones_geographiques').delete().in('id', zones.map(z => z.id)).select('id'));
      if (erreur) { signaler(erreur); return false; }
    }
    setZones(nouvelles);
    return true;
  }

  async function renommerZone(id: string, nom: string) {
    if (!await modifierZone(id, { nom })) return;
    setZones(prev => prev.map(z => z.id === id ? { ...z, nom } : z));
  }

  async function assignerJours(id: string, jours: JourSemaine[]) {
    if (!await modifierZone(id, { jours_assignes: jours })) return;
    setZones(prev => prev.map(z => z.id === id ? { ...z, joursAssignes: jours } : z));
  }

  async function deplacerPatient(participantId: string, versZoneId: string) {
    const newZones = zones.map(z => ({
      ...z,
      participantIds: z.id === versZoneId
        ? [...z.participantIds.filter(id => id !== participantId), participantId]
        : z.participantIds.filter(id => id !== participantId),
    }));

    // La zone d'arrivée d'abord : en cas de coupure, la personne est dans deux zones, jamais dans aucune.
    const changees = newZones
      .filter(z => z.participantIds.join() !== zones.find(a => a.id === z.id)?.participantIds.join())
      .sort((a, b) => Number(b.id === versZoneId) - Number(a.id === versZoneId));
    for (const z of changees) {
      if (!await modifierZone(z.id, { participant_ids: z.participantIds })) return;
    }
    setZones(newZones);
  }

  function zoneDePatient(participantId: string): ZoneGeographique | undefined {
    return zones.find(z => z.participantIds.includes(participantId));
  }

  return { zones, calculerZones, renommerZone, assignerJours, deplacerPatient, zoneDePatient };
}
