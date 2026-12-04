---
inclusion: fileMatch
fileMatchPattern: "{src/app/**,src/landing/**,index.html,app.html}"
---

# UI and copy

- Voice: a haunted 1990s BBS. Spooky words for actions are fine (Summon, Wail it, Open the veil, Grimoire, Banish) as long as the result of the action is obvious from context or a hint.
- Every state says what is happening in plain words: which packet, how many left, bytes repaired, why something failed.
- Colours come from the tokens in styles.css (`--ecto`, `--pumpkin`, `--violet`, `--blood`, `--bone`). Each voice has its own colour used consistently in pickers, meters and waterfall bands.
- Must work at 360px wide with no horizontal scroll; `e2e/browser-check.mjs` checks this.
- Respect `prefers-reduced-motion`.
