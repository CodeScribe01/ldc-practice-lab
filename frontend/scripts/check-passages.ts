/**
 * Read-only check of typing passages (writes nothing): JSON shape, word counts, plain ASCII for English, DevLys 010
 * conversion for Hindi (typeable without Alt, decodes back to the same text), and phrases shared with other passages.
 *
 *   node --experimental-strip-types --no-warnings scripts/check-passages.ts ../content/passages/hi/hi-hard-01.json [...]
 *   (no arguments: every passage)
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { devlysToUnicode, isTypeable, unicodeToDevlys } from '../src/engines/devlys/index.ts'

const here = path.dirname(fileURLToPath(import.meta.url))
const contentRoot = path.resolve(here, '../../content')
const all = ['hi', 'en'].flatMap((l) =>
  fs
    .readdirSync(path.join(contentRoot, 'passages', l))
    .filter((f) => f.endsWith('.json'))
    .map((f) => path.join(contentRoot, 'passages', l, f)),
)
const targets = process.argv.slice(2).length ? process.argv.slice(2).map((f) => path.resolve(f)) : all

let errors = 0
const fail = (f: string, msg: string) => {
  errors++
  console.error(`ERROR ${path.basename(f)}: ${msg}`)
}
const words = (t: string) => t.trim().split(/\s+/).filter(Boolean)
const LEVEL = /^(hi|en)-(medium|hard|extreme)-\d\d$/
const lengths: Record<string, Record<string, [number, number]>> = {
  en: { beginner: [100, 180], intermediate: [220, 300], advanced: [500, 500] },
  hi: { beginner: [80, 150], intermediate: [180, 260], advanced: [400, 400] },
}

function read(file: string) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (e) {
    fail(file, `not valid JSON (${(e as Error).message})`)
    return null
  }
}

// 8-word phrases of every passage, to find text repeated across passages.
const shingles = new Map<string, Set<string>>()
const key = (ws: string[]) => ws.join(' ').toLowerCase().replace(/[^\p{L}\p{M}\p{N} ]/gu, '')
for (const file of all) {
  const p = read(file)
  if (!p) continue
  const w = words(p.text ?? '')
  for (let i = 0; i + 8 <= w.length; i++) {
    const k = key(w.slice(i, i + 8))
    if (!shingles.has(k)) shingles.set(k, new Set())
    shingles.get(k)!.add(path.basename(file, '.json'))
  }
}

for (const file of targets) {
  const p = read(file)
  if (!p) continue
  const lang = path.basename(path.dirname(file))
  const slug = path.basename(file, '.json')
  for (const field of ['slug', 'language', 'title', 'difficulty', 'topic', 'authenticity', 'source', 'text']) {
    if (typeof p[field] !== 'string' || !p[field].trim()) fail(file, `missing "${field}"`)
  }
  if (p.slug !== slug) fail(file, `slug must be the file name (${slug})`)
  if (p.language !== lang) fail(file, `language must be ${lang}`)
  if (p.authenticity !== 'PracticeExercise') fail(file, 'authenticity must be PracticeExercise')
  if (LEVEL.test(slug) && p.difficulty !== 'advanced') fail(file, 'medium/hard/extreme sets are exam length: difficulty must be "advanced"')
  const range = lengths[lang]?.[p.difficulty]
  const n = words(p.text ?? '').length
  if (!range) fail(file, `difficulty must be beginner, intermediate or advanced`)
  else if (n < range[0] || n > range[1]) fail(file, `${p.difficulty} passage needs ${range[0] === range[1] ? `exactly ${range[0]}` : `${range[0]}–${range[1]}`} words, has ${n}`)
  if (/\n/.test(p.text ?? '')) fail(file, 'text must be one paragraph (no line breaks)')
  if (/ {2,}/.test(p.text ?? '')) fail(file, 'double spaces in text')

  if (lang === 'en') {
    const bad = (p.text ?? '').match(/[^\x20-\x7E]/g)
    if (bad) fail(file, `English text must be plain ASCII (found ${[...new Set(bad)].join(' ')}; use ' " - and Rs.)`)
  } else {
    const r = unicodeToDevlys(p.text ?? '')
    for (const pr of r.problems) fail(file, `${pr.message} near "${p.text.slice(Math.max(0, pr.index - 8), pr.index + 8)}"`)
    if (!isTypeable(r.text)) fail(file, 'DevLys text needs Alt keys')
    if (devlysToUnicode(r.text) !== p.text.normalize('NFD').replace(/[‌‍]/g, '')) fail(file, 'DevLys text does not decode back to the original')
    if (r.approximations.length) console.warn(`WARN ${slug}: approximated clusters ${r.approximations.join(' ')}`)
    if (words(r.text).length !== n) fail(file, 'word count changes in DevLys')
    if (/[a-zA-Z]/.test(p.text ?? '')) fail(file, 'Hindi text must not contain Latin letters')
  }

  const w = words(p.text ?? '')
  const shared = new Set<string>()
  for (let i = 0; i + 8 <= w.length; i++) {
    for (const other of shingles.get(key(w.slice(i, i + 8))) ?? []) if (other !== slug) shared.add(other)
  }
  if (shared.size) fail(file, `repeats 8-word phrases of ${[...shared].join(', ')}`)
  if (!errors) console.log(`ok ${slug}: ${n} words`)
}

console.log(`${targets.length} file(s) checked, ${errors} error(s).`)
process.exit(errors ? 1 : 0)
