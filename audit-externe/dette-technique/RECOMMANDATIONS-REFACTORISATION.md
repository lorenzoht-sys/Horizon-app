# Recommandations de refactorisation : Horizon

**Mode recommandation uniquement.** Aucun fichier du dépôt n'a été modifié. Les extraits « avant »
sont copiés du code au 2026-12-09, parfois abrégés (`…`). Les extraits « après » sont des
**propositions** : elles n'ont été ni compilées ni testées, puisque `node_modules` est absent.
Les identifiants entre crochets (C3, A3…) renvoient à `RAPPORT-DETTE-TECHNIQUE.md`.

Principes retenus, dans l'esprit du projet :
- **Pas de sur-ingénierie** : on extrait des fonctions pures et des hooks testables, sans
  inventer de couche de « services » ni d'injection de dépendances.
- **Comportement constant** : chaque refactorisation garde exactement les mêmes toasts, les
  mêmes requêtes et le même rendu. Les exceptions sont signalées dans le paragraphe
  **Visible sur desktop**.
- **Respect des couches** de `docs/ARCHITECTURE.md` : aucune requête dans `pages/` ni dans
  `components/`.
- Une PR par cible, `refactor(<scope>): …`, avec les tests unitaires de la fonction extraite
  **avant** le remplacement des copies.

## Synthèse des cibles

| # | Cible | Lignes | Problème principal | Gravité | Effort |
| --- | --- | --- | --- | --- | --- |
| 1 | `hooks/useAgenda.ts`, `hooks/useParticipants.ts` | 231 + 231 | lecture complète sans pagination (troncature à 1 000), sur-collecte | **Critique** | 16 h |
| 2 | `AgendaV2Page.tsx` + `mobile/ecrans/EcranAgenda.tsx` | 1 029 + 704 | environ 110 lignes d'actions en série copiées à l'identique | Haute | 6 h |
| 3 | `AssistantPage.tsx` + 7 autres appelants de `/api/claude` | 883 | 8 `fetch` écrits à la main, 3 gestions d'erreur | Haute | 6 h |
| 4 | `ContratsTab.tsx` | 881 | 4 `fetch` dans un composant, flux presque jumeaux, « aujourd'hui » calculé en UTC | **Critique** (date) / Haute | 6 h |
| 5 | `ParticipantProfile.tsx` | 1 506 | composant de 1 393 lignes, bug de regex, duplication avec `ProgrammePage` | Haute | 24 h |
| 6 | `ParticipantForm.tsx` | 1 381 | composant de 1 190 lignes, 17 `useState`, JSX d'environ 980 lignes | Moyenne | 16 h |
| 7 | `StatsPage.tsx` | 1 371 | environ 400 lignes de code mort, 25 sous-composants dans un seul fichier | Moyenne | 6 h |
| 8 | `ProgrammeWizard.tsx` | 1 032 | 5 composants et un design system inline dans un seul fichier | Moyenne | 10 h |
| 9 | `lib/mappers.ts` + `lib/supabase.ts` | 706 + ~110 | client non typé, 27 conversions à la main sur `row: any` | Haute | 24 h |
| 10 | `api/patient/activite.ts` | 362 | 5 actions en `if` successifs dans un seul handler, `req/res: any` | Moyenne | 8 h |

---

## 1. `useAgenda` et `useParticipants` : lecture bornée et ciblée [A3, A4] (critique)

### Analyse

- `src/hooks/useAgenda.ts:39-42` lit **toutes** les séances, par ordre croissant. Avec
  `max_rows = 1000` (`supabase/config.toml:18`), au-delà de 1 000 lignes PostgREST ne renvoie
  que les 1 000 plus **anciennes** : les séances futures disparaissent sans erreur.
- `useAgenda` appelle `useParticipants()` (l. 35), qui lit tous les bénéficiaires **avec tous
  leurs bilans et programmes** (`useParticipants.ts:40`). Chaque écran qui monte `useAgenda`
  paie donc les deux lectures.
- `useParticipants()` est monté 30 fois et `useAgenda()` 12 fois, sans aucun partage entre
  écrans.

### Avant (`src/hooks/useAgenda.ts:37-50`)

```ts
useEffect(() => {
  let cancelled = false;
  supabase
    .from('seances')
    .select('*')
    .order('date', { ascending: true })
    .then(({ data, error }) => {
      if (cancelled) return;
      if (error) { console.error('Erreur chargement séances:', error); setSeancesChargees(true); return; }
      setSeances((data ?? []).map(dbToSeance));
      setSeancesChargees(true);
    });
  return () => { cancelled = true; };
}, []);
```

### Après : étape 1, détection immédiate sans changement fonctionnel (1 à 2 h)

```ts
// src/lib/acces/lecturePlafonnee.ts (nouveau)
// PostgREST tronque silencieusement à max_rows (1000) : on demande le compte exact
// pour SAVOIR quand cela arrive, au lieu d'afficher une liste incomplète sans le dire.
export const PLAFOND_POSTGREST = 1000;

export function signalerSiTronque(table: string, lues: number, total: number | null): void {
  if (total != null && total > lues) {
    // Aucun contenu de ligne : seulement des compteurs (règle « pas de données de santé dans Sentry »).
    Sentry.captureMessage(`Lecture tronquée : ${table} ${lues}/${total}`, 'warning');
  }
}

// src/hooks/useAgenda.ts
const { data, error, count } = await supabase
  .from('seances')
  .select('*', { count: 'exact' })
  .order('date', { ascending: true });
signalerSiTronque('seances', data?.length ?? 0, count);
```

### Après : étape 2, lecture par fenêtre de dates (8 h)

