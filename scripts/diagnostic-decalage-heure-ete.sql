-- Diagnostic EN LECTURE SEULE : séances enregistrées un jour trop tôt à cause de l'heure d'été.
--
-- Contexte (retour de Pierre, 28/11/2026) : genererDatesSeances (src/utils/horaires.ts) mélangeait
-- jour local et date UTC. Une série commencée en heure d'hiver (fuseau Europe/Paris) était
-- enregistrée la VEILLE de son jour pendant toute la période d'heure d'été suivante : jeudi →
-- mercredi, lundi → dimanche. Corrigé dans le code ; les séances déjà enregistrées restent à revoir.
--
-- Rien n'est modifié ici. À lancer par Lorenzo (SQL Editor, production), puis à relire avec Pierre
-- avant toute correction, qui se fera par identifiants précis, séance par séance.
--
-- Repérage : pour un même bénéficiaire et un même contrat, séance d'été posée un jour J qui
-- n'apparaît JAMAIS en hiver pour ce contrat, alors que J+1 y apparaît. Les séances annulées sont
-- ignorées. `collision` = le bénéficiaire a déjà une séance non annulée de ce contrat le lendemain
-- (la contrainte seances_no_double_contrat_idx refuserait le déplacement tel quel).
WITH s AS (
  SELECT id, participant_id, contrat_id, date, heure_debut, statut,
         extract(isodow FROM date)::int AS dow,
         ((date + time '12:00') AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Paris')::time = time '14:00' AS ete
  FROM public.seances
  WHERE contrat_id IS NOT NULL AND statut <> 'annulee'
),
jours_hiver AS (
  SELECT DISTINCT participant_id, contrat_id, dow FROM s WHERE NOT ete
)
SELECT x.id, x.participant_id, x.contrat_id, x.date AS date_enregistree,
       to_char(x.date, 'TMDay') AS jour_enregistre,
       x.date + 1 AS date_attendue, x.heure_debut, x.statut,
       EXISTS (
         SELECT 1 FROM public.seances y
         WHERE y.participant_id = x.participant_id AND y.contrat_id = x.contrat_id
           AND y.date = x.date + 1 AND y.statut <> 'annulee'
       ) AS collision
FROM s x
WHERE x.ete
  AND EXISTS (SELECT 1 FROM jours_hiver h WHERE h.participant_id = x.participant_id AND h.contrat_id = x.contrat_id AND h.dow = x.dow % 7 + 1)
  AND NOT EXISTS (SELECT 1 FROM jours_hiver h WHERE h.participant_id = x.participant_id AND h.contrat_id = x.contrat_id AND h.dow = x.dow)
ORDER BY x.participant_id, x.date;

-- Résumé à me renvoyer (aucune donnée nominative) :
-- SELECT statut, collision, count(*) FROM (<requête ci-dessus>) r GROUP BY 1, 2;
