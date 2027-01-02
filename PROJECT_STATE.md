# Nili's Kitchen — project state

Updated 2027-01-02.

## Confirmed
- GitHub is the sole software source. Main: PR #56 merge `fbd0ad99f0f2b0a043051bdef24bae762c794b47`. Multilingual title search, country/category filters, pagination, personal book selection for 50–1500/all. Nine existing test cases pass.
- Live deployment of PR #56 is not verified. Contabo API and Bluehost frontend have separate release procedures.
- Approved premium visual reference: original Torta Diplomatica card, white 1313:2188 canvas; white vertical name/flag strip, tall food photo, original transparent logo at top-left of photo, blank upper-right, two recipe columns, beige headings, green and gold text, collapsible sources. No alternate design.

## Proposed premium-card pilot (this branch)
- Shared data-driven card markup and stylesheet for standalone single-card production and book recipe preview. Original logo asset is reused. Full text is retained; long recipes expand rather than being silently clipped.
- Standalone title search + 10 language selections, fit/readable view, browser PDF/print; no automatic or paid translation requests in this standalone workflow. Existing book detail behavior is unchanged.
- Only stored complete target-language recipe details are accepted in standalone mode. Missing verified nutrition, allergen, equipment, etc. display explicit unavailable status. No guessed nutrient estimates; the current master schema has no nutrition columns.
- No standard-card generation, recipe data, publication, purchase, billing or live changes. The standalone page is linked from the book builder in the proposal; access/payment policy must be decided before public release.
- 15 isolated Node tests pass; actual Chromium cannot start in the test environment (the executable is absent). Actual visual layout, print pagination and live data / target-language availability remain to be checked before production.
- Public site access, paid product rules, approval gate, and whether single-card production belongs in Admin are pending review. For release, compare live files to the exact GitHub baseline; do not replace a divergent live server. Prepare backup, rollback and explicit user approval before deploying to Contabo and Bluehost separately.