```ts
// src/lib/acces/seances.ts (nouveau)
export async function lireSeancesEntre(debut: string, fin: string): Promise<Seance[]> {
  const { data, error } = await supabase
    .from('seances')
    .select('*')
    .gte('date', debut)
    .lte('date', fin)
    .order('date', { ascending: true });
  if (error) throw error;
  return (data ?? []).map(dbToSeance);
}

// src/hooks/useAgenda.ts
export function useAgenda(fenetre: { debut: string; fin: string } = fenetreParDefaut()) {
  // fenetreParDefaut() : de J-90 à J+365, en date civile Paris (voir lib/dates.ts, cible 4).
  …
  useEffect(() => {
    let annule = false;
    lireSeancesEntre(fenetre.debut, fenetre.fin)
      .then(s => { if (!annule) setSeances(s); })
      .catch(err => console.error('Erreur chargement séances:', err))
      .finally(() => { if (!annule) setSeancesChargees(true); });
    return () => { annule = true; };
  }, [fenetre.debut, fenetre.fin]);
```

### Après : étape 3, un bénéficiaire lu par identifiant (6 h)

```ts
// src/hooks/useParticipant.ts (nouveau) : la fiche n'a besoin que d'UNE personne.
export function useParticipant(id: string) {
  const [participant, setParticipant] = useState<Participant | null>(null);
  …
  supabase.from('participants')
    .select('*, bilans(*), programmes(*)')
    .eq('id', id)
    .maybeSingle()
  …
}
```

`useAgenda` ne doit plus appeler `useParticipants()` en interne. Si les coordonnées sont
nécessaires, on les passe en paramètre, ou on lit `participants(id, prenom, nom, coordonnees_*)`
sans les bilans.

**Tests.** Il faut un test Vitest de `signalerSiTronque` et un test de `lireSeancesEntre` avec
un faux client qui vérifie `gte`/`lte`. Les e2e `18-agenda-desktop` et `mobile/30-agenda-mobile`
servent de non-régression.

**Visible sur desktop.** L'étape 1 ne change rien. Les étapes 2 et 3 changent le temps de
chargement, et l'agenda peut afficher des séances qui étaient jusque-là tronquées. La fenêtre de
dates doit couvrir les usages existants (statistiques sur 12 mois, liste « Passées » du mobile) :
**l'étape 2 est donc à valider avec l'utilisateur**.

---

## 2. Agenda desktop et mobile : un hook d'actions partagé [C3]

### Analyse

`AgendaV2Page.tsx:282-585` et `EcranAgenda.tsx:299-406` contiennent les **mêmes** fonctions
`toastConflitSerie`, `handleEnregistrerSeance`, `handleRestaurerSeance`,
`handleSupprimerSeance` et `handleReporterSeance`, aux commentaires près. Le commentaire mobile
assure qu'il n'y a « aucune divergence de comportement » : la parité ne tient qu'à la
discipline. C'est une violation de DRY sur un chemin qui a déjà causé un incident (annulation
en série du 07/07/2026).

### Avant (même code dans les deux fichiers)

```tsx
async function handleSupprimerSeance(seance: Seance) {
  const futures = calculerFutures(seances, seance);
  if (futures.length <= 1) {
    await executerOperations([planSupprimerUnique(seance)], modifierSeance, supprimerSeance);
    toast.success('Séance supprimée');
    return;
  }
  setChoixSerie({
    titre: 'Supprimer la séance',
    futures,
    seanceRefId: seance.id,
    optionsDisponibles: optionsPorteePourAction({ type: 'supprimer' }),
    onUnique: async () => { … },
    onSerie: async () => { … },
    onSelection: async (ids) => { … },
  });
}
// + handleEnregistrerSeance (≈ 35 l.), handleRestaurerSeance, handleReporterSeance, toastConflitSerie
```

### Après

```ts
// src/hooks/useActionsSerieSeances.ts (nouveau)
import { toast } from 'sonner';
import {
  calculerFutures, planEditerUnique, planEditerSerie, planSupprimerUnique, planSupprimerSerie,
  planActionSurSelection, avecInfosDeLaReference, executerOperations, optionsPorteePourAction,
  type MiseAJourSeance,
} from '../lib/planificationManuelle';
import { formatDate, type ChoixSerie } from '../lib/agendaCommun';
import type { Participant, Seance } from '../types';

interface Dependances {
  seances: Seance[];
  participantMap: Map<string, Participant>;
  modifierSeance: (id: string, maj: Partial<Seance>) => Promise<boolean>;
  supprimerSeance: (id: string) => Promise<boolean>;
  creerSeance: (s: Omit<Seance, 'id'>) => Promise<unknown>;
  setChoixSerie: (c: ChoixSerie | null) => void;
}

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`;

/** Actions « cette séance / toute la série / sélection », communes à l'agenda desktop et mobile.
 *  Une seule implémentation : la parité desktop/mobile n'est plus une affaire de discipline. */
