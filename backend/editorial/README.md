# Editorial backend deployment and operations

## Translation retries and failed publications

After the scheduling and manual-cover migrations, apply `translation-retry.sql`, `translation-outage.sql` and `translation-health.sql` in order, then deploy the Edge function and dashboard. The publisher can request a corrected English response within its claim deadline. The queue retries eligible translation failures with a delay and retains the approval and selected image. For a terminal pre-commit translation or media failure, the original approver can reopen the post, edit it and approve the new revision. For transient provider, quota or cache outages, an eligible approved revision retries automatically with intervals increasing to 24 hours. An owner may withdraw a waiting approval. Invalid clinical output has bounded retries and explicit review blocks stop for the editor. The translation worker tries an available alternate Flash model using the same provider account. The service-only translation_health operation checks a fixed sample against the live provider and validator; it creates no draft.

## Drafts without suggested artwork

On a scheduled installation, apply `manual-cover.sql` and then `manual-preview.sql` before deploying the Edge function and the dashboard. The worker saves each draft by job ID before searching for images. A failed search leaves a reviewable draft and Telegram can deliver the text. With no pair available, the owner can attach a file or import a direct image link in the panel. Link imports use a credential-free browser request and require the image host to allow cross-origin reads. Approval and publication use the stored copy of the selected image.

## Current cadence and publication schedule

On an existing installation with the English-edition migration, apply `publication-schedule.sql` followed by `generation-schedule.sql`, then deploy the complete `functions/gerami-editorial/` bundle and the dashboard. The incremental migrations retain existing job IDs, drafts, approvals and preferences. The existing cron job is updated in place to poll once per minute. For a fresh installation, apply the historical migrations in order first and register the scheduler with `schedule.sql`.

Daily count is the total across both audiences, from 1 to 96. The first slot starts at the configured Tehran hour. Each next slot is one twenty-four-hour period divided by that count. Changing settings applies to future generation slots. A manual generation is independent of the daily quota and uses a request UUID so repeating the request retrieves the same job.

Only a reviewed revision and its chosen cover can enter the publisher. Dashboard approval supports an immediate release, the next free automatic slot, or a specific Tehran civil date and time. The private queue stores the instant and rechecks it at claim time. The GitHub workflow and public-site verification may finish after that time. Use the private dashboard to check the job phase, scheduling state and verified publication status.

## Original installation and earlier releases

Canonical private schema: `schema.sql`. Inspect existing project first; apply as
migration `gerami_editorial_private_drafts_20261120` to existing
`upwbktvnybsjugdegjji`. No new project or billing upgrade. Run local SQL/Edge/API
contracts before applying. Deploy `functions/gerami-editorial/index.ts` and its
relative `core.mjs` together, explicitly **verify_jwt=false** per config.toml.
The handler itself authenticates live app-admin sessions, hashed two-minute cron
capabilities, same-project service callbacks, and signed fixed-workflow GitHub OIDC.
Do not disable its internal authentication or send service secrets to a browser.

Existing project secrets are reused in place: SUPABASE_URL/ANON_KEY/SERVICE_ROLE_KEY,
GEMINI_API_KEY, optional INTMED_GEMINI_MODEL, TELEGRAM_BOT_TOKEN. Do not copy/export
secret values. Existing IntMed bot callback namespace patch is in its own repository;
its existing verify_jwt=false/webhook secret/menu must be preserved.

After function/UI/approved JPEG artwork are deployed, enable scheduler once:

```sql
select cron.schedule('gerami-editorial-daily','*/5 * * * *',
  'select public.gerami_editorial_tick()');
```

Unique rows per Tehran date and audience prevent duplicate generation. Default 09:00 Tehran,
configurable/disableable in private admin. `tick(true)` is an explicit manual run,
not a way to ignore disabled automatic scheduling. Maximum three automatic attempts
per edition per day; provider quota errors are visible and do not activate another paid model.
Notifications get at most three automatic attempts per saved revision; explicit
admin resend invalidates previous buttons. Status/errors are safe codes, not raw
provider responses. The exact main workflow also polls on its own installation/change to verify OIDC; this bootstrap does not prove scheduled execution. GitHub schedule is best effort, so approval does not promise
instant publication. All publisher checks run before push; unknown/pushed states
remain immutable until live article+cover verification or retry of the same content.

