# LDC Practice Lab

A practice application for the **Rajasthan Staff Selection Board (RSSB) LDC / Junior Assistant Phase-II** (typing and computer efficiency) test. It simulates the four papers:

| # | Paper | Time | Marks | Marking |
|---|-------|------|-------|---------|
| 1 | Hindi typing (DevLys 010) | 10 min | 25 | 0.0625 per correct word (400-word passage) |
| 2 | English typing | 10 min | 25 | 0.05 per correct word (500-word passage) |
| 3 | Hindi efficiency (MS Word 2013) | 10 min | 25 | per question |
| 4 | English efficiency (MS Excel 2013) | 10 min | 25 | per question |

You need 9 marks in **each** paper to qualify. The rules come from RSSB's own notice and its official mock-test instructions. [docs/official-exam-spec.md](docs/official-exam-spec.md) records each rule with its source. Rules that RSSB has not published are configurable and are marked **"Unverified"** in the app. Examples: how double spaces are treated, how long the confirmation window lasts, and the SC/ST relaxation.

> **Not affiliated with RSSB.** This is an independent practice tool. Where it differs from an official RSSB notification, the notification is correct. No previous-year Phase-II paper is included, because RSSB has not published one. Every paper is labelled with where it comes from: official original, verified transcription, model paper or independent practice.

> **Static edition.** [`static-app/`](static-app/README.md) is a lightweight edition that runs entirely in the
> browser, with no server, database or sign-in, and is published on GitHub Pages. See its README for what it keeps
> and how to deploy it.

## What it does

- **Accounts:** ASP.NET Core Identity with hashed passwords, Candidate and Administrator roles, password reset by email, and account lockout after 5 failed sign-ins.
- **Typing:**
  - Four modes: learning (with on-screen keyboard and finger hints), practice, timed and exam.
  - Official key rules: Backspace works only within the current word; Alt/Ctrl and paste are blocked; no early submission in exam mode.
  - Hindi is typed as raw DevLys 010 keystrokes, exactly as in the exam: `केवल` = `dsoy`.
  - Results are marked by a word-alignment evaluator. It reports correct, incorrect, missed and extra words, spacing and repeated words, and matra and case errors.
  - **Typing tests** (`/typing/hi`, `/typing/en`): a numbered series of original passages (beginner, intermediate and exam length; the exam-length Medium/Hard/Extreme sets are also the MODEL PAPER sets on the Practice page). Settings kept per device: test length (1–20 minutes or no limit), Backspace (current word only as in the RSSB test, free, or off), highlighting of the current word, live right/wrong colours, live speed and text size. "RSSB exam conditions" overrides them all with the examination's rules.
  - **Hindi keyboards for practice:** DevLys 010 (the RSSB test), Kruti Dev 010 (same keys and letters, Kruti Dev font), and Mangal (Unicode) with Remington (GAIL) or InScript. Whatever the keyboard, the typed text is stored as DevLys 010 keystrokes and marked by the same evaluator. GAIL keys are translated to the DevLys key of the same character (three GAIL keys, `(`, `)` and `*`, have no DevLys key without Alt and are refused); InScript words are typed in Unicode order and converted word by word. Exam mode and the full examination always use DevLys 010.
  - Each result shows the official RSSB marks and, separately, a typing-test sheet labelled as a practice measure: gross and net speed, full and half mistakes (full: wrong, missed, extra or repeated word; half: spacing, capital letters, punctuation), error % and a word-by-word comparison.
  - Drills for each key group.
- **Word 2013 simulator:**
  - Ribbon with Home, Insert, Design, Page Layout, Review, View and Table Tools.
  - Hindi documents, with a DevLys input switch in the dialogs.
  - The document model is saved and marked on the server, question by question.
- **Excel 2013 simulator:**
  - A real formula engine with references, ranges and the common functions, plus fill handle, Format Cells, Page Setup and number formats.
  - Totals typed in as numbers earn no formula marks.
- **Efficiency-test restrictions:** cut, copy, paste, right click, Select All and the function keys are blocked; Undo still works. Formatting a question did not ask for voids the marks for that paragraph or table (configurable).
- **Full examination simulation:**
  - Instructions, peripheral check and an optional practice test.
  - The four papers in the official order, each with its own server-side clock. There is no pause, and each paper submits automatically when time runs out.
  - After each paper, a preview and password confirmation; at the end, the "Your files uploaded successfully" screen and a result sheet.
