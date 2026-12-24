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


## Private conversation file bridge (no OpenAI API production)
- Bridge mode retains semi-automatic chat mode and eliminates manual download/upload: only a user-approved immutable package commit in a dedicated private GitHub mailbox is imported. Current project repo is public; it must never hold draft packages. Exact conversation URL is configured by the owner. Visitor cannot directly submit a personal ChatGPT message; Admin opens the conversation and copies the command.
- Source commit and blobs verified before all 9 photos and metadata are imported atomically; failed photo save rolls back newly created photo paths. Duplicate and replacement gates remain, repeat commits idempotent. No recipe/photo generation call, no timed menu, first approval Seedance, second publication.
- Separate mailbox creation, connector permissions and server-only read credential are required. See scripts/CHAT-BRIDGE.md. No live network calls, production writes or deployment in development.

## 24 December — video quality fix (development only)
- User's video standard is the Cochinita Pibil master structure: CHEF — MANDATORY, FORMAT, SETTING, INGREDIENTS, TIMELINE, CONTINUITY, PHYSICAL REALISM, AUTHENTICITY, BRANDING, NEGATIVE PROMPT, AUDIO, FINAL FRAME. 4500–4999 characters after all reference labels. Female chef from dish country aged 30–35; natural tied hair, uncovered head, short unpolished nails, natural/no makeup, original logo on left chest, name right chest, flag right upper sleeve. Final 6–8 s food-only social cover. Image 1 = supplied original WEBP logo; Image 2 = final food reference, not first frame.
- Transport now specifies 8 s/9:16/720p, sends original logo and production food photo as reference images; local preflight rejects incomplete legacy prompts before any paid request. No legacy result is silently retried. Provider-reported duration/ratio mismatch blocks review. The logo is unmodified and checksum-locked. Mini cannot natively generate 4K.
- Stage 2: Gemini is a manual subscription-web handoff (two choices per daily batch, no Google API), original logo + food photo + validated prompt downloads, authenticated MP4 upload, independent recipe/video/all cancellation and explicit retry with the existing seven daily Seedance attempt cap. A submitted/uncertain job cannot be cancelled or retried as if it never existed; failed/succeeded jobs retain attempt history. Recipe-only publication and Instagram-only approval remain distinct. Accepted 8 s 9:16 MP4 uploads are archived privately and the final frame becomes a downloadable cover; FFmpeg/ffprobe required. Seedance output must currently be downloaded and uploaded to archive; automatic provider download and displaying video on public recipe pages remain pending. Invalid dimensions/duration are rejected. No production or publication actions undertaken. 
- Local mocked tests and silent eight-second media fixture: 36 passed. Provider live response, authenticated Admin browser test, OS ffmpeg/ffprobe availability on Contabo, safe install with backup, and actual corrected dish-specific prompt batch remain to be verified before live deployment. Existing production state/files not altered.
- Live install must include both new modules, exact original WEBP, updated server/admin, and preflight of all installed files. Do not use the old bridge-only installer for this change.

### 24 December — guarded installation candidate
- Nine individually authored corrected master prompts (4564–4668 characters, tested with production validator) prepared privately, not stored in public repository. Admin bulk correction validates the exact daily menu and only changes eligible existing video prompts; no job status, recipe, photo, attempt count or provider submission is changed.
- Local tests: 37 passed. Admin v5 production script syntax checked against the supplied v4 HTML. Installer scripts/install-video-quality.py downloads pinned commit, checks live version and idle queues, tests in staging, backs up files and rolls back on failed health checks. Default preflight is read-only for live app; --apply requires explicit APPLY. No live deployment or paid video submitted. Admin v5 uploaded separately only after backend validation. Native 720p, manual Gemini and manual Seedance archive upload remain limitations.

- Contabo preflight found ffmpeg missing (user installed), then the expected /var/www/niliskitchen alias to /opt/projects/niliskitchen. Installer now pins the verified physical directory, validates alias resolution on every live-base check, and keeps all other symlink checks intact. No deployment yet.
- Contabo preflight: 36/37 passed; older ffprobe rejected the stream_side_data selector. Replaced with full stream/format metadata, still checking rotation in both legacy tags and side data; added malformed dimension/rotation rejection tests. Updated installer blob checksum; 38/38 local tests pass. Contabo preflight must pass before any deployment. No live writes or video calls.

## Public recipe video and Gemini Plus follow-up (development)
- User confirmed all nine corrected prompts in Admin v5 and successful new Poffertjes generation: provider succeeded, eight seconds, user reported previous visible defects resolved. Backend v5 installed on Contabo; other new videos not verified.
- New separate PR: public MP4 playback for enabled, approved recipes with matching published production record and non-cancelled verified local archive. Direct browser range playback, recipe photo kept, no autoplay; absent/unpublished/cancelled videos remain private. Existing local archives matching published records work without data migration.
- At final approval, Seedance output is downloaded only from documented HTTPS BytePlus TOS host, checked public IPv4 pinned, no redirect/credential forwarding, size capped, duration/portrait and cover validated. Download failure leaves recipe in review with explicit manual MP4 fallback, no new video attempt. Real provider download host still needs live verification. Gemini Plus handoff already works without paid API: two selected meals per daily package, copy prompt, upload two references in logged-in Gemini, upload MP4. Google subscription quota cannot be read or consumed by official site API in this workflow; no automatic personal-account sign-in or API billing. Admin labels distinguish local selections from Gemini quota.
- 41/41 local tests passed; server/browser JS syntax and Admin inline scripts checked. Backend installer uses pinned hashes and strict anchors with existing backup/rollback preflight. Bluehost frontend files must be compared to current live files before replacement; no live deployment of this follow-up done.
- User correction: 7 Seedance + 2 Gemini are distinct meal assignments per 9-item package, not a daily attempt budget. Removed daily submission/retry caps; explicit repeat attempts remain subject to provider limits and existing active/uncertain-job guards. Retry supports archived Seedance/Gemini before publication, keeping old MP4 and cover in private history. Admin now checks read-only job status every 12 seconds while AI panel is open, shows actual state/elapsed/last successful check, no invented percent, prevents active-job retry, retains existing manual refresh to load newly finished videos. Actual Gemini Plus web-account automation still not supported by verified official subscription API; no separate charge or sign-in scraping enabled. 43/43 local tests passed including 10 same-day Seedance submissions for seven distinct items, Gemini retry and archive retention. PR #9 not yet confirmed installed; preflight required. No live or paid calls.
