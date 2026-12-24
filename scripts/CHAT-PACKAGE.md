# Nili’s Kitchen – chat package v1
Generate in the project ChatGPT conversation, not via the server's API. Check the latest master Excel and known proposals before selecting nine distinct dishes from nine countries. The authenticated server repeats the duplicate checks before import, first approval and publication. No scheduled menu in chat mode.

Select one UTF-8 JSON file and nine individual JPG, PNG or WebP photo files together in Admin. Each image must be <=20 MiB; JSON <=950000 bytes. ASCII filenames, exact case match, unique and no path components. No photo text, logo, flag or numbering; close-up single dish. No paid API generation of text/images in this mode.

JSON root: `{"version":1,"items":[...]}` (exactly nine items). Each:
- dish: original dish title, country: main country, countryCode: two uppercase letters.
- photoFile: e.g. "dish-01.jpg".
- preview: description, ingredients, regionalNote (Turkish, each <=1000 characters).
- draft: every editable column in CHAT_FIELDS exported by ai/production-chat-package.mjs (exact spelling from ai/professional-recipe.mjs); Turkish values, nonempty, <=8000 characters, difficulty Kolay/Orta/Zor. Supply truthful values; mark not applicable appropriately. No assigned IDs, publication flags or invented verification sources. Additional draft fields socialTitle, socialDescription (English), hashtags (exactly five distinct ASCII tags).
- videoPrompt: 4500–4999 chars, agreed Nili’s Kitchen video standards and culinary continuity; no soundtrack requested.
- Package does not approve or publish. First approval requires the photo and preview; maximum seven Seedance approvals per local day. Second approval requires video and photo. Remaining two await Gemini.
- A different current-day unapproved batch requires explicit replacement confirmation. Re-select same package after interrupted upload; already uploaded photos are retained. Once any item is approved, replacement/import is blocked. Existing data and previous proposals are retained.
