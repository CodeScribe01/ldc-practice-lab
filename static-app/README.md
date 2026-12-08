# LDC Practice Lab: static edition

A lightweight edition of LDC Practice Lab that runs entirely in the browser. It has no server, API, database or
sign-in, and is published as a plain static site on **GitHub Pages**. It is meant for one candidate on their own
computer.

It practises the four papers of the **RSSB LDC / Junior Assistant Phase-II** test:

| # | Paper | Time | Marks | Marking |
|---|-------|------|-------|---------|
| 1 | Hindi typing (DevLys 010) | 10 min | 25 | 0.0625 per correct word (400-word passage) |
| 2 | English typing | 10 min | 25 | 0.05 per correct word (500-word passage) |
| 3 | Hindi efficiency (MS Word 2013) | 10 min | 25 | per question |
| 4 | English efficiency (MS Excel 2013) | 10 min | 25 | per question |

You need 9 marks in **each** paper to qualify. LDC Practice Lab is an independent practice tool. It is **not
affiliated with, endorsed by or connected to the Rajasthan Staff Selection Board (RSSB)**.

## What it includes

- **Hindi typing:** DevLys 010 keystroke text, the on-screen Remington-style layout, drills, practice passages, timed
  tests, the official marking (correct words × 0.0625) and a word-by-word error analysis (matra, spelling, spacing,
  skipped and extra words).
- **English typing:** timed passages, speed, accuracy, official marking (correct words × 0.05) and error analysis.
- **Hindi Word efficiency:** an interactive Word 2013 simulator (ribbon, formatting, tables, find and replace, page
  setup). Answers are marked automatically, with the same rules as the full application.
- **English Excel efficiency:** an interactive Excel 2013 grid with formulas, formatting, borders and the fill handle,
  marked automatically.
- **Papers:**
  - RSSB's official sample questions, typed in from the official document and labelled as such.
  - Full-length practice papers written for the app.
  - 120 ranked **MODEL PAPER** sets: 10 each at Medium, Hard and Extreme for Hindi typing, English typing, Word and
    Excel. Every Word and Excel set is tested to be doable to full marks with this edition's own evaluator.
  - A fixed set of 32 **model papers**, generated in the official pattern and always labelled MODEL PAPER.
  - There are **no previous-year papers**: RSSB has not published the Phase-II passages or files.
- **Full examination:** all four papers in order, each with its own 10-minute clock that keeps running through a
  refresh. Each paper is submitted automatically when its time runs out, then you see a preview and confirm it. A
  result sheet out of 100 follows.
- **Practice page:** one page per paper with the Medium, Hard and Extreme sets, the official sample and the other
  papers for it.
- **Typing tests:** numbered English and Hindi tests with a choice of time (1 to 20 minutes or no limit) and Backspace
  rule (current word only, as in the RSSB test, free, or off), and a result sheet with mistakes. Hindi can be practised
  on DevLys 010 (the RSSB test), Kruti Dev, Mangal (Remington GAIL) or Mangal (InScript); the text is always marked
  as DevLys 010 keystrokes. A mock exam always uses DevLys and the RSSB Backspace rule.
- **Home, progress and history:** saved attempts, marks per paper, typing speed and accuracy, weakest skills,
  and weekly progress. Everything is calculated from your own attempts; nothing is estimated.
- **Appearance:** sidebar or top bar, brightness, accent colour and text size, saved in this browser.
- **Backup:** download all your data as one JSON file, then restore it (replace or merge) on any browser or computer.

## How it differs from the full application

| | Full application (`frontend/` + `backend/`) | This edition (`static-app/`) |
|---|---|---|
| Hosting | ASP.NET Core API + database | Any static host (GitHub Pages) |
| Accounts | Registration, sign-in, password reset | None: one candidate per browser |
| Data | Server database | This browser (IndexedDB + localStorage), with JSON backup |
| Marking | C# engines on the server | The same rules in TypeScript, checked against shared test vectors generated from the C# code |
| Model papers | Generated on demand | A fixed set of 32 bundled papers (8 of each kind) |
| Confirmation after each exam paper | Password | A click (there is no account password) |
| Full exam | Any paper with the right number | Full-length (25-mark) papers only, so the total is always 100 |
| Learning centre, admin panel | Yes | No |

## Where your data is kept

- Attempts are stored in the browser's IndexedDB (database `ldc-static`), and your name and settings in
  localStorage. Everything stays on this device; nothing is uploaded.
- Data survives closing the tab and refreshing. It is lost if you clear the site's data, use a private window, or
  switch to another browser or computer.
