// Types de la requête et de la réponse que le runtime Node de Vercel passe aux
// routes de api/. Le paquet @vercel/node n'est pas installé (et on n'ajoute pas
// de dépendance pour des types) : ces types décrivent seulement ce que les
// routes utilisent réellement, sur la base des objets Node que Vercel étend.
// Avant décembre 2026, les handlers étaient typés `any`.

import type { IncomingMessage, ServerResponse } from 'node:http';

export type RequeteApi = IncomingMessage & {
  query: Partial<Record<string, string | string[]>>;
  // Vercel parse le JSON du corps. Les routes le traitent comme un objet, mais
  // aucune valeur n'est sûre tant qu'elle n'a pas été validée : d'où `unknown`.
  body?: Record<string, unknown>;
};

export type ReponseApi = ServerResponse & {
  status(code: number): ReponseApi;
  json(corps: unknown): ReponseApi;
  send(corps: unknown): ReponseApi;
};
