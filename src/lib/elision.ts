/** « de Camille », « d’Alix » : le prénom avec sa préposition, élidée devant une voyelle ou un h. */
export const dePrenom = (prenom: string) => (/^[aeiouyhœæ]/i.test(prenom.normalize('NFD')) ? `d’${prenom}` : `de ${prenom}`);
