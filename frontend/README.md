# LDC Practice Lab — frontend

React 19 + TypeScript + Vite. See the [main README](../README.md) for setup, configuration and tests.

```bash
npm install
npm run dev        # http://localhost:5173, proxies /api to the API on :5278 (override with LDC_API_URL)
npm test           # vitest
npm run lint       # oxlint
npm run build      # type-check and build to dist/
npm run e2e        # Playwright, against a fresh API database
```

Build-time settings, used by the GitHub Pages workflow (`.github/workflows/pages.yml`, see [docs/deployment.md](../docs/deployment.md)):

| Variable | Default | Purpose |
|---|---|---|
| `VITE_API_BASE_URL` | empty (same origin) | Address of an API on another site, e.g. `https://api.example.com`. Requests then go there with credentials, and the build adds a Content-Security-Policy `<meta>` tag that allows it. |
| `VITE_BASE` | `/` | Path the app is served under, e.g. `/ldc-practice-lab/` for a Pages project site |
