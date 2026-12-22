# Couche d'accès aux données

Règle (2026-11-11) : **aucune page ni aucun composant ne construit de requête**.
Les requêtes vivent ici, dans `src/hooks/` (un hook par domaine) ou dans les
modules métier de `src/lib/`. Le test `couches.test.ts` échoue si un
`.from('…')` ou un `.rpc('…')` réapparaît dans `src/pages/` ou
`src/components/`.

Pourquoi : changer de source de données (migration HDS, remplacement de
PostgREST par une API) se fait alors dans une couche connue, pas dans des
écrans.

Les fonctions de ce dossier renvoient la requête Supabase telle quelle
(`{ data, error }` une fois attendue) : extraites à l'identique des pages,
elles n'ajoutent ni logique ni transformation. L'appelant vérifie que
Supabase est configuré (`supabase` non nul) avant de les appeler.

## Périmètre : « mes données » se demandent, elles ne se déduisent pas

Règle (2026-12-22) : **une lecture en liste d'une table du dossier passe par `mesDonnees.ts`**, qui précise à
quel praticien elle appartient. Les règles d'accès (RLS) disent ce qu'on a le DROIT de voir ; ce n'est pas la
même question que ce qui est À MOI. Le test `perimetre.test.ts` échoue si une liste est lue sans périmètre.
