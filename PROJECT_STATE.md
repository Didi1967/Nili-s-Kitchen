# Nili’s Kitchen — Project state

## Branch and scope

- PR #4: ModelArk Seedance + controlled ChatGPT recipe drafts (manual Studio).
- PR #5: feature/automatic-production-studio, stacked on PR #4. No changes to main or production from this development session.
- Backend feature flag: NILI_AI_ENABLED=true plus NILI_PRODUCTION_ENABLED=true. Existing manual routes unchanged.
- Set NILI_AI_IMAGE_MODEL explicitly for automatic photo generation; if missing or generation fails, administrator must upload a photo before publication. No secrets in Git.

## Workflow

- Daily 08:00 Asia/Almaty: propose nine unique dishes from nine countries; email registered admin with the list and Admin link. No video before first approval.
- Up to seven Seedance approvals/submission attempts per local day in the automatic queue. Other two stay proposed; Gemini deferred. Manual Studio queue remains independent.
- Generate Turkish professional recipe fields, English social copy, five hashtags, photo and 4500–4800-character video prompt. Human review required for brand accuracy, culinary accuracy and media quality. Provider video links may expire; no durable video archival in this release.
- Poll video queue; notify admin when ready. Second approval publishes only after photo exists and repeat duplicate check passes. Protected existing recipe writer assigns next NK ID; workbook exported using existing application export functionality; generated daily workbook has 43 ordered columns, intentionally publication-disabled.
- Duplicate guard reads current master workbook (Tarifler, Yeni Tarif Yükleme, Sisteme Aktarım, Harici Tarif Arşivi) and live approved, pending, and catalog JSON. Missing or invalid sources block activity. Exact normalized aliases checked; semantic variants still need editor review.
- SMTP failures do not publish or start paid tasks; notifications retry after 30 min. Interrupted/ambiguous generation or publication needs manual reconciliation. Single PM2 process assumed.

## Verification

- User workbook read-only: 15 tabs; 43 new recipe headers; 1568 master rows, 7 new recipe rows, 1568 transfer rows, 393 archive rows (3536 source entries, not distinct dishes).
- Local Node tests: 16 passing including mocked end-to-end production, duplicate guards, notification dedup, missing photo, two approvals and seven limit. Server and Admin JS syntax checked.
- Real provider, current live data and SMTP delivery must be verified in a controlled deployment. No paid provider call or live server writes performed.
- Deployment requires current Contabo server.js strict anchored patch (never overwrite divergent live file), backup, syntax/tests, and rollback plan; Bluehost Admin HTML separately compare against current live file. PR stack not merged. Enable feature only after validating prerequisites.
- Dry-run deployment scripts are in scripts/; candidate tested with PR #4 server baseline and the user-supplied Bluehost admin(1).html; all candidate tests passed. Actual Contabo current source hash and storage schema remain to be checked by the read-only preflight.

## 409 proposal hardening
- Live Contabo installation reported healthy and photo model access OK. First Admin proposal returned generic HTTP 409; exact cause was not observable in the old route.
- One proposal request now asks for reserve candidates, filters duplicates, accepts exactly nine unique-country dishes, blocks unknown catalog status, and uses a fresh catalog snapshot to avoid repeated workbook reads. Approvals and publication still recheck live sources.
- Authenticated operation errors and scheduler log use predefined sanitized diagnostic codes, no provider raw error text. 20 local tests passing; no new paid calls were made for this fix.

## First-approval previews
- Live first menu generated successfully (nine dishes observed by user). Initial UI showed only titles; new preview phase adds Turkish description, main ingredients, regional notes and private food photograph.
- Explicit opt-in environment variable NILI_PRODUCTION_PREVIEW_PHOTOS=true queues current-day and future nine-dish batches. Existing IDs and menu remain intact. This permits up to nine paid preview image calls per daily batch; no Seedance calls before first approval. Approved items reuse their preview photo for publication; if a photo fails, explicit retry/manual upload is available, no automatic repeat of an ambiguous call.
- Backfill missing descriptions in one request; create photos one at a time through scheduler, persist progress/recovery states, require preview info/photo at first approval when enabled. 22 local tests pass; Admin script syntax checked. Real preview calls not performed during development.

## Preview provider circuit breaker
- Live Admin first preview details arrived, but user reported at least three photo attempts failed and six were queued. Previous version discarded provider error details, so cause is not yet known.
- New patch halts the preview queue on the first provider/file/metadata failure, persists a safe diagnostic code (including organization verification, HTTP status, quota, timeout, disk/filesystem errors), and migrates existing attention states to a paused queue. It never records raw provider payloads or credentials. Explicit Admin retry is required; if it fails, no other calls follow.
- 24 local tests passing, including failed-queue migration, one-attempt circuit breaker, and secret-safe classification. No paid calls performed during this patch. Do not approve any dishes until proper photo and duplicate checks are reviewed.

## Semi-automatic ChatGPT package (user decision)
- User selected semi-automatic mode: no scheduled 08:00 menu, no production OpenAI text/image calls. NILI_PRODUCTION_CHAT_MODE=true; NILI_PRODUCTION_PREVIEW_PHOTOS=false. Existing approved video jobs continue polling; Seedance is paid only after first approval.
- Admin request button opens ChatGPT and copies instructions; it cannot invoke a personal ChatGPT conversation through the website without an API. The user sends the request in the project chat, receives JSON and nine generated photo files, and selects all ten together in Admin. The importer verifies all nine recipe records and live catalog before accepting; partial photo upload can be retried before approval. Seven Seedance approvals per Almaty day remain; Gemini deferred.
- 26 local tests passed, candidate server and all Admin inline JS syntax passed. No provider calls or live changes. Existing deployed server mount spreads integration return values, so only the four AI modules and new Admin are needed for this update. Legacy manual API endpoint is retained separately; its Admin form is hidden in chat mode.


## Admin-triggered API mode
- Explicit third mode: NILI_PRODUCTION_MANUAL_API=true, NILI_PRODUCTION_CHAT_MODE=false, NILI_PRODUCTION_PREVIEW_PHOTOS=false. No scheduled 08:00 proposal and no new recipe/photo calls without an explicit Admin click. Existing modes remain available.
- Admin starts a durable daily job; the worker prepares unfinished recipes, social copy, video prompts, and photos sequentially. Current-day IDs and completed stages are reused. Failed or interrupted calls pause; retry must be explicitly authorized. The existing photo-provider verification/quota circuit breaker is preserved.
- Readiness checks configuration only, not provider entitlement or billing. Before deployment confirm image-model access, organization verification and API billing; this is paid API mode (not personal ChatGPT subscription usage). Seedance needs the first approval; publication needs the second. No provider call or deployment in development.
- Update existing deployed AI modules and patch only the Admin production script. See scripts/PRODUCTION-DEPLOYMENT.md.