- **Paper library:** filters, an authenticity label on every paper, and a model-paper generator; generated papers are always labelled MODEL PAPER.
- **Learning centre:** lessons on typing, Word and Excel, in English and Hindi, with practice exercises marked by the same evaluators.
- **Home, practice levels, progress and history:**
  - Home shows the days to the configured exam window, each paper's latest marks against its qualifying mark, and the next set to practise.
  - Practice groups each paper's model-paper sets into Medium, Hard and Extreme levels; a set counts as cleared at the qualifying mark.
  - Word and Excel have 10 ranked MODEL PAPER sets per level (`model-word-medium-01` … `model-excel-extreme-10`), in the 25-mark pattern of the real papers and built on this app's own texts and datasets. Medium: one step per task (Excel: Home-tab formatting, SUM/AVERAGE/MAX/MIN and a text function). Hard: two steps per task (Excel: a percentage with ROUND and an absolute reference, and IF). Extreme: three or more steps, Word in Hindi only (Excel: nested IF, and IF with AND/OR). The levels are this app's own, not an RSSB classification. They stay within what the simulators do (no merged cells, sorting, SUMIF or VLOOKUP), and a test does every set to full marks.
  - Everything is built only from your real attempts; no chart shows invented values.
- **Saving your work:**
  - Every change is saved to the server, and to IndexedDB in the browser when offline. It is sent again when the connection returns.
  - Deadlines are stored on the server, so reloading the page or closing the browser does not stop the clock.
  - Submitting twice cannot create two results.
- **Admin panel:** overview; papers (JSON editor, validation, preview marking, publish); PDF text extraction for transcription; passages; lessons; sources; exam-cycle rules; users and roles.
- **Display:**
  - Light and dark themes; sidebar or top-bar navigation; responsive layout.
  - Settings → Appearance sets the brightness of the light theme, the accent colour, text size, density and motion. These are stored on the device; test screens keep the exam's own sizes.
  - A notice tells touch-only devices that the test needs a physical keyboard.

## Architecture

```
frontend/   React 19 + TypeScript + Vite + Tailwind CSS 4, TanStack Query, React Router, Recharts
  src/engines/typing    TypeScript port of the typing evaluator (live feedback; identical to C#, checked by shared vectors)
  src/engines/formula   Excel formula engine (parser, evaluator, functions)
  src/features/         typing, word, excel, efficiency, exam, library, learn, analytics, admin
backend/
  src/LdcApp.Core       Pure evaluation logic: typing alignment, DevLys mapping, Word and Excel marking
  src/LdcApp.Api        ASP.NET Core minimal API, EF Core (SQLite or SQL Server), Identity, seeding
  tests/                xUnit: LdcApp.Core.Tests (evaluators) and LdcApp.Api.Tests (HTTP integration)
content/    Seed content: exam-cycle rules, official sample papers, passages, lessons, sources (JSON)
shared/     Test vectors shared by the C# and TypeScript evaluators
docs/       Official exam specification and the content format
```

The API marks every submission from the saved document, workbook or typed text. The browser's live feedback runs the same algorithm, and the shared test vectors (`shared/test-vectors/typing-cases.json`) keep the two identical.

## Prerequisites

- .NET SDK 10 (see `global.json`)
- Node.js 22 or newer, with npm
- For the end-to-end tests: Playwright browsers (`npx playwright install chromium`), or an installed Edge or Chrome
- Optional: SQL Server 2019 or newer. SQLite is used by default and needs no installation.

## Getting started (development)

```bash
# 1. Backend: restore and run. The database is created and seeded on first start.
cd backend/src/LdcApp.Api
# Set the first administrator (use your own values; never commit them):
#   PowerShell:  $env:Admin__Email="you@example.com"; $env:Admin__Password="a-long-password-1"
#   bash:        export Admin__Email=you@example.com Admin__Password=a-long-password-1
dotnet run --launch-profile http        # http://localhost:5278

# 2. Frontend (second terminal)
cd frontend
npm install
npm run dev                              # http://localhost:5173 (proxies /api to :5278)
```

Open http://localhost:5173, create a candidate account, or sign in with the administrator you configured. The administrator account is created, or given the Administrator role, at startup only when `Admin__Email` and `Admin__Password` are set. No default credentials exist.