- Go to **Settings → Download backup (JSON)** regularly. **Restore from a backup** brings it back. *Replace* makes
  this browser identical to the file; *Add* merges it with what is already there.
- When you start your first attempt, the app asks the browser to keep its storage persistent, so the browser does not
  clear it to free space. Some browsers ask you to allow this.

## Run it locally

Prerequisite: Node.js 22 or newer.

```bash
cd static-app
npm ci
npm run dev          # http://localhost:5183/
```

Other commands:

```bash
npm test             # unit tests (typing and Word/Excel engines, local data layer, backup)
npm run lint
npm run build        # production build in dist/ (also writes dist/404.html, see below)
npm run e2e          # end-to-end tests of the production build under /ldc-practice-lab/
```

`npm run e2e` needs a Playwright browser: run `npx playwright install chromium` once, or set `PW_CHANNEL=msedge` (or
`chrome`) to use an installed browser.

To try a production build the way GitHub Pages serves it:

```bash
VITE_BASE=/ldc-practice-lab/ npm run build
node scripts/serve-pages.mjs dist 4199 /ldc-practice-lab/   # http://localhost:4199/ldc-practice-lab/
```

## Deploy to GitHub Pages

The workflow [`.github/workflows/static-pages.yml`](../.github/workflows/static-pages.yml) runs the lint and unit
tests, builds the app and publishes it. It runs on every push to `feature/ldc-static-pages` that changes
`static-app/`, and can also be started by hand from the Actions tab. It needs no secrets or variables.

One-time setup in the repository:

1. **Settings → Pages → Build and deployment → Source: GitHub Actions.**
2. **Settings → Environments → github-pages → Deployment branches and tags:** allow `feature/ldc-static-pages`, or
   the branch you deploy from. By default only the default branch may deploy.
3. Push to the branch, or run the workflow by hand. The site is published at
   `https://<user>.github.io/<repository>/`.

Notes:

- **Base path.** A project site is served under `/<repository>/`. The workflow sets `VITE_BASE` to that path, so the
  scripts, styles and links all include it. A `<user>.github.io` repository is served at the root (`VITE_BASE=/`).
- **Deep links and refreshes.** GitHub Pages has no rewrite rules. The build copies `index.html` to `404.html`, so a
  link such as `/<repository>/exam/…`, or a refresh on any page, loads the app, which then opens the right page. Such
  responses have HTTP status 404, which browsers ignore for this purpose.
- **One site per repository.** GitHub Pages hosts one site per repository. Deploying this edition replaces whatever
  the full application's workflow (`pages.yml`, on `main`) published, and the other way round.
- **Security.** The page carries a Content-Security-Policy that allows scripts, styles, fonts and connections only
  from the site itself.

## Updating the bundled content

`content/` holds the papers, passages, exam rules, skills and sources, exported from the full application. To
regenerate it, start the full API against an empty database with an administrator account, then run:

```bash
node scripts/export-content.mjs http://localhost:5330 admin@example.test 'the-admin-password' 8
```

This exports every published paper and the exam-cycle configuration. It also generates the fixed pool of model papers
(8 of each kind, fixed seeds, so the pool is reproducible) and gives them stable names. The generator changes over
time, so a full re-run also rewrites existing model papers that candidates may already have attempted; to add new papers
only, export into another folder and copy the new files.

Rules that RSSB has not published stay marked **"Unverified"** in the app, exactly as in the full application.
Examples: how double spaces are treated, how long the confirmation window lasts, and the SC/ST relaxation. To change a
rule, edit `content/exam-cycle.json`.

## Project layout

```
static-app/
  content/            bundled papers, passages, exam rules (JSON, exported from the full application)
  e2e/                Playwright end-to-end tests
  scripts/            export-content.mjs, serve-pages.mjs
  src/
    local/            the in-browser "server": typing, efficiency and exam services, analytics, backup, IndexedDB
    lib/api.ts        sends every request to src/local/server.ts instead of the network
    engines/          typing, formula and Word/Excel evaluation engines
    features/, pages/ the user interface (shared with the full application)
```

## Licence

The code and the original practice content are released under the [MIT License](../LICENSE). The official RSSB sample
questions (`content/papers/rssb-2026-official-sample-*.json`) are not covered by that licence. They reproduce sample
questions published by the board, which remains their owner. Their source is cited in `content/sources.json`. The
DevLys 010 font is not included, because its redistribution licence could not be confirmed. Install it from the RSSB
official mock-test portal.
