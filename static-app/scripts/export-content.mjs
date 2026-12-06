// Regenerates static-app/content/ from the full application's API, so the static app ships the same papers, passages
// and exam rules as the server version. Run it against a fresh API instance (any port) with an administrator account:
//
//   node scripts/export-content.mjs http://localhost:5330 admin@example.test 'admin-password' [models-per-kind]
//
// It exports every paper (official samples, practice papers), generates a fixed pool of model papers with the API's
// generator (fixed seeds, so the pool is reproducible) and writes passages, the active exam cycle, skills and sources.
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const [base, email, password, perKindArg] = process.argv.slice(2)
if (!base || !email || !password) {
  console.error('usage: node scripts/export-content.mjs <api-base-url> <admin-email> <admin-password> [models-per-kind]')
  process.exit(1)
}
const modelsPerKind = Number(perKindArg ?? 8)
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'content')

let cookies = ''
let token = ''
async function call(method, path, body) {
  const res = await fetch(base + '/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json', Cookie: cookies, ...(token ? { 'X-XSRF-TOKEN': token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  for (const c of res.headers.getSetCookie?.() ?? []) {
    const pair = c.split(';')[0]
    const name = pair.split('=')[0]
    cookies = [...cookies.split('; ').filter((x) => x && !x.startsWith(name + '=')), pair].join('; ')
  }
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${await res.text()}`)
  return res.status === 204 ? null : res.json()
}
const csrf = async () => (token = (await call('GET', '/auth/csrf')).token)
const save = async (file, data) => {
  await mkdir(dirname(join(out, file)), { recursive: true })
  await writeFile(join(out, file), JSON.stringify(data, null, 2) + '\n', 'utf8')
}

await csrf()
await call('POST', '/auth/login', { email, password, rememberMe: false })
await csrf()

await rm(join(out, 'papers'), { recursive: true, force: true })
await rm(join(out, 'model-papers'), { recursive: true, force: true })

// Papers from content/ (official samples, practice papers built from exam-length passages).
const papers = await call('GET', '/admin/papers?generated=false')
for (const p of papers.filter((x) => x.isPublished && x.isActive)) {
  await save(`papers/${p.slug}.json`, await call('GET', `/admin/papers/${p.slug}`))
}
console.log(`papers: ${papers.length}`)

// A fixed pool of model papers per kind (seeds 1..N). Slugs are made stable (the API appends the user id).
// Generated passages are renamed the same way, so no account id ends up in the bundled content.
const kinds = ['typing-hi', 'typing-en', 'word', 'excel']
const passageSlugs = new Map()
for (const kind of kinds) {
  for (let seed = 1; seed <= modelsPerKind; seed++) {
    const { slug } = await call('POST', '/model-papers', { kind, difficulty: 'standard', seed })
    const json = await call('GET', `/admin/papers/${slug}`)
    json.slug = `model-${kind}-${String(seed).padStart(2, '0')}`
    delete json.generatedFor
    if (json.passage) {
      passageSlugs.set(json.passage.slug, `${json.slug}-passage`)
      json.passage.slug = `${json.slug}-passage`
    }
    await save(`model-papers/${json.slug}.json`, json)
  }
}
console.log(`model papers: ${kinds.length * modelsPerKind}`)

const passages = []
for (const language of ['hi', 'en']) {
  for (const p of await call('GET', `/passages?language=${language}`)) {
    const full = await call('GET', `/passages/${p.slug}`)
    if (/^model-typing-/.test(full.slug) && !passageSlugs.has(full.slug)) continue // left over from an earlier run
    full.slug = passageSlugs.get(full.slug) ?? full.slug
    passages.push(full)
  }
}
await save('passages.json', passages)
console.log(`passages: ${passages.length}`)

await save('exam-cycle.json', await call('GET', '/exam-cycle'))
await save('skills.json', await call('GET', '/skills'))
await save('sources.json', await call('GET', '/admin/sources'))
console.log('exam cycle, skills, sources written to', out)