export function useActionsSerieSeances(d: Dependances) {
  const executer = (ops: Parameters<typeof executerOperations>[0]) =>
    executerOperations(ops, d.modifierSeance, d.supprimerSeance);

  function toastConflitSerie(conflits: { date: string; occupePar: string }[]) {
    const detail = conflits
      .map(c => `${formatDate(c.date)} (occupé par ${d.participantMap.get(c.occupePar)?.prenom ?? 'une autre séance'})`)
      .join(', ');
    toast.error(`Action annulée — conflit sur ${pluriel(conflits.length, 'semaine')} : ${detail}`);
  }

  async function supprimer(seance: Seance) {
    const futures = calculerFutures(d.seances, seance);
    const unique = async () => { await executer([planSupprimerUnique(seance)]); toast.success('Séance supprimée'); };
    if (futures.length <= 1) return unique();
    d.setChoixSerie({
      titre: 'Supprimer la séance', futures, seanceRefId: seance.id,
      optionsDisponibles: optionsPorteePourAction({ type: 'supprimer' }),
      onUnique: unique,
      onSerie: async () => toast.success(`${await executer(planSupprimerSerie(futures))} séances supprimées`),
      onSelection: async ids => {
        const plan = planActionSurSelection(d.seances, ids, { type: 'supprimer' });
        if (!plan.ok) return toastConflitSerie(plan.conflits);
        toast.success(`${pluriel(await executer(plan.operations), 'séance')} supprimée(s)`);
      },
    });
  }

  // enregistrer(), restaurer(), reporter() : même déplacement, corps inchangés.
  return { supprimer, enregistrer, restaurer, reporter };
}
```

```tsx
// AgendaV2Page.tsx et EcranAgenda.tsx, côté appelant
const actions = useActionsSerieSeances({ seances, participantMap, modifierSeance, supprimerSeance, creerSeance, setChoixSerie });
…
<ModalEditSeance onSupprimer={actions.supprimer} onEnregistrer={actions.enregistrer} … />
```

**Attention.** Il faut garder **exactement** les libellés des toasts : « 2 séances supprimées »
au singulier comme au pluriel, que l'e2e lit. La fonction `pluriel` ci-dessus est à ajuster au
texte réel de chaque toast.

**Gain.** Environ 110 lignes en moins par fichier, et une logique testable sans rendu (le hook
s'appuie sur des fonctions pures déjà testées dans `planificationManuelle.test.ts`).

**Tests.** Un test de hook avec `@testing-library/react` (`renderHook`) qui vérifie que
`setChoixSerie` est appelé quand il y a plus d'une séance future, et que `optionsDisponibles`
exclut « série » pour une annulation (incident du 07/07/2026).

**Visible sur desktop.** Non, si les libellés sont conservés.

---

## 3. Appels à l'IA : un seul client `appelerIA()` [C5, A10, C12]

### Analyse

Il y a huit appels `fetch('/api/claude')` (`AssistantPage.tsx:380`, `EcranAssistant.tsx:65`,
`ComparaisonPage.tsx:256`, `GenererCompteRenduModal.tsx:83`, `genererInterpretation.ts:118`,
`reformulerMessageBeneficiaire.ts:22`, `genererProgrammeIA.ts:142` et `:335`).
`AssistantPage` a déjà son propre `callClaudeAPI`, avec le commentaire « un appelant qui
oublierait `res.ok` afficherait silencieusement une réponse vide ». `EcranAssistant` est
précisément dans ce cas : il ne vérifie pas `res.ok`. Les identifiants de modèle sont envoyés
depuis le front. `AssistantPage.tsx:392` garde en commentaire un `console.log` du prompt.

### Avant (`EcranAssistant.tsx:65-73`)

```ts
const res = await fetch('/api/claude', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...(await getAuthHeader()) },
  body: JSON.stringify({ prompt }),
});
const data = await res.json();
const brut: string | undefined = data.text;
const responseText: string = brut != null ? reinsererIdentite(brut, identite) : (data.error ? `Erreur : ${data.error}` : 'Pas de réponse.');
```

### Avant (`genererProgrammeIA.ts:335-338`)

```ts
const response = await fetch('/api/claude', {
  …
  body: JSON.stringify({ prompt, model: 'claude-sonnet-4-6' }),
```

### Après

```ts
// src/lib/acces/ia.ts (nouveau) : SEUL point de sortie vers /api/claude.
import { getAuthHeader } from '../supabase';

/** Usage métier plutôt qu'identifiant de modèle : le choix du modèle reste côté serveur (api/claude.ts). */
export type UsageIA = 'rapide' | 'programme';

export class ErreurIA extends Error {
  constructor(message: string, readonly statut: number) { super(message); }
}

/** `prompt` doit déjà être pseudonymisé (voir utils/pseudonymiserIA.ts) : le type de marque
 *  ci-dessous rend l'oubli visible à la compilation. */
export type PromptPseudonymise = string & { readonly __pseudonymise: true };

export async function appelerIA(prompt: PromptPseudonymise, usage: UsageIA = 'rapide'): Promise<string> {
  const res = await fetch('/api/claude', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(await getAuthHeader()) },
    body: JSON.stringify({ prompt, usage }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ErreurIA(data?.error ?? `Erreur ${res.status}`, res.status);
  return data?.text ?? '';
}
```

```ts
// api/claude.ts : le serveur traduit l'usage en modèle (une seule table à maintenir).
const MODELE_PAR_USAGE = { rapide: 'claude-haiku-4-5-20251001', programme: 'claude-sonnet-4-6' } as const;
const modele = MODELE_PAR_USAGE[(body.usage as keyof typeof MODELE_PAR_USAGE)] ?? MODELE_PAR_USAGE.rapide;
// Transition : accepter encore `body.model` s'il est dans ALLOWED_MODELS, le temps de migrer les appelants.
```

```ts
// EcranAssistant.tsx, côté appelant
try {
  const brut = await appelerIA(prompt);
  setMessages(prev => [...prev, { role: 'assistant', content: reinsererIdentite(brut, identite), contenuIA: brut }]);
} catch (err) {
  setMessages(prev => [...prev, { role: 'assistant', content: `Erreur : ${err instanceof Error ? err.message : String(err)}` }]);
}
```

Les fonctions de `pseudonymiserIA.ts` (`masquerIdentiteConnue`, les `build*Prompt`) renvoient
`PromptPseudonymise` : un prompt construit à la main ne compile plus.

**Garde-fou.** Une règle ESLint `no-restricted-syntax` sur `fetch('/api/claude'` hors de
`src/lib/acces/ia.ts`, et l'extension de `couches.test.ts`. Le test existant
`pseudonymiserIA.appelants.test.ts` reste valide, puisqu'il simule `fetch`.

**Visible sur desktop.** Non. Sur mobile, une erreur HTTP s'affiche désormais avec son vrai
message au lieu de « Pas de réponse. ».

---

## 4. `ContratsTab.tsx` : sortir les appels réseau, unifier les flux, corriger la date [C6, A5]

### Analyse

- **Date du jour en UTC** : `const today = new Date().toISOString().split('T')[0];` (l. 229).
  Cette valeur est envoyée comme `dateMin` à `/api/seances/supprimer-planifiees`, qui supprime
  les séances `planifiee` dont la date est **supérieure ou égale** à `dateMin`
  (`api/seances/supprimer-planifiees.ts:60`). Entre minuit et 1 h à Paris (2 h l'été),
  `today` vaut **la veille** : terminer ou supprimer un contrat dans ce créneau supprime aussi
  les séances de la veille restées « planifiées » (non validées). **Risque de perte de données,
  à corriger en priorité.**
- Quatre `fetch('/api/seances/supprimer-planifiees')` dans un **composant** (l. 336, 381, 427,
  488), alors que la règle de couches l'interdit (le test ne détecte que `.from` et `.rpc`).
- `handleTerminerAvecSeances` et `handleSupprimerAvecSeances` sont presque identiques. Ils
  divergent déjà : seul le premier appelle `retirerPlanifieesLocales`, et seul le premier
  transmet `raison`.
- Le filtre « séances futures du contrat » est écrit deux fois (l. 412, 472).

### Avant (`ContratsTab.tsx:483-510`, abrégé)

```tsx
async function handleSupprimerAvecSeances() {
  if (!confirmSuppr) return;
  setSupprimant(true);
  try {
    const authHeader = await getAuthHeader();
    const r = await fetch('/api/seances/supprimer-planifiees', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeader },
      body: JSON.stringify({ contratIds: [confirmSuppr.contratId], dateMin: today }),
    });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(body.error ?? 'Erreur suppression séances');
    supprimerContrat(confirmSuppr.contratId);
    if ((body.supprimees ?? -1) === 0) toast.warning('Contrat supprimé mais aucune séance …');
    else toast.success('Contrat et séances futures supprimés');
    setConfirmSuppr(null);
  } catch (err) { … } finally { setSupprimant(false); }
}
```

### Après

```ts
// src/lib/dates.ts (nouveau, réutilise l'implémentation testée de lib/tarifsContrats.ts)
export { dateCivileParis as aujourdhuiParis } from './tarifsContrats';
```

```ts
// src/lib/acces/seances.ts
export async function supprimerSeancesPlanifiees(params: {
  contratIds: string[]; dateMin: string; raison?: 'fin_de_contrat'; participantId?: string;
}): Promise<{ supprimees: number | null }> {
  const r = await fetch('/api/seances/supprimer-planifiees', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(await getAuthHeader()) },
    body: JSON.stringify(params),
  });
  const corps = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(corps.error ?? 'Erreur suppression séances');
  return { supprimees: typeof corps.supprimees === 'number' ? corps.supprimees : null };
}
```

```tsx
// ContratsTab.tsx
const today = aujourdhuiParis();
const seancesFuturesDe = (contratId: string) =>
  seances.filter(s => s.contratId === contratId && s.statut === 'planifiee' && s.date >= today);