### DevLys 010 font

Hindi typing uses the **DevLys 010** font. Its licence for redistribution could not be confirmed, so **it is not bundled**. Candidates either install it themselves (it is offered on RSSB's official mock-test portal) or load the `.ttf` file once on the Settings page. An installed Kruti Dev 010 font also works: it draws the same keys as the same letters. Kruti Dev 010 is not bundled either. The file stays in their browser only. Without the font, the app still accepts and marks the DevLys keystrokes and shows a Unicode reading next to each word. It never silently changes the method to Unicode or InScript typing: the Mangal keyboards are a separate practice choice, named on the test screen and the result, and never used in exam mode.

## Configuration

All settings can be given in `appsettings.json`, `appsettings.Local.json` (ignored by git) or environment variables. In environment variables, `__` stands for `:`.

| Setting | Default | Purpose |
|---------|---------|---------|
| `Admin__Email`, `Admin__Password`, `Admin__DisplayName` | empty | First administrator, created at startup. The password needs at least 8 characters, a lowercase letter and a digit. |
| `Database__Provider` | `Sqlite` | `Sqlite` or `SqlServer` |
| `ConnectionStrings__Sqlite` | `Data Source=App_Data/ldcapp.db` | SQLite file. A relative path is resolved from the API folder. |
| `ConnectionStrings__SqlServer` | empty | Required when the provider is `SqlServer` |
| `Database__MigrateOnStartup` | `true` | Applies EF Core migrations at startup |
| `App__PublicUrl` | request host | Base URL of the web app in password-reset links. Required when the frontend is hosted elsewhere, e.g. `https://<user>.github.io/<repository>` |
| `Cors__AllowedOrigins` | empty | Origins of a frontend hosted on another site (GitHub Pages), e.g. `https://<user>.github.io`. Enables CORS with credentials for exactly these origins and makes the cookies `SameSite=None; Secure; Partitioned`. See [docs/deployment.md](docs/deployment.md). |
| `Proxy__TrustForwardedHeaders` | `true` with `Cors__AllowedOrigins`, else `false` | Trust the hosting proxy's `X-Forwarded-Proto`/`-For` (HTTPS detection, client IP for rate limits) |
| `DataProtection__KeysPath` | framework default | Folder for the keys that protect sign-in cookies and tokens; put it on persistent storage |
| `Email__From`, `Email__Smtp__Host`, `__Port`, `__User`, `__Password`, `__EnableSsl` | no SMTP | Without an SMTP host, emails are written to the log and to `App_Data/outbox/` (`Email__OutboxPath` changes the folder). |
| `Content__Path` | `content/` found automatically | Folder of seed content |
| `Content__SeedModelPapers` | `true` | Seeds the generated model papers (a few mixed sets and the 60 ranked Word/Excel sets), labelled MODEL PAPER |
| `RateLimits__AuthPerMinute` | `20` | Sign-in, registration and password requests per IP per minute |
| `Spa__RootPath` | `wwwroot` | Folder of the built frontend served by the API |

Exam rules (times, marks, the unverified policies, relaxation) are stored in the database for each exam cycle, seeded from `content/exam-cycles/`. Administrators edit them under **Admin → Exam rules**.

## Database and migrations

The project keeps separate migrations for each provider:

```bash
cd backend/src/LdcApp.Api
dotnet tool restore
# after changing the model:
dotnet ef migrations add <Name> --context SqliteAppDbContext    --output-dir Data/Migrations/Sqlite
dotnet ef migrations add <Name> --context SqlServerAppDbContext --output-dir Data/Migrations/SqlServer
```

With `Database__MigrateOnStartup=true`, the app applies pending migrations when it starts. To apply them separately instead, run `dotnet ef database update --context SqlServerAppDbContext` with the same configuration.

## Adding papers and content

- **Admin → Papers → Import JSON:** paste or upload a paper. The format is described in [docs/content-format.md](docs/content-format.md). The page validates the paper, shows the result of marking a test submission, and saves it unpublished until you publish it.
- **Admin → PDF extraction:** extracts the text from an official PDF so you can transcribe it. A transcription must be checked against the PDF before it is labelled *Verified transcription*. A transcription is never presented as the board's own PDF.
- **Previous-year papers:** add one only if you have the genuine document and the right to use it. Label it with its real source; never relabel generated questions as a previous-year paper.
- **Typing passages:** one JSON file per passage in `content/passages/{hi,en}/`. Exam-length passages must have exactly 400 (Hindi) or 500 (English) words; a passage named `hi-hard-03` (levels medium, hard, extreme) becomes the ranked MODEL PAPER set `model-hi-hard-03`. Check new files with `node --experimental-strip-types --no-warnings scripts/check-passages.ts <files>` in `frontend/` (read-only: word counts, ASCII English, DevLys conversion, phrases repeated from other passages), then run `npm run content:build` to add the DevLys keystrokes to Hindi files.
- **Seed files:** files in `content/` are loaded on startup. Only records that are missing (by slug or key) are inserted; existing ones are left as they are, so edits made in the admin panel are kept. To apply a changed seed file to an existing database, import it in the admin panel with *overwrite*.

## Tests

```bash
# Backend: evaluators, shared typing vectors, and HTTP integration tests
# (auth, CSRF, rate limits, ownership, autosave, idempotent submit, marking,
# and every ranked Word/Excel set done to full marks)
cd backend
dotnet test tests/LdcApp.Core.Tests
dotnet test tests/LdcApp.Api.Tests

# Frontend: unit and component tests (typing engine, formula engine, simulators, key rules)
cd frontend
npm test
npx tsc -p tsconfig.app.json --noEmit
npm run lint

# End-to-end: starts the API on a fresh SQLite database (:5299) and Vite (:5199)
npx playwright install chromium        # once (or: set PW_CHANNEL=msedge)
npm run e2e
```

The end-to-end suite covers:
- registration;
- English typing practice, with the official key rules and marks;
- Excel guided practice, with formula marking and blocked copy;
- a full four-paper examination: auto-submission, a reload during a paper, password confirmation and the result sheet.

For speed, the examination test uses copies of the papers with 20-second clocks.

## Production deployment

There are two ways to deploy:

- **GitHub Pages plus an API host.** The frontend is published to Pages by `.github/workflows/pages.yml`, and the API runs in the `Dockerfile` container or on Azure App Service. Step-by-step instructions are in [docs/deployment.md](docs/deployment.md).
- **One server.** The API serves the built frontend from the same origin, as described below. This works in every browser, including ones that block third-party cookies.

1. Build the frontend: `cd frontend && npm ci && npm run build`. The build goes to `frontend/dist`.
2. Publish the API: `cd backend/src/LdcApp.Api && dotnet publish -c Release -o ../../../publish`.
3. Copy `frontend/dist` to `publish/wwwroot`, or set `Spa__RootPath` to its location. The API then serves the app and the API from one origin, which the strict cookies and CSRF protection need.
4. Configure:
   - `ASPNETCORE_ENVIRONMENT=Production`;
   - `Database__Provider=SqlServer` with `ConnectionStrings__SqlServer`;
   - `Admin__Email`/`Admin__Password` for the first start, which you can remove afterwards;
   - SMTP settings and `App__PublicUrl`.
5. Run it behind HTTPS (a reverse proxy or Kestrel certificates). Cookies are `HttpOnly` and `SameSite=Strict`, and are marked `Secure` when served over HTTPS.
6. Store the data-protection keys persistently with `DataProtection__KeysPath`, so sign-ins and tokens survive restarts and work across instances. Back up the database.

## Security notes

- Passwords are hashed by ASP.NET Core Identity. No credentials are hardcoded.
- Unsafe requests need the anti-forgery token (`X-XSRF-TOKEN`), and the auth endpoints are rate-limited.
- Each attempt is loaded by user ID, so candidates can read and change only their own attempts and results; other users' IDs return 404.
- Submissions are idempotent, using client keys and submission keys. Exam-mode answers and marks are hidden until the paper is over.

## Licence

The code and the original practice content are released under the [MIT License](LICENSE).

These files are not covered by that licence:

- `content/papers/rssb-2026-official-sample-word-hi.json`
- `content/papers/rssb-2026-official-sample-excel-en.json`
- `content/efficiency-material/excel-notice.json`

They reproduce sample questions and directions published by the Rajasthan Staff Selection Board (RSSB). The board remains the owner. They are included, with their source cited in `content/sources.json`, so candidates can practise them. This project is independent and not affiliated with RSSB. The DevLys 010 font is not included.
