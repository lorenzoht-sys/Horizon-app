// Nom du fichier PDF d'un programme, partagé par la page Programme et la fiche
// bénéficiaire (2026-12-15). La fiche écrivait `replace(/s+/g, '-')`, sans la
// barre oblique : chaque « s » était remplacé par un tiret et les espaces
// restaient (« séances » → « -éance- »). La page Programme avait la bonne
// expression ; c'est sa règle, inchangée, qui est reprise ici.
export function nomFichierProgramme(prenom: string, nomProgramme: string): string {
  return `programme-${prenom.toLowerCase()}-${nomProgramme.toLowerCase().replace(/\s+/g, '-')}.pdf`;
}
