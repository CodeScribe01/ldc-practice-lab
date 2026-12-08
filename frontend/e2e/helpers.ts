import { expect, type APIRequestContext, type Page } from '@playwright/test'

/** Same values as the Admin__* environment in playwright.config.ts. */
export const E2E_ADMIN = { email: 'admin@e2e.test', password: 'e2e-admin-pass1' }

export const uniqueEmail = (prefix = 'cand') => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@e2e.test`

/** Registers a new candidate through the UI and lands on the dashboard. */
export async function registerCandidate(page: Page, name = 'E2E Candidate') {
  const email = uniqueEmail()
  const password = 'practice123'
  await page.goto('/register')
  await page.getByLabel('Your name').fill(name)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByLabel('Confirm password').fill(password)
  await page.getByRole('button', { name: /create account|register|sign up/i }).click()
  await page.waitForURL((u) => !u.pathname.startsWith('/register'))
  return { email, password }
}

/** A signed-in API client for the administrator (cookies + CSRF header), through the Vite proxy. */
export async function adminApi(request: APIRequestContext) {
  const token = async () => ((await (await request.get('/api/auth/csrf')).json()) as { token: string }).token
  const login = await request.post('/api/auth/login', { data: { ...E2E_ADMIN, rememberMe: false }, headers: { 'X-XSRF-TOKEN': await token() } })
  expect(login.status(), await login.text()).toBe(200)
  const csrf = await token()
  return {
    get: async <T>(path: string) => {
      const r = await request.get('/api' + path)
      expect(r.status(), await r.text()).toBe(200)
      return (await r.json()) as T
    },
    post: async <T>(path: string, data: unknown) => {
      const r = await request.post('/api' + path, { data, headers: { 'X-XSRF-TOKEN': csrf } })
      expect(r.status(), await r.text()).toBe(200)
      return (await r.json()) as T
    },
  }
}

/**
 * Short copies of four full-length papers for the full-exam test (20-second clocks), imported through the admin API.
 * They are practice fixtures in the throw-away e2e database, labelled as such. (The exam takes full-length papers
 * only, so Word and Excel come from the seeded 25-mark model papers, not the 5-mark official samples.)
 */
export async function importShortExamPapers(request: APIRequestContext, seconds = 20) {
  const admin = await adminApi(request)
  const sources = ['practice-hi-exam-01', 'practice-en-exam-01', 'model-word-set-01', 'model-excel-set-01']
  const slugs: string[] = []
  for (const slug of sources) {
    const paper = await admin.get<Record<string, unknown>>(`/admin/papers/${slug}`)
    const copy: Record<string, unknown> = {
      ...paper,
      slug: `e2e-short-${slug}`,
      title: `E2E short copy of ${String(paper.title)}`,
      durationSeconds: seconds,
      paperType: 'Practice',
      authenticity: 'PracticeExercise',
      authenticityNotes: 'Automated-test fixture with a shortened clock.',
    }
    if (copy.passage && typeof copy.passage === 'object') copy.passage = { ...(copy.passage as object), slug: `e2e-short-${(copy.passage as { slug: string }).slug}` }
    const [report] = await admin.post<Array<{ imported: boolean; errors: string[] }>>('/admin/papers/import?overwrite=true', copy)
    expect(report.imported, JSON.stringify(report)).toBe(true)
    slugs.push(copy.slug as string)
  }
  return { hindi: slugs[0], english: slugs[1], word: slugs[2], excel: slugs[3] }
}
