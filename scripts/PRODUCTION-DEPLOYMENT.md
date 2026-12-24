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


## Existing semi-automatic Studio: private ChatGPT bridge upgrade
See scripts/CHAT-BRIDGE.md for the private mailbox, exact ChatGPT URL, and read-only GitHub configuration. Do not install the separate manual API mode. The existing production integration result is spread into mountProductionRoutes; if live mount matches, update production-studio.mjs, production-integration.mjs, production-routes.mjs and add production-bridge.mjs under existing ai/ directory. Back up all changed files and .env; preserve recipe data and existing state. Stage, run offline tests and syntax checks, then restart PM2 only after approval. For Bluehost, use scripts/prepare-chat-bridge-admin.mjs CURRENT_ADMIN NEW_ADMIN to update only the exact old production script. Verify authenticated status and health plus unauthenticated HTTP 401 before test import. No paid OpenAI API calls or Seedance jobs needed for bridge verification. Rollback restores backed-up code and flags while preserving data.
