# Maintenance and recovery checkpoint — 2026-11-28

## Verified backend/source work

- IntMed source `95d6b17b235ed59600958579814d5a3445c59535` passed the
  complete source workflow, including SQL and browser regressions:
  https://github.com/4mirgr/intMed-study-plan/actions/runs/46177050443
- The publisher is live as Edge version 10 with exact reviewed source bytes and
  its existing custom capability authentication (`verify_jwt: false`). Anonymous
  drain and invalid-capability claim probes return 403. No real draft was published
  to test the repair, and no active publication was present during deployment.
- One absolute runner deadline covers integration, Git, exact-source/root checks
  and public verification. The original 35-minute claim and token expiry remain
  authoritative. Terminal result storage and token consumption precede a separate
  bounded wake of the next FIFO item, preventing expiry from orphaning that item.
- The four internal trigger ACL changes are live. Before/after catalog checks show
  identical OIDs, owners, bodies and ordinary/event trigger bindings. Anonymous
  and authenticated direct execution is denied; service execution remains allowed.
  Signup, email synchronization and nested notifications pass the PostgreSQL test.
- All 174 canonical IntMed files and all 127 baseline root content/image files
  retained their bytes. The incremental gate records legacy findings, never medical
  approval, and cannot refresh its baseline in CI. It does not invent explanations
  for original source-bank answers. Private draft intake stays available.

## Measurement and limits

Read-only `EXPLAIN (ANALYZE, BUFFERS)` of the two proposed oldest-queue lookups took
0.132 ms (generation jobs) and 0.225 ms (approved publication queue) on this sample.
Both returned zero pending entries. This small empty-queue sample is not evidence
of future load capacity, network latency in Iran, or a public-site p95. It does not
justify speculative indexes. Existing indexed access is preserved.

The private health panel measures only the current browser tab's editorial requests
in a bounded 50-sample memory buffer (p95 requires five samples). Its seven parallel
read-only queue lookups run only on expansion or explicit refresh. It collects no
article bodies, account identifiers, cookies, tokens or persistent visitor telemetry.
`updated_at` is labeled as a state update, not a publication/completion timestamp.
A failed health refresh preserves its previous dated snapshot and unsaved draft
edits. Safe request IDs connect the browser, first-party proxy and health function
logs; only action/status/duration metadata is logged. Health errors do not initiate
retries of edits, models or publication.

The IntMed checkpoint, including the concurrent Ventilator release, passed the full
root gate and is live at root `541d3a1`, Cloudflare deployment
`c9fd4040-b548-4af2-a5c3-22709ca6c365`. Its immutable receipt is
`release/intmed-maintenance-2026-11-28`. The health tranche requires its own complete
root browser/combined-build gate, matching Edge deployment and live release receipt.
Local full runtime installation was blocked by the environment registry policy;
hosted CI supplies the locked PostgreSQL/browser/Workers test dependencies.

## Recovery without content loss

1. Record the failing deployment SHA, safe error/request identifier and stage.
   Do not copy credentials, request bodies or private draft text into an issue.
2. For a frontend regression, prepare a fresh host-pin rollback to the last known
   working IntMed source (`d1030fa9dfedaeced2d35e97b019b29fa0a774bc` before this
   checkpoint). Preserve the latest AUS, Ventilator and Spirometry pins and current
   host fixes. Run the same full browser and combined-build gates. Advance main
   without force only if it still matches the tested base, then verify Cloudflare.
3. For the publisher, redeploy the previous reviewed function bundle separately,
   preserving existing JWT/custom authorization settings and secrets. Its legacy
   runner/server contract must be kept compatible. A frontend pin change alone
   does not roll back an Edge Function or its GitHub workflow source.
4. If an ACL regression is demonstrated, review and restore only the captured
   prior EXECUTE grants for the exact four signatures. Recheck function bodies,
   owners and trigger bindings. Do not reset RLS policies or user records.
5. Existing retry actions remain conditional on the saved revision and queue state.
   Do not approve drafts, fabricate success receipts or skip exact release checks
   to clear a queue. A failed release does not authorize a content/data reset.

## Private backups remain a separate setup

Git contains public educational sources and release history; it is not a backup of
Auth identities, private drafts, progress or private storage objects. No private
database export, new backup secret, paid plan or external storage destination was
created by this maintenance. Check the current project's actual managed-backup
availability in the provider dashboard before relying on a retention period.

Before scheduling private exports, the owner must choose a private encrypted
destination, encryption-key custody and retention. Keep export credentials out of
browser code, public artifacts and Git. A restore rehearsal must use an isolated
destination and synthetic users, verify Auth/role/RLS boundaries, source hashes and
private storage references, and record the elapsed recovery time. A successful
backup command alone does not prove a usable restore. Clinic remains synthetic.

Leaked-password protection is still reported separately: current Supabase docs
limit it to Pro and above. No billing upgrade or password-policy change is made:
https://supabase.com/docs/guides/auth/password-security
