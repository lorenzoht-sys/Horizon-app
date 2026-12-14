// Configuration de la génération de programme par IA : type, valeurs par
// défaut et objectifs proposés. Déplacés le 2026-12-14 depuis
// components/programme/ProgrammeIA.tsx : les hooks useProgrammeIA et
// useCreationProgrammeFiche en ont besoin, et un hook ne doit pas dépendre
// d'un composant (garde de couches, src/lib/acces/couches.test.ts).

export interface ConfigIA {
  objectif: string;
  objectifPersonnalise: string;
  frequence: number;
  duree: number;
  niveau: 1 | 2 | 3;
}

export const EMPTY_CONFIG_IA: ConfigIA = {
  objectif: 'equilibre',
  objectifPersonnalise: '',
  frequence: 3,
  duree: 45,
  niveau: 2,
};

export const OBJECTIFS_IA: { value: string; label: string }[] = [
  { value: 'equilibre',    label: 'Équilibre et prévention des chutes' },
  { value: 'force',        label: 'Renforcement musculaire' },
  { value: 'endurance',    label: 'Endurance et cardio' },
  { value: 'souplesse',    label: 'Souplesse et mobilité' },
  { value: 'autonomie',    label: 'Autonomie quotidienne' },
  { value: 'confiance',    label: "Confiance et reprise d'activité" },
  { value: 'personnalise', label: 'Personnalisé' },
];
