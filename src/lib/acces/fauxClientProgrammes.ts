// Faux client Supabase pour les tests de programmesV2.ts. Ce n'est pas un
// module de production : il n'est importé que par programmesV2.test.ts (il
// n'est pas nommé *.test.ts pour ne pas être pris pour une suite de tests).
//
// Depuis le lot Q-51 (2026-12-14), l'enregistrement d'un programme modifié est
// un seul appel à la fonction SQL enregistrer_programme : les règles métier
// (conservation des identifiants, refus de retirer un élément réalisé, verrous,
// transaction) sont dans la base et testées contre une vraie base locale
// (tests/db/programme-enregistrement.spec.ts). Ce faux client ne simule donc
// plus les tables : il enregistre les appels et renvoie la réponse demandée.
import type { ClientProgrammes, ErreurRpc, ReponseRpc } from './programmesV2';

export class FauxClientRpc implements ClientProgrammes {
  appels: Array<{ fonction: string; args: Record<string, unknown> }> = [];
  private reponse: ReponseRpc;

  constructor(erreur: ErreurRpc | null = null) {
    this.reponse = { data: null, error: erreur };
  }

  rpc(fonction: string, args: Record<string, unknown>): PromiseLike<ReponseRpc> {
    // Copie profonde : le test vérifie ce qui a été envoyé, pas un objet que
    // l'appelant pourrait modifier ensuite.
    this.appels.push({ fonction, args: JSON.parse(JSON.stringify(args)) as Record<string, unknown> });
    return Promise.resolve(this.reponse);
  }
}
