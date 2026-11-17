# AMIS Gradebook (Apps Script)

Google Apps Script web app for Arusha Meru International School.

- `src/` — files synced to the Apps Script project (`.gs` and `.html`).
- `tools/` — one-time scripts (not pushed): fill Year 6A parent emails, copy teacher folders.
- `data/` — audit outputs and row exports.

## Workflow
1. Copy `.clasp.json.example` to `.clasp.json` and set your Script ID (Project Settings in Apps Script).
2. `npm i -g @google/clasp`, then `clasp login`.
3. `clasp pull` first to bring in any live files missing from this repo, then commit them.
4. After changes land here: `git pull && clasp push`.
5. In Apps Script: Deploy > Manage deployments > New version.

Never commit `.clasprc.json` (your Google login token).

## Status of `src/`
Contains the files received so far. Other live files (for example the other numbered `.gs` files, reportcards helpers, other HTML pages, `appsscript.json`) come in with `clasp pull`.
