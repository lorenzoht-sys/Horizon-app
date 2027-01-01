// Double authentification activée, mais jeton obtenu avec le seul mot de passe (2027-01-04).
//
// Les Edge Functions agissent avec la clé service_role : elles ne rencontrent pas le contrôle de la base
// (20270104100000_second_facteur.sql). Même règle que `codeManquant` dans api/_lib/praticienAuth.ts.
// Appeler APRÈS auth.getUser : le jeton est vérifié, son contenu peut être lu. Illisible : code exigé.
export function codeManquant(facteurs: { status: string }[] | undefined, jeton: string): boolean {
  if (!facteurs?.some((f) => f.status === "verified")) return false;
  try {
    const corps = jeton.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return (JSON.parse(atob(corps)) as { aal?: string }).aal !== "aal2";
  } catch {
    return true;
  }
}