/** Retire les séances futures d'un contrat puis applique `cloturer` (terminer ou supprimer). */
async function retirerSeancesPuis(
  contratId: string,
  cloturer: () => Promise<boolean | void>,
  messages: { ok: string; aucune: string },
  raison?: 'fin_de_contrat',
) {
  const { supprimees } = await supprimerSeancesPlanifiees({ contratIds: [contratId], dateMin: today, raison, participantId });
  retirerPlanifieesLocales([contratId], today);  // désormais aussi pour la suppression
  if ((await cloturer()) === false) return;
  if (supprimees === 0) toast.warning(messages.aucune); else toast.success(messages.ok);
}
```

Les deux gestionnaires se réduisent alors à l'ouverture de la confirmation, à l'appel de
`retirerSeancesPuis` dans un `try/finally`, et à leurs libellés propres.

**À valider.** Le passage de `today` à l'heure de Paris et l'appel de `retirerPlanifieesLocales`
lors d'une suppression sont deux **corrections de comportement**. Il faut les sortir dans une
PR `fix(contrats)` distincte du pur refactor.

**Visible sur desktop.** Oui, mais seulement entre minuit et 1-2 h : les séances de la veille ne
sont plus supprimées. Après une suppression avec séances, l'agenda local se met à jour sans
rechargement.

---

## 5. `ParticipantProfile.tsx` : 1 506 lignes, composant de 1 393 lignes [C1, C2, C4, C8]

### Analyse

- Un seul composant porte 20 `useState`, 4 `useEffect`, 9 hooks de domaine, 12 gestionnaires et
  environ 1 000 lignes de JSX (à partir de la l. 506). Il mélange plusieurs responsabilités :
  l'en-tête et le menu d'actions, le programme et l'IA en mobile, les exports (JSON, dossier PDF,
  programme PDF), le géocodage, l'espace patient et les onglets.
- **Bug** (l. 285) : `nomProgramme.toLowerCase().replace(/s+/g, '-')`.
- La construction du payload du wizard (l. 332-370) et celle du programme IA (l. 376-404) sont
  **copiées** de `ProgrammePage.tsx` (l. 520-556 et 465-490).
- `formatDate`, `avatarColor`, `AVATAR_COLORS` (une palette différente de celle des 4 autres
  copies) et les libellés Borg sont définis localement.
- `handleGeocode` (l. 481-485) simule une fin de chargement par un `setTimeout(4000)` au lieu
  d'attendre la vraie promesse.

### Avant (l. 277-286 et 332-366)

```tsx
`programme-${participant.prenom.toLowerCase()}-${nomProgramme.toLowerCase().replace(/s+/g, '-')}.pdf`,
…
async function handleSaveWizardCreation() {
  const objectifSeancesAutonomes = wizardDataCreation.objectifSeancesAutonomes.trim()
    ? Number(wizardDataCreation.objectifSeancesAutonomes) : undefined;
  const payload = {
    nom: wizardDataCreation.nom,
    …
    seances: wizardDataCreation.seances.map(s => ({
      tempId: s.tempId, nom: s.nom,
      exercices: s.exercices.map(ex => ({
        nom: ex.nom,
        categorie: ex.categorie || undefined,
        …
        series: ex.mode !== 'total' ? ex.series : undefined,
        repetitions: ex.mode === 'reps' ? ex.repetitions : undefined,
        dureeSecondes: (ex.mode === 'duree' || ex.mode === 'total') ? ex.dureeSecondes : undefined,
        …
```

### Après : étape 1, fonctions pures partagées (3 h)

```ts
// src/lib/programmeWizard.ts (nouveau, avec programmeWizard.test.ts)
import type { WizardData, FormExercice } from '../components/programme/ProgrammeWizard';

export function exerciceVersPayload(ex: FormExercice) {
  return {
    nom: ex.nom,
    categorie: ex.categorie || undefined,
    description: ex.description || undefined,
    conseilSecurite: ex.conseilSecurite || undefined,
    series: ex.mode !== 'total' ? ex.series : undefined,
    repetitions: ex.mode === 'reps' ? ex.repetitions : undefined,
    dureeSecondes: ex.mode === 'duree' || ex.mode === 'total' ? ex.dureeSecondes : undefined,
    exerciceId: ex.exerciceId || undefined,
    niveau: ex.niveau || undefined,
  };
}

export function wizardVersPayload(w: WizardData) {
  const objectif = Number(w.objectifSeancesAutonomes.trim());
  return {
    nom: w.nom,
    objectif: w.objectif || undefined,
    objectifSeancesAutonomes: objectif > 0 ? objectif : undefined,   // Number('') === 0 → undefined
    messageMotivation: w.messageMotivation || undefined,
    type: w.type,
    seances: w.seances.map(s => ({ tempId: s.tempId, nom: s.nom, exercices: s.exercices.map(exerciceVersPayload) })),
    planning: w.planning,
  };
}

/** Nom de fichier sûr : espaces → tirets (corrige /s+/g, qui remplaçait les « s »). */
export const slugFichier = (texte: string) => texte.toLowerCase().trim().replace(/\s+/g, '-');
```

```tsx
// ParticipantProfile.tsx et ProgrammePage.tsx
const payload = wizardVersPayload(wizardDataCreation);
…
`programme-${slugFichier(participant.prenom)}-${slugFichier(nomProgramme)}.pdf`
```

Il faut faire de même pour `construireProgrammeIA(participant, configIA, questionsIA,
reponsesIA, …)` dans `src/lib/programmeIA.ts`.

### Après : étape 2, découpage par responsabilité (≈ 20 h), sur le modèle `fiche-beneficiaire/` déjà en place

```
src/pages/fiche-beneficiaire/
  EnTeteFiche.tsx            avatar, identité, profils handicap, menu d'actions (MENU_ACTIONS)
  useActionsFiche.ts         handleAction, archiver/désarchiver, exports JSON et dossier, espace patient
  CarteProgramme.tsx         programme actif + PDF + wizard et IA mobiles
  useProgrammeMobile.ts      handleSaveWizardCreation, construireProgrammeIA, handleValiderEtCreerIA
  ModalesFiche.tsx           confirmations (suppression, archivage, programme)
  libelles.ts                BORG_LABEL, BIEN_ETRE_LABEL, METHODE_LABEL (ou lib/libellesRessenti.ts)
```

```tsx
// ParticipantProfile.tsx, après : orchestration seule (cible < 250 lignes)
export default function ParticipantProfile() {
  const { id = '' } = useParams<{ id: string }>();
  const fiche = useDonneesFiche(id);          // regroupe les hooks de domaine (cf. cible 1, useParticipant)
  const actions = useActionsFiche(fiche);
  if (!fiche.participant) return <EtatChargementFiche chargement={fiche.chargement} />;
  return (
    <PageWrapper>
      <EnTeteFiche participant={fiche.participant} actions={actions} />
      <CarteStats … />
      <CarteProgramme fiche={fiche} />
      <TabsSection … />
      <ModalesFiche fiche={fiche} actions={actions} />
    </PageWrapper>
  );
}
```

`handleGeocode` doit attendre la promesse renvoyée par `geocodeParticipant` (à faire renvoyer
par `useParticipants.runGeocode`) au lieu du `setTimeout(4000)`.

**Visible sur desktop.** Oui pour le nom du fichier PDF (C1). Oui pour la couleur de l'avatar
si l'on unifie les palettes (C8). Le reste ne change rien. Le bouton de géocodage se réactive
à la fin réelle de l'opération et non plus après 4 s : c'est un changement mineur, à signaler.

---

## 6. `ParticipantForm.tsx` : 1 381 lignes, 17 `useState` [C2]

### Analyse

- Le composant (l. 181-1371) gère son état dans 17 `useState` indépendants (`form`,
  `anamnese`, `profilActivite`, `rgpd`, `droitImage`…), tous initialisés depuis `seed` avec des
  `?? ''` répétés (l. 268-289). Trois `useState` ne servent jamais leur setter (`tags`,
  `testsActifs`, `pathologieBrouillon`) : ce sont des constantes déguisées.
- Le JSX fait environ 980 lignes, découpé par des commentaires `{/* ── SECTION ── */}`
  (l. 527 à 1323) : chaque commentaire est un composant en attente.
- La validation de l'IBAN (`validerIBAN`, `formatIBAN`, l. 77-92) est un utilitaire pur, sans
  test, logé dans un composant. `lib/profilFacturation.ts` manipule aussi des IBAN.
- `handleSubmit` et `submit()` (`useImperativeHandle`) dupliquent les validations
  (date, organisation, RGPD).

### Avant (l. 268-289, extrait)

```tsx
const [form, setForm] = useState({
  nom:               seed.nom               ?? '',
  prenom:            seed.prenom            ?? '',
  dateNaissance:     seed.dateNaissance     ?? '',
  …
  iban:                 seed.iban              ?? '',
  bic:                  seed.bic               ?? '',
  allergies:            seed.allergies         ?? '',
});
const [tags] = useState<TagPatient[]>(seed.tags ?? []);
const [testsActifs] = useState<TestKey[]>(seed.testsActifs ?? []);
```

### Après

```ts
// src/lib/formulaireBeneficiaire.ts (le fichier existe déjà et est testé) : on y ajoute
export function etatInitialFormulaire(seed: Partial<Participant>): EtatFormulaire { … }   // remplace les 17 initialisations
export function validerFormulaire(e: EtatFormulaire, enModification: boolean): ErreurFormulaire | null {
  // une seule implémentation pour handleSubmit ET submit()
}
export function versPayloadParticipant(e: EtatFormulaire): Omit<Participant, 'id' | 'bilans'> { … }  // ex-buildPayload

// src/lib/iban.ts (nouveau, avec iban.test.ts) : validerIBAN, formaterIBAN
```

```tsx
// ParticipantForm.tsx
const [etat, dispatch] = useReducer(reducteurFormulaire, seed, etatInitialFormulaire);
const constantes = useMemo(() => ({ tags: seed.tags ?? [], testsActifs: seed.testsActifs ?? [] }), []);

return (
  <form onSubmit={handleSubmit}>
    {afficher(1) && <SectionIdentite etat={etat} dispatch={dispatch} … />}
    {afficher(1) && <SectionCoordonnees … />}
    {afficher(2) && <SectionServicePersonne … />}
    {afficher(3) && <SectionEtatSante … />}       {/* état général, traitements, antécédents, chutes */}
    {afficher(4) && <SectionAutonomieModeVie … />}
    {afficher(5) && <SectionConsentements … />}   {/* RGPD + droit à l'image */}
  </form>
);
```

Les sous-composants vont dans `components/participant/formulaire/`, dossier qui existe déjà
(`ChutesForm`, `ContactsSanteForm`…).

**Tests.** `iban.test.ts` (IBAN FR valide, clé fausse, longueur), `etatInitialFormulaire`
(brouillon fusionné, `consentementDate` jamais posée par défaut, régression des « 7 fiches »
citée l. 255-258) et `validerFormulaire`.

**Visible sur desktop.** Non.

---

## 7. `StatsPage.tsx` : 1 371 lignes, dont environ 400 mortes [C7, D1]

### Analyse

- `exportFacturePDF` (l. 111-185) et `SectionFactures` (l. 187-487) ne sont montés que si
  `EBAUCHE_FACTURATION_VISIBLE`, constante figée à `false` depuis le 2026-10-05. C'est la seule
  raison d'être de `jspdf` dans cette page. Le même schéma se retrouve dans
  `StructureDetail.tsx:111-132` et `:199-270`, où `useFactures()` (l. 40) reste monté et lit
  la table pour rien.
- Le fichier contient environ 25 composants de présentation (`Carte`, `Legende`, `Tendance`,
  `ChiffreCle`, `Mini`, `JaugeObjectif`, `GraphiqueCA`…) et 9 constantes de couleur hex
  (l. 52-60) qui doublonnent la palette Tailwind.

### Avant (l. 1249-1260)

```tsx
{/* Ancienne ébauche masquée le 2026-10-05 (voir lib/featuresFacturation.ts). … */}
{EBAUCHE_FACTURATION_VISIBLE && (
  <SectionFactures participants={participants} seances={seances} contrats={contrats} contratActif={contratActifDeParticipant} />
)}
```

### Après

1. **Suppression** (PR `chore(facturation)`, environ 4 h) : retirer `exportFacturePDF`,
   `SectionFactures`, le bloc équivalent de `StructureDetail`, `useFactures.ts`,
   `featuresFacturation.ts` et son test, ainsi que les imports `jspdf`/`cleanTextPdf` devenus
   inutiles. Garder la **table** `factures_suivi` : sa suppression est un changement de schéma, à
   faire après la bascule HDS par migration, avec accord. L'historique reste dans git.
2. **Découpage** :

```
src/pages/statistiques/
  composants.tsx        Carte, Legende, Tendance, ChiffreCle, Mini, TitreSection, JaugeObjectif
  SectionCA.tsx         GraphiqueCA, SectionSourcesCA, FormulaireObjectifs
  SectionActivite.tsx   GraphiqueTemps, SectionAnnulations, SectionAssiduite, TableauStructures
  SectionAFaire.tsx     GroupeAFaire, SectionAFaire, BandeauDuMois
  couleurs.ts           → à terme tailwind.config.js (theme.extend.colors)
src/pages/StatsPage.tsx  composant principal (≈ 340 l.) + assemblage
```

Les calculs (`premierJourMois`, `moisPrecedent`, `nomMoisAnnee`…) vont dans
`lib/statistiques.ts`, qui existe et est testé.

**Visible sur desktop.** Non : l'ébauche est déjà masquée, et le découpage ne change pas le
rendu.

---

## 8. `ProgrammeWizard.tsx` : 1 032 lignes, 5 composants et un design system inline [C2, C10]

### Analyse

- Un seul fichier contient les types (`FormExercice`, `WizardData`, `EMPTY_WIZARD`), des
  fabriques (`newExercice`, `defaultsFromLibrary`, `defaultNiveauForPatient`), des **styles
  exportés** (`inputStyle`, `labelStyle`, `btnPrimary`, `btnSecondary`, `NIVEAU_STYLE`,
  l. 159-247, réutilisés ailleurs), `ExerciceForm` (152 l.), `ExercicePickerModal` (224 l.),
  `Step1` à `Step4` et la modale.
- `ProgrammePage.tsx:341` définit un second sélecteur, `PickerExerciceLibreModal`, aux
  fonctions voisines.
- 97 `style={{…}}` dans un front par ailleurs en Tailwind.

### Avant (l. 159-190, extrait)

```tsx
export const inputStyle: CSSProperties = {
  width: '100%', padding: '10px 12px', border: '1px solid #E5E7EB', borderRadius: 10, …
};
export const btnPrimary: CSSProperties = { … background: '#2BB89A', color: 'white', … };
```

### Après

```
src/components/programme/wizard/
  types.ts                   FormExercice, FormSeance, WizardData, EMPTY_WIZARD, JOUR_COURT
  fabriques.ts (+ .test.ts)  newExercice, newSeance, defaultsFromLibrary, defaultNiveauForPatient
  ExerciceForm.tsx
  ExercicePickerModal.tsx    à généraliser pour remplacer PickerExerciceLibreModal (ProgrammePage)
  EtapeInformations.tsx, EtapeSeances.tsx, EtapePlanning.tsx, EtapeRecapitulatif.tsx
  ProgrammeWizardModal.tsx   orchestration des étapes
src/components/ui/champs.ts  classes Tailwind partagées (remplace inputStyle/btnPrimary)
```

```ts
// src/components/ui/champs.ts : mêmes valeurs, exprimées en classes
export const classeChamp = 'w-full px-3 py-2.5 border border-gray-200 rounded-[10px] text-sm focus:outline-none focus:border-primary';
export const classeBoutonPrincipal = 'px-4 py-2.5 rounded-[10px] bg-primary text-white text-sm font-semibold disabled:opacity-50';
```

Un `ProgrammeWizard.tsx` qui **ré-exporte** les nouveaux modules
(`export * from './wizard/types'`) permet de migrer les importateurs sans tout casser d'un coup.

**Visible sur desktop.** Non, si les valeurs de style sont reprises à l'identique. Le passage aux
classes Tailwind peut décaler un pixel ou une couleur (`#2BB89A` contre `primary`) : à vérifier
à l'œil sur les e2e 05, 15 et 16.

---

## 9. `mappers.ts` et `supabase.ts` : typer la frontière avec la base [A2, C9]

### Analyse

`createClient(SUPABASE_URL, SUPABASE_ANON_KEY)` (`supabase.ts:101`) n'est pas typé :
`.from('seances').select('*')` renvoie `any[]`. Les 27 conversions de `mappers.ts` prennent des
`row: any` (15 `any`). Une colonne renommée ou supprimée par migration (C7, lots de nettoyage de
la base) ne casse donc aucune compilation, et `dbToSeance` lirait `undefined` sans prévenir.

### Avant

```ts
export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

export function dbToSeance(row: any): Seance {
  return {
    id: row.id,
    participantId: row.participant_id,
    contratId: row.contrat_id ?? undefined,
    …
    absenceSignaleeLe: row.absence_signalee_par_patient_le ?? undefined,
```

### Après

```ts
// src/types/database.ts : GÉNÉRÉ (supabase gen types typescript --project-id <staging>), jamais édité.
// Script npm : "types:db": "supabase gen types typescript --linked > src/types/database.ts"
// + une étape CI qui régénère depuis le schéma reconstruit (job repetition-cible) et échoue sur un diff.

// src/lib/supabase.ts
import type { Database, Tables, TablesInsert } from '../types/database';
export const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_ANON_KEY);
export type Ligne<T extends keyof Database['public']['Tables']> = Tables<T>;

// src/lib/mappers.ts
export function dbToSeance(row: Ligne<'seances'>): Seance {
  return {
    id: row.id,
    participantId: row.participant_id,
    contratId: row.contrat_id ?? undefined,
    …
  };
}

export function seanceToDb(s: Omit<Seance, 'id'> & { id?: string }): TablesInsert<'seances'> { … }
```

**Mise en œuvre.** Il faut une génération en **lecture seule** du schéma de staging, avec
l'accord de l'utilisateur, ou depuis la base reconstruite par la CI, ce qui ne demande aucun
accès distant. On migre ensuite table par table, en commençant par `seances`, `participants` et
`contrats`. La moitié des `any` disparaît mécaniquement. Ensuite, découper `types/index.ts`
(1 168 lignes) par domaine (`types/seances.ts`, `types/facturation.ts`…), avec un `index.ts`
qui ré-exporte.

**Visible sur desktop.** Non.

---

## 10. `api/patient/activite.ts` : dispatch par table, handlers typés [A6, C9]

### Analyse

Les cinq actions (`test-etalon`, `cours-presence`, `seance-absence`, `facture-pdf`,
`exercice-libre`) sont traitées en `if (type === …)` successifs dans un seul handler (l. 93-362).
La dernière branche (`exercice-libre`) est **implicite** : elle s'exécute quand aucun `if` n'a
répondu. Ajouter un sixième type demande d'insérer un `if` au bon endroit. Les signatures sont
`(req: any, res: any)`, comme dans 12 autres fichiers `api/`. Le multiplexage lui-même est
imposé par le plafond de 12 fonctions et doit rester.

### Avant (l. 50-94, structure)

```ts
export default withSentry(async function handler(req: any, res: any) {
  // auth, type, client, rate limit …
  if (type === 'test-etalon') { … return …; }
  if (type === 'cours-presence') { … return …; }
  if (type === 'seance-absence') { … return …; }
  if (type === 'facture-pdf') { … return …; }
  // exercice-libre (implicite)
  const { exerciceId, date, fait, note } = body;
  …
});
```

### Après

```ts
// api/_lib/http.ts (nouveau) : types minimaux communs à Vercel et à clevercloud/serveur/compatVercel.mjs
export interface RequeteApi { method?: string; headers: Record<string, string | string[] | undefined>; body?: unknown; query?: Record<string, string | string[]> }
export interface ReponseApi { status(code: number): ReponseApi; json(corps: unknown): void; setHeader(n: string, v: string): void }

// api/_lib/activitePatient/contexte.ts
export interface ContexteActivite {
  supabase: SupabaseClient; participantId: string; ip: string; corps: Record<string, unknown>; res: ReponseApi;
}

// api/_lib/activitePatient/testEtalon.ts, coursPresence.ts, seanceAbsence.ts, facturePdf.ts, exerciceLibre.ts
export async function traiterTestEtalon(ctx: ContexteActivite): Promise<void> { … } // corps de branche inchangé

// api/patient/activite.ts : reste UNE fonction Vercel (plafond de 12), mais sans if en cascade
const TRAITEMENTS = {
  'test-etalon': traiterTestEtalon,
  'exercice-libre': traiterExerciceLibre,
  'cours-presence': traiterCoursPresence,
  'seance-absence': traiterSeanceAbsence,
  'facture-pdf': traiterFacturePdf,
} as const satisfies Record<TypeActivite, (ctx: ContexteActivite) => Promise<void>>;

export default withSentry(async function handler(req: RequeteApi, res: ReponseApi) {
  const ctx = await preparerContexte(req, res);     // auth JWT, validation du type, client, rate limit (inchangés)
  if (!ctx) return;                                  // la réponse d'erreur a déjà été envoyée
  await TRAITEMENTS[ctx.type](ctx);
});
```

**Bénéfices.**
- `satisfies Record<TypeActivite, …>` fait échouer la compilation si un type est ajouté à
  `TYPES_VALIDES` sans traitement.
- Chaque traitement devient testable isolément, sur le modèle de
  `api/patient/_seance.test.ts`.
- Le jour où le plafond est levé (bascule HDS ou plan Pro), chaque fichier de
  `_lib/activitePatient/` devient une route **sans réécriture**.
- **Contrainte respectée** : `participant_id` vient toujours exclusivement du JWT, et
  `preparerContexte` garde l'ordre actuel (auth, type, rate limit compté avant la validation
  métier).

**Visible sur desktop.** Non (API de l'espace patient, contrat HTTP inchangé).

---

## Plan d'adoption

| Ordre | Cible | PR | Dépendances | Risque |
| --- | --- | --- | --- | --- |
| 1 | 4, partie date (`fix(contrats)`) | correction | aucune | faible, gain élevé |
| 2 | 1, étape 1 (détection de troncature) | `feat(agenda)` | aucune | nul |
| 3 | 5, étape 1 (`wizardVersPayload`, `slugFichier`) | `refactor(programme)` + `fix` C1 | aucune | faible |
| 4 | 7, suppression de l'ébauche | `chore(facturation)` | aucune | faible |
| 5 | 3 (`appelerIA`) | `refactor(ia)` | aucune | faible |
| 6 | 2 (`useActionsSerieSeances`) | `refactor(agenda)` | `@testing-library/react` recommandé | moyen (e2e 18, 30, 34) |
| 7 | 4, reste (`lib/acces/seances.ts`) | `refactor(contrats)` | 1 | faible |
| 8 | 9 (types générés) | `refactor(donnees)` | accord pour lire le schéma | moyen |
| 9 | 10 (dispatch `activite`) | `refactor(patient)` | aucune | moyen (e2e 32, 33) |
| 10 | 1, étapes 2-3 ; 5 étape 2 ; 6 ; 8 | plusieurs PR | 8, 9 | moyen à élevé |

## Métriques avant et après (cibles)

| Mesure | Avant | Après (cible) |
| --- | --- | --- |
| Plus gros composant | 1 393 l. (`ParticipantProfile`) | < 300 l. |
| Fichiers de plus de 800 l. dans `pages/` et `components/` | 8 | 0 |
| Copies des actions en série de l'agenda | 2 | 1 |
| Appels directs à `fetch('/api/claude')` | 8 | 1 |
| `fetch('/api/…')` dans `components/` et `pages/` | 9 | 0 |
| `any` dans `mappers.ts` | 15 | 0 |
| Branches implicites dans `activite.ts` | 1 (`exercice-libre`) | 0 |
| Lignes mortes derrière un drapeau `false` | ≈ 600 | 0 |
| « Aujourd'hui » en UTC dans `ContratsTab` (suppression de séances) | 1 | 0 |

## Liste de contrôle par PR

- [ ] Tests unitaires de la fonction ou du hook extrait, écrits **avant** le remplacement des
      copies.
- [ ] `npm run build`, `typecheck:api`, `test:unit:ci` et `lint:hooks` au vert.
- [ ] e2e de la zone touchée vert sur le **Preview de la PR** (pas sur le staging persistant, voir
      `e2e/README.md`).
- [ ] Aucun libellé de toast ni texte lu par l'e2e modifié sans mise à jour du test.
- [ ] Changement visible sur desktop annoncé dans une section dédiée de la description de PR.
- [ ] Aucun nom de bénéficiaire réel dans les tests, les fixtures ou la description.
