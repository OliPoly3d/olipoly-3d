-- Add request/quote visibility to tracking without changing payment lookup.
CREATE OR REPLACE FUNCTION public.public_project_tracking_lookup(tracking_identifier text)
RETURNS SETOF jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $function$
  WITH accepted AS (
    SELECT to_jsonb(t) AS result
    FROM public.public_order_tracking_lookup(tracking_identifier) t
  ), candidates AS (
    SELECT o->>'reference' AS reference,
      CASE WHEN o->>'quoteStage' = 'sent' THEN 'quote_awaiting_approval'
        WHEN o->>'quoteStage' = 'draft' THEN 'quote_in_preparation'
        ELSE 'request_received' END AS stage,
      count(*) OVER () AS match_count
    FROM public.ops_preview_workspaces w
    CROSS JOIN LATERAL jsonb_array_elements(w.state->'orders') o
    WHERE w.user_id = (SELECT owner_id FROM ops_intake.configuration WHERE singleton = true)
      AND upper(btrim(tracking_identifier)) ~ '^OP-[0-9]{1,19}$'
      AND regexp_replace(o->>'reference', '^OP-0*', '') =
        regexp_replace(upper(btrim(tracking_identifier)), '^OP-0*', '')
      AND o->>'snapshot' IS NULL
      AND NOT ops_cutover.is_rehearsal(w.user_id, 'project', o->>'id')
      AND NOT EXISTS (
        SELECT 1 FROM public.ops_preview_links l
        WHERE l.user_id = w.user_id AND l.sample_id = o->>'id' AND l.order_id IS NOT NULL
      )
  )
  SELECT result FROM accepted
  UNION ALL
  SELECT jsonb_build_object('order_number', reference, 'order_title', 'Your project request', 'status', stage)
  FROM candidates WHERE match_count = 1 AND NOT EXISTS (SELECT 1 FROM accepted)
  LIMIT 1;
$function$;
REVOKE ALL ON FUNCTION public.public_project_tracking_lookup(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_project_tracking_lookup(text) TO anon, authenticated, service_role;
COMMENT ON FUNCTION public.public_project_tracking_lookup(text) IS
  'Customer tracking only: existing order lookup first, otherwise generic request/quote status. No pre-acceptance customer details, pricing, files or payment links.';
NOTIFY pgrst, 'reload schema';
