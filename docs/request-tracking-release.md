# Request tracking and navigation release

Prepared migration: `supabase/migrations/20261130200017_public_request_tracking.sql`.
Target: production ERP database `llscjdyiiatmuqhilube` (the promoted former ERP Test project).

## Expected effects

Adds one read-only RPC, `public_project_tracking_lookup(text)`, for track.html. It delegates to existing `public_order_tracking_lookup(text)` for accepted and historical orders. If no accepted order is found, it checks the configured business owner's workspace for a unique matching pre-acceptance project. It returns only its reference, a generic title, and Request received / Quote in preparation / Quote awaiting approval. No names, contact information, addresses, uploaded files, private notes, draft prices or payment links are returned for requests. Rehearsal projects are excluded.

Tables read: ops_preview_workspaces, ops_preview_links, ops_intake.configuration, and the existing lookup's tables. No table, row, payment, inventory, email, numbering or existing RPC is modified. Anonymous execution is intentional for this narrowly filtered tracking API. The payment page retains its original lookup.

## Release order and verification

Obtain explicit approval for the exact migration and target before applying it. Verify actual anonymous RPC responses for a received request, invalid number, draft quote, sent quote, paid historical order and accepted order. Then merge/deploy the associated frontend PR; the new tracking page requires this RPC. Also verify the mobile and desktop header, Menu, confirmation actions and accepted-order timeline in a browser. Never send a test request to a real customer's address.

## Risks and recovery

The existing number-based tracking model permits guessing request references; therefore request responses contain only generic stage information. An incorrect lookup implementation could show a wrong stage or cause tracking errors. Existing order lookup remains authoritative. To recover, revert track.html to its previous commit, then drop `public.public_project_tracking_lookup(text)`; no business data requires restoration. Do not drop the new RPC while the updated tracker still uses it.

The earlier Open Form-only PR #342 is superseded by this complete change; do not merge both independently.