No automatic post is public before doctor approval. Inspect actual first draft and
Telegram receipt on activation. Do not fabricate a doctor approval to test production.
Private upload/revision retention should be reviewed before the storage quota fills;
no patient data or textbook figures are permitted in this workflow.

Live acceptance2026-11-20: existing botv19 and editorial functionv4, daily cron active.
A real private preview and revised plain-language version were delivered. Signed
GitHub main-workflow empty claim succeeded after installing the narrow private
owner boolean helper. Service-role SQL tests must stay realistic: service_role
has no SELECT on auth.users; do not solve that by broadening managed Auth grants.
Language checks allow at most one extra provider rewrite per generation attempt.
Actual doctor approval/public article publication is intentionally not simulated.
Final release receipt is recorded in the repository's annotated release tag.

Telegram controls2026-11-21: also apply `telegram-controls.sql` (including its narrow
mutation/tick fixes), and `operations.sql`; deploy `telegram.mjs` beside index/core.
Keep service-only grants and empty search_path. The bot must deploy its matching
immediate-ack/ForceReply namespace routing patch. Use one-use operation capability
requests for redacted health, resending current previews and empty publisher wake.
No credentials or unpublished previews belong in public Git. Immediate wake reuses
existing server-only INTMED_GITHUB_ACTIONS_TOKEN; it cannot approve or alter a draft.
Only an exact active photo control may approve. Edits require Reply to the current
15-minute prompt plus its session UUID/revision, and invalidate previous approval.


Topic-specific choices2026-11-22: apply `cover-choice.sql` after previous migrations;
deploy index/core/telegram/media/trends/catalog/publication plus taxonomy.json as one
bundle. Private import_covers admits two immutable original/topic-matched JPEGs;
resend_previews backfills pending drafts as new unapproved revisions, preserving
verified old owner JPEG/WebP uploads. Notification attempts have their own nonce;
retirement cannot invalidate a later attempt. Only selected image/current owner/photo/
revision can approve. Publication success requires actual canonical HTML+snapshot and
selected image bytes on the public domain. See the native spec/plan and SEO roadmap.

## Daily public and clinician editions

Deploy the complete gerami-editorial bundle, including clinical.mjs, then apply
daily-audiences.sql after cover-choice.sql. Keep the existing five-minute cron.
At the configured Tehran hour the scheduler enqueues one patients job and one
professional job. It dispatches them individually. Legacy rows default to patients.
A manual tick fills a missing edition for today and preserves existing approvals.

The public edition uses the plain-language editor. The clinician editor builds a
case discussion around a specific bedside decision. It draws on complete passages
from the pinned IntMed topic and clinical evidence applicable to that decision.
When usable lesson material lacks a linked clinical reference, a bounded search
of Europe PMC uses the public topic name. Only an eligible recent adult clinical
guideline or consensus with a relevant recommendation in its abstract can supply
additional evidence. The private draft is never included in that search.
The editor checks the model's paragraph-level evidence IDs, decision roles and numeric
values, and stores the resulting evidence mapping in the private draft. Reference
titles and links travel with the article. The physician reviews the reasoning,
wording, references and selected image before approving that revision.

New clinician drafts require at least six paragraphs. The editor, private English
translation and Telegram review also accept older, shorter clinician drafts.
Long Telegram previews split at text boundaries and the review controls belong to
the saved revision. The source commit, topic build and item IDs stay available for
review. The feature uses the existing JSON fields and scheduler.

Apply dashboard-review.sql after cover-choice.sql. Dashboard approval pins the
selected image and saved revision before queueing the shared publisher. Both
review channels use the same stored images. Cover discovery uses the draft's
clinical subject and public taxonomy to search for reusable photographs or
illustrations. It checks subject metadata and image identity before offering a
pair. Site artwork and already-used covers are excluded. In an unselected draft
the owner can request two fresh suggestions. If a pair cannot be found, the owner
can keep editing the text, upload a cover or paste a direct image link.

## English edition

Apply `english-edition.sql` before deploying the editorial function including `english.mjs`. On a publication claim, the function translates only the approved public text through the existing Gemini configuration. It checks completion, language, paragraph count, obviously shortened paragraphs, numeric values and explicit Latin medical terms. A valid edition is cached privately on the draft for the same snapshot hash. Retries reuse it, and reconciliation compares both editions and the chosen cover. A quota or translation failure marks the approval for retry in the dashboard. Manual articles go to the public site with titles and complete bodies in both languages.
