// Données du portail structure, telles que la page les utilise (lecture de api/structure/data.ts).

import type { Seance } from '../../types';
import type { BilanPortail } from '../../lib/profilPortail';
import type { ContexteBilan } from '../../lib/tableauDeBord';
import type { CoursPortail, PresencePortail } from '../../lib/portailStructure';

export interface ProgrammePortail { id: string; titre: string; objectif: string | null; actif: boolean; dateCreation: string }

export interface BeneficiairePortail {
  id: string;
  prenom: string;
  nom: string;
  dateNaissance: string | null;
  dateCreation: string | null;
  archive: boolean;
  bilans: BilanPortail[];
  programmes: ProgrammePortail[];
}

export interface DocumentPortail { id: string; participantId: string | null; type: string | null; contenu: string; date: string | null }

export interface PraticienPortail { prenom: string; nom: string; titre?: string | null; email?: string | null; telephone?: string | null }

/** Tout ce qu'une vue reçoit : les données et les deux calculs communs. */
export interface DonneesPortail {
  aujourdhui: string;
  structureNom: string;
  praticien: PraticienPortail | null;
  beneficiaires: BeneficiairePortail[];
  seances: Seance[];
  cours: CoursPortail[];
  presences: PresencePortail[];
  documents: DocumentPortail[];
  contexteDe: (b: BeneficiairePortail) => ContexteBilan;
  nomDe: (participantId: string) => string;
}

// Types écrits par l'assistant (« Partager avec la structure », AssistantPage.tsx : `type_document` =
// l'action de l'assistant). Un type inconnu s'affiche « Document ».
export const LIBELLES_DOCUMENTS: Record<string, string> = {
  compte_rendu: 'Compte rendu',
  compte_rendu_medecin: 'Compte rendu pour le médecin',
  compte_rendu_famille: 'Compte rendu pour la famille',
  interpretation: 'Interprétation du bilan',
  contre_indications: 'Précautions',
};

export function telechargerDocument(d: DocumentPortail, nomBeneficiaire: string): void {
  const blob = new Blob([d.contenu], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const libelle = (d.type && LIBELLES_DOCUMENTS[d.type]) || 'Document';
  a.download = `${libelle}-${nomBeneficiaire}-${d.date ?? ''}.txt`.replace(/\s+/g, '-');
  a.click();
  URL.revokeObjectURL(url);
}
