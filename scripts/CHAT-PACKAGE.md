# Nili’s Kitchen – chat package v1
Generate in the project ChatGPT conversation, not via the server's API. Check the latest master Excel and known proposals before selecting 1–30 distinct dishes matching the requested country and meal type selections (countries may repeat). The authenticated server repeats the duplicate checks before import, first approval and publication. No scheduled menu in chat mode.

Select one UTF-8 JSON file and a matching number of individual JPG, PNG or WebP photo files together in Admin. Each image must be <=20 MiB; JSON <=950000 bytes. ASCII filenames, exact case match, unique and no path components. No photo text, logo, flag or numbering; close-up single dish. No paid API generation of text/images in this mode.

JSON root: `{"version":1,"items":[...]}` (1–30 items per package; 30 is a transfer-size safeguard, not a video quota). Each:
- dish: original dish title, country: main country, countryCode: two uppercase letters.
- photoFile: e.g. "dish-01.jpg".
- preview: description, ingredients, regionalNote (Turkish, each <=1000 characters).
- draft: every editable column in CHAT_FIELDS exported by ai/production-chat-package.mjs (exact spelling from ai/professional-recipe.mjs); Turkish values, nonempty, <=8000 characters, difficulty Kolay/Orta/Zor. Supply truthful values; mark not applicable appropriately. No assigned IDs, publication flags or invented verification sources. Additional draft fields socialTitle, socialDescription (English), hashtags (exactly five distinct ASCII tags).
- videoPrompt: 4500–4999 chars, agreed Nili’s Kitchen video standards and culinary continuity; no soundtrack requested.
- Package does not approve or publish. First approval requires the photo and preview; choose Seedance or Gemini separately for each dish without an application provider allocation or attempt cap. Second approval requires video and photo.
- A different current-day unapproved batch requires explicit replacement confirmation. Re-select same package after interrupted upload; already uploaded photos are retained. Once any item is approved, replacement is blocked. Explicit appendToDay=true with replaceUnapproved=false adds only new distinct meals without changing earlier items; identical unfinished manual photo uploads may be resumed. Existing data and previous proposals are retained.
