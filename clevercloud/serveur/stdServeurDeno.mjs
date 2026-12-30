// Remplace https://deno.land/std/http/server.ts (Edge Functions à l'ancien format ; plus aucune dans le dépôt depuis le 2026-12-30).
export const serve = traitement => globalThis.Deno.serve(traitement);
