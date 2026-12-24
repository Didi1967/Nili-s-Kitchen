# Production Studio deployment (two independent hosts)

Do not merge or copy a full repository server over Contabo. Live has additional code not in Git. This release adds strictly anchored imports and a protected route mount to the current file. The staging utility refuses missing or ambiguous anchors.

## Contabo — read-only preparation

Use a separate temporary checkout of the reviewed PR #5 commit. In it:

```sh
node scripts/production-preflight.mjs /var/www/niliskitchen
node scripts/prepare-production-release.mjs --server /var/www/niliskitchen/server.js --out /tmp/nili-production-candidate
```

The first command reads existing .env/config and catalog files without printing secrets, does not call providers and fails if data sources are missing. The second command creates a separate candidate, AI modules and hash manifest; all tests and syntax checks must pass. Compare candidate with existing server.js and verify exactly two insertion sites. Before applying, back up server.js, ai directory and .env with private permissions; check current live SHA matches sourceServerSha256 in the candidate manifest. Do not overwrite recipe data or the master workbook.

## Bluehost — Admin

Download current public_html/admin.html from File Manager. Keep original backup. Run the staging utility with --admin pointing to that downloaded file and a **new** --out path. It inserts the production section and scripts only and validates syntax. Compare with original. Upload candidate admin.html only after API candidate is active and healthy.

## Activation (separate explicit approval)

- Preserve existing settings; NILI_AI_ENABLED=true is required. Configure NILI_AI_IMAGE_MODEL for automatic photo generation (otherwise manual upload). NILI_PRODUCTION_ENABLED=true independently enables the new automation.
- Stage server.js and ai modules; restart existing PM2 process once after backups and hash verification. Verify /health HTTP 200 and unauthenticated /admin/ai/production HTTP 401. Existing manual routes must still work.
- Authenticate in Admin; verify menu without approving a paid action. Approving a dish allows paid recipe, photo and video generation. Test one controlled dish first, then review the photo, recipe and video. Second approval publishes the recipe. Verify site and professional export.
- Rollback: disable new flag, restore backed-up code and ai files, restart PM2. Do not restore recipe datasets blindly or remove legitimately published recipes. Reconcile any ambiguous job or publication manually.


## Upgrade already-installed semi-automatic Studio to manual API mode
This is a separate mode, not a personal ChatGPT integration. Text and photo requests are billed to the server's OpenAI API account. Organization verification, image-model access, quota and billing must be checked before activation; configuration alone does not prove provider access.

- Keep NILI_AI_ENABLED=true and NILI_PRODUCTION_ENABLED=true. With explicit activation approval, set NILI_PRODUCTION_MANUAL_API=true, NILI_PRODUCTION_CHAT_MODE=false and NILI_PRODUCTION_PREVIEW_PHOTOS=false; retain configured NILI_AI_RECIPE_MODEL and NILI_AI_IMAGE_MODEL. No automatic 08:00 or new preview job without a click.
- Existing mount spreads the production integration result into the routes; no server.js replacement is needed if the currently deployed mount is confirmed. Back up the three modules production-studio.mjs, production-integration.mjs, production-routes.mjs and .env, use reviewed files only, run offline tests and syntax checks, then restart PM2 once with updated environment. Preserve all data.
- Bluehost: back up current admin.html and replace only the production inline script, using scripts/prepare-manual-api-admin.mjs CURRENT_ADMIN NEW_ADMIN. It rejects differing source scripts; do not overwrite unrelated live Admin changes.
- Verify /health, unauthenticated /admin/ai/production returns 401, signed-in production GET reports manualApiMode and manualApiReady. No paid call is needed for those tests. If false, inspect configuration before activating. The button requires confirmation before queued text/image work; repeated clicks do not create separate daily jobs. Failure pauses the queue and displays a safe code. Do not approve any paid video or publish before media is reviewed.
- Rollback the backed-up modules and Admin script and restore prior flags, restart PM2. Keep the persisted preparation state.
