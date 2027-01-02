# Nili's Kitchen — project state

Updated 2027-01-02.

## Confirmed
- GitHub is the sole software source. Main: PR #56 merge `fbd0ad99f0f2b0a043051bdef24bae762c794b47`. Multilingual title search, country/category filters, pagination, personal book selection for 50–1500/all. Nine existing test cases pass.
- Live deployment of PR #56 is not verified. Contabo API and Bluehost frontend have separate release procedures.
- Approved premium visual reference: original Torta Diplomatica card, white 1313:2188 canvas; white vertical name/flag strip, tall food photo, original transparent logo at top-left of photo, blank upper-right, two recipe columns, beige headings, green and gold text, collapsible sources. No alternate design.

## Premium-card pilot (PR #57)
- Standalone title search and ten language choices, fit/readable view and browser PDF/print. Authenticated admin only: dedicated API routes enforce requireAdmin; frontend checks the existing Admin session before showing controls. No link or premium rendering in the public builder. Existing free recipe preview is unchanged.
- Complete stored target-language details only; no automatic translation. Missing verified nutrition/allergen/equipment data explicitly unavailable. Full text retained; long recipes expand rather than silently clipping.
- Customer-facing book selection stays separate. Order confirmation/payment/provider integration, paid order handoff to Admin and delivery are not implemented; no checkout or public premium output is enabled.
- Unit and regression tests pass (15 initially, see test results). Chromium executable missing: visual, PDF pagination and real data smoke testing required on staging before public release.
- Live search and premium deployment not verified. Before production compare live files against GitHub baseline and make backup/rollback plan; deploy Contabo API and Bluehost frontend separately.
