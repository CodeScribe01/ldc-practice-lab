# Deploying: frontend on GitHub Pages, API on a .NET host

GitHub Pages serves static files only. The React app is published there by a workflow. The ASP.NET Core API and
its database run on a host that can run .NET, such as a Docker host or Azure App Service. The browser loads the
app from `https://<user>.github.io/<repository>/` and calls the API with credentials (CORS). Sign-in uses
`HttpOnly` cookies that are marked `SameSite=None; Secure; Partitioned`, and every write still needs the
anti-forgery token.

```
https://<user>.github.io/<repository>/   ──fetch (cookies + X-XSRF-TOKEN)──▶   https://<your-api-host>/api/...
        GitHub Pages (static)                                                  ASP.NET Core + SQLite or SQL Server
```

Do the steps in this order. The Pages build needs the API's address, and the API needs the Pages address.

## 1. Push the repository to GitHub

Create a repository, for example `ldc-practice-lab`, and push this code to its `main` branch. Two workflows are
included:

- `.github/workflows/ci.yml` runs the .NET and frontend tests on every push and pull request.
- `.github/workflows/pages.yml` builds and publishes the frontend. It fails with a clear message until step 3 is
  done.

## 2. Host the API

The API needs:

- HTTPS, because cross-site cookies must be `Secure`;
- persistent storage for the database and the data-protection keys.

Without persistent storage, every restart or redeploy loses all accounts and attempts, and signs everyone out.
Free tiers often lack a persistent disk, so check the provider's current plans.

### Option A: any Docker host with a volume (Render, Railway, Fly.io, a VPS…)

The `Dockerfile` at the repository root builds the API image. It stores the SQLite database, the data-protection
keys and the email outbox under `/data`, so mount a persistent volume or disk at `/data`. The container listens on
port 8080.

```sh
docker build -t ldc-api .
docker run -p 8080:8080 -v ldc-data:/data --env-file api.env ldc-api
```

On a platform, create a web service from the repository using the Dockerfile, attach a disk at `/data`, and set
the environment variables listed below.

### Option B: Azure App Service (Linux, .NET 10) with Azure SQL Database

1. Create an Azure SQL database and copy its ADO.NET connection string.
2. Publish the API with `dotnet publish backend/src/LdcApp.Api -c Release -o publish`, then copy the repository's
   `content/` folder to `publish/content`. The API finds its seed content next to the DLL.
3. Create a Linux App Service for .NET 10 and deploy the `publish` folder: zip deploy, or the Azure extension in
   VS Code.
4. Set these settings in addition to the ones below. App Service keeps data-protection keys on its own.
   - `Database__Provider=SqlServer`
   - `ConnectionStrings__SqlServer=<connection string>`

SQLite is not recommended on App Service: its `/home` share is a network file system, and SQLite's locking is
unreliable there.

### API environment variables

| Variable | Example | Why |
|---|---|---|
| `Cors__AllowedOrigins` | `https://<user>.github.io` | The Pages **origin**, with no path. Turns on CORS with credentials for this origin only, plus cross-site cookies. List several origins with commas. |
| `App__PublicUrl` | `https://<user>.github.io/<repository>` | Base of the links in password-reset emails. It must include the repository path. |
| `Admin__Email`, `Admin__Password` | your address, a strong password | Creates the first administrator at startup if that account does not exist. The password is hashed. After the account exists you can remove both variables; changing them later does not change an existing password. |
| `ASPNETCORE_ENVIRONMENT` | `Production` | The default in the container. |
| `Email__Smtp__Host`, `__Port`, `__User`, `__Password`, `Email__From` | your mail provider | Sends password-reset emails. Without SMTP, emails are only written to `/data/outbox` on the server. |
| `ConnectionStrings__Sqlite` | `Data Source=/data/ldcapp.db` | Set by the Dockerfile. |
| `DataProtection__KeysPath` | `/data/keys` | Set by the Dockerfile. Keeps sign-ins valid across restarts. |
| `Proxy__TrustForwardedHeaders` | `true` (the default when `Cors__AllowedOrigins` is set) | Uses the hosting proxy's `X-Forwarded-Proto`/`X-Forwarded-For`. HTTPS detection and per-client rate limits need these. Set it to `false` only if the API is exposed directly without a proxy. |

Check the API: `https://<your-api-host>/api/health` should return `{"status":"ok",…}`.

## 3. Configure GitHub Pages

In the repository on GitHub:

1. **Settings → Pages → Build and deployment → Source:** choose **GitHub Actions**.
2. **Settings → Secrets and variables → Actions → Variables → New repository variable:**
   - name `API_BASE_URL`;
   - value: the API's address, for example `https://ldc-api.example.com`. Use `https`, with no trailing `/api`.
3. **Actions → Deploy frontend to GitHub Pages → Run workflow**, or push a change under `frontend/`.

The site appears at `https://<user>.github.io/<repository>/`. The build:

- sets the base path to `/<repository>/`;
- copies `index.html` to `404.html` so deep links and reset links open the app;
- adds a Content-Security-Policy `<meta>` tag that allows network requests only to the app itself and to
  `API_BASE_URL`;
- leaves source maps out of the published site.

## 4. Check it

Open the site, register a candidate, and confirm:

- you stay signed in after a reload;
- a typing practice saves and shows a result;
- the administrator can sign in and see **Admin**.

If sign-in fails, open the browser's developer tools:

- **CORS error:** `Cors__AllowedOrigins` does not exactly match the origin. Use `https://<user>.github.io`, with
  no path and no trailing slash needed.
- **400 "security token" on writes:** the anti-forgery cookie was not stored. See the next section.
- **500 on `/api/auth/csrf`:** the API does not see HTTPS. Keep `Proxy__TrustForwardedHeaders` on, behind an
  HTTPS proxy.

## Browsers that block third-party cookies

`<user>.github.io` and the API host are different sites, so the session cookie is a third-party cookie. It is
marked `Partitioned` (CHIPS): browsers that partition third-party cookies, such as Chrome, Edge and Firefox,
keep it for this app. A browser that blocks third-party cookies outright will refuse it. Examples are Safari with
its default settings and any browser where a user has turned on "Block third-party cookies". In those browsers,
sign-in appears to work but the next request is signed out.

The robust fix is a custom domain that puts both on one site:

- serve the app on `https://app.example.com` (Pages supports custom domains);
- serve the API on `https://api.example.com`;
- set `Cors__AllowedOrigins=https://app.example.com`;
- set the `API_BASE_URL` variable to `https://api.example.com`.

The cookies are then first-party. Alternatively, skip Pages and let the API serve the built frontend itself, as
in the README's "Production deployment" section: one origin, `SameSite=Strict` cookies, no CORS.
