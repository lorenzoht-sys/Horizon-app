// Supabase Edge Function — Deno runtime. Lien personnel d'une facture envoyée par e-mail (décision du
// 2026-11-18, codée le 2026-12-03) : la page publique /facture/<jeton> l'appelle pour afficher le document
// et, au clic, obtenir une URL signée de 60 s du PDF. Le PDF ne sort ainsi jamais par e-mail.
//
// Qui l'appelle : n'importe qui détenant le lien (verify_jwt = false, voir supabase/config.toml). Le jeton
// (256 bits aléatoires) est la seule autorisation ; il est cherché par son empreinte SHA-256 dans le journal
// des envois (envois_factures, lu avec service_role). Pas de limite de débit : 256 bits ne se devinent pas.
//
// Corps : { jeton, telecharger? }
// Réponses : 200 { facture } ou { facture, url } si telecharger ; 400 jeton mal formé ; 404 lien invalide ;
//            410 lien expiré ; 409 PDF en préparation. Aucune réponse ne dit si une facture existe.
// Journaux : numéro de facture seulement, jamais le jeton ni son empreinte.
//
// Secrets : ORIGINES_AUTORISEES (CORS, partagé avec facturation-envoi et analyser-seance).
import { createClient } from "@supabase/supabase-js";
import { DUREE_URL_PDF_SECONDES, FORME_JETON, empreinteJeton, evaluerLien, nomFichier, type EnvoiLu, type FactureLue } from "./lien.ts";

function enTetesCors(origine: string | null): Record<string, string> | null {
  if (!origine) return null;
  const propre = origine.replace(/\/$/, "");
  const admises = (Deno.env.get("ORIGINES_AUTORISEES") ?? "").split(",").map((o) => o.trim().replace(/\/$/, "")).filter(Boolean);
  if (!admises.includes(propre)) return null;
  return {
    "Access-Control-Allow-Origin": propre,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function json(corps: unknown, statut: number, cors: Record<string, string>): Response {
  return new Response(JSON.stringify(corps), {
    status: statut,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
}

Deno.serve(async (req) => {
  const cors = enTetesCors(req.headers.get("origin"));
  if (!cors) return new Response(JSON.stringify({ erreur: "Origine non autorisée" }), { status: 403, headers: { "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ erreur: "Méthode non autorisée" }, 405, cors);

  // Corps lu sans confiance : null, un tableau ou du texte valent un corps vide (400 plus bas), jamais un 500.
  let corps: Record<string, unknown> = {};
  try {
    const lu: unknown = await req.json();
    if (lu && typeof lu === "object" && !Array.isArray(lu)) corps = lu as Record<string, unknown>;
  } catch { /* traité ci-dessous */ }
  const jeton = typeof corps.jeton === "string" ? corps.jeton : "";
  if (!FORME_JETON.test(jeton)) return json({ erreur: "Ce lien est invalide." }, 400, cors);

  const url = Deno.env.get("SUPABASE_URL");
  const cle = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !cle) return json({ erreur: "Configuration serveur incomplète" }, 500, cors);
  const admin = createClient(url, cle, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: envoi, error: errE } = await admin
    .from("envois_factures")
    .select("facture_id, resultat, lien_expire_le")
    .eq("jeton_hash", await empreinteJeton(jeton))
    .maybeSingle();
  if (errE) { console.error("[facture-lien] lecture du journal", errE.message); return json({ erreur: "Erreur serveur" }, 500, cors); }

  let facture: FactureLue | null = null;
  if (envoi) {
    const { data, error } = await admin
      .from("factures")
      .select("numero, type, statut, periode, total, echeance, pdf_path, snapshot_emetteur")
      .eq("id", (envoi as EnvoiLu).facture_id)
      .maybeSingle();
    if (error) { console.error("[facture-lien] lecture facture", error.message); return json({ erreur: "Erreur serveur" }, 500, cors); }
    facture = data as FactureLue | null;
  }

  const v = evaluerLien(envoi as EnvoiLu | null, facture, new Date());
  if (!v.ok) return json({ erreur: v.erreur, motif: v.motif }, v.statut, cors);
  if (corps.telecharger !== true) return json({ facture: v.facture }, 200, cors);

  const { data: signe, error: errS } = await admin.storage.from("factures")
    .createSignedUrl(v.pdfPath, DUREE_URL_PDF_SECONDES, { download: nomFichier(v.facture) });
  if (errS || !signe?.signedUrl) {
    console.error("[facture-lien] URL signée impossible", v.facture.numero, errS?.message ?? "");
    return json({ erreur: "Erreur serveur" }, 500, cors);
  }
  console.log("[facture-lien] téléchargement", v.facture.numero);
  return json({ facture: v.facture, url: signe.signedUrl }, 200, cors);
});
