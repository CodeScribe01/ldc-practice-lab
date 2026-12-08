/**
 * Ranked practice sets: every paper has Medium, Hard and Extreme sets of model papers (10 per level when complete).
 * A set is a published MODEL PAPER (never a previous-year paper) whose slug ends in "-<level>-<NN>" and whose
 * difficulty is that level, e.g. "model-word-hard-03". Everything else for the paper (official samples, practice
 * passages, older model sets, the user's own generated papers) is listed separately as "More papers".
 */
import type { PaperListItem } from '../../lib/types.ts'

export type Level = 'medium' | 'hard' | 'extreme'
export const LEVELS: readonly Level[] = ['medium', 'hard', 'extreme']

export const levelLabel: Record<Level, string> = { medium: 'Medium', hard: 'Hard', extreme: 'Extreme' }

/** Colour classes per level (tokens --c-lv-*). */
export const levelText: Record<Level, string> = { medium: 'text-lv-medium', hard: 'text-lv-hard', extreme: 'text-lv-extreme' }
export const levelBg: Record<Level, string> = { medium: 'bg-lv-medium', hard: 'bg-lv-hard', extreme: 'bg-lv-extreme' }
export const levelSoft: Record<Level, string> = { medium: 'bg-lv-medium-soft', hard: 'bg-lv-hard-soft', extreme: 'bg-lv-extreme-soft' }

/** Share of a level's sets to clear before the next level is recommended. */
export const LEVEL_TARGET = 0.7

export type PaperKey = 'hi' | 'en' | 'word' | 'excel'
export const PAPER_KEYS: readonly PaperKey[] = ['hi', 'en', 'word', 'excel']

export interface PaperInfo {
  key: PaperKey
  number: 1 | 2 | 3 | 4
  name: string
  short: string
  kind: 'typing' | 'efficiency'
  /** Query string for GET /papers. */
  query: string
  levels: Record<Level, string>
}

export const PAPERS: Record<PaperKey, PaperInfo> = {
  hi: {
    key: 'hi',
    number: 1,
    name: 'Hindi typing',
    short: 'Hindi',
    kind: 'typing',
    query: 'kind=typing&language=hi',
    levels: {
      medium: 'Office notices and circulars in plain Hindi. Few conjuncts.',
      hard: 'Conjunct-heavy words, dates and figures in longer sentences.',
      extreme: 'Legal and revenue language: half-letters, nukta, rare conjuncts and figures in every line.',
    },
  },
  en: {
    key: 'en',
    number: 2,
    name: 'English typing',
    short: 'English',
    kind: 'typing',
    query: 'kind=typing&language=en',
    levels: {
      medium: 'Everyday office prose with common words.',
      hard: 'Dates, amounts, hyphens and long sentences.',
      extreme: 'Legal and financial text: citations, abbreviations, brackets and figures throughout.',
    },
  },
  word: {
    key: 'word',
    number: 3,
    name: 'Word (Hindi efficiency)',
    short: 'Word',
    kind: 'efficiency',
    query: 'kind=efficiency&application=word',
    levels: {
      medium: 'One step per task: font, alignment, indents and spacing, page size, orientation, colour or border, header or footer text, a simple table.',
      hard: 'Two steps per task: margins, header and footer with alignment, page numbers, indents with spacing, word formatting, Replace All, table borders and shading.',
      extreme: 'Three or more steps per task, in Hindi only as in the real paper: landscape pages with margins, header with page numbers, paragraph layout in cm and pt, superscript words, table borders.',
    },
  },
  excel: {
    key: 'excel',
    number: 4,
    name: 'Excel (English efficiency)',
    short: 'Excel',
    kind: 'efficiency',
    query: 'kind=efficiency&application=excel',
    levels: {
      medium: 'Home-tab formatting with SUM, AVERAGE, MAX or MIN and a text function (UPPER, LOWER, PROPER).',
      hard: 'Every formatting and page-setup task, plus column totals, a percentage with ROUND and an absolute ($) reference, and IF.',
      extreme: 'The harder formatting and page-setup tasks, plus a percentage over an absolute SUM range, nested IF and IF with AND/OR.',
    },
  },
}

/** localStorage: the paper practised last, and practice vs exam-conditions mode. */
export const LAST_PAPER_KEY = 'ldc.practicePaper'
export const MODE_KEY = 'ldc.practiceMode'

export const isPaperKey = (v: string | undefined): v is PaperKey => !!v && (PAPER_KEYS as readonly string[]).includes(v)

const SET_SLUG = /-(medium|hard|extreme)-(\d{1,3})$/

export interface PracticeSet {
  paper: PaperListItem
  level: Level
  number: number
  state: 'cleared' | 'tried' | 'new'
}

export function setState(p: PaperListItem): PracticeSet['state'] {
  if (p.bestMarks != null && p.bestMarks >= p.qualifyingMarks) return 'cleared'
  return p.attempts > 0 ? 'tried' : 'new'
}

/** The ranked set this paper is, or null if it is not one. */
export function asSet(p: PaperListItem): PracticeSet | null {
  const m = SET_SLUG.exec(p.slug)
  if (!m || p.paperType !== 'Model' || p.isGenerated || p.difficulty !== m[1]) return null
  return { paper: p, level: m[1] as Level, number: Number(m[2]), state: setState(p) }
}

export interface LevelGroup {
  level: Level
  sets: PracticeSet[]
  cleared: number
  tried: number
}

export interface Grouped {
  levels: LevelGroup[]
  /** Papers that are not ranked sets, in the order given. */
  others: PaperListItem[]
}

export function groupPapers(papers: PaperListItem[]): Grouped {
  const byLevel: Record<Level, PracticeSet[]> = { medium: [], hard: [], extreme: [] }
  const others: PaperListItem[] = []
  for (const p of papers) {
    const s = asSet(p)
    if (s) byLevel[s.level].push(s)
    else others.push(p)
  }
  return {
    levels: LEVELS.map((level) => {
      const sets = byLevel[level].sort((a, b) => a.number - b.number)
      return { level, sets, cleared: sets.filter((s) => s.state === 'cleared').length, tried: sets.filter((s) => s.state !== 'new').length }
    }),
    others,
  }
}

/** Sets to clear in a level before moving on (7 of 10). */
export const targetFor = (g: LevelGroup) => Math.ceil(g.sets.length * LEVEL_TARGET)

/**
 * The level to work on: the first one (Medium → Hard → Extreme) where fewer than 70% of the sets are cleared.
 * When every level is past that, the hardest level with sets. Null when there are no sets at all.
 */
export function recommendedLevel(levels: LevelGroup[]): Level | null {
  const withSets = levels.filter((g) => g.sets.length > 0)
  if (withSets.length === 0) return null
  return (withSets.find((g) => g.cleared < targetFor(g)) ?? withSets[withSets.length - 1]).level
}

export interface NextSet {
  set: PracticeSet
  /** "start": never tried; "retry": tried, not yet cleared; "redo": every set is cleared, this is the lowest. */
  reason: 'start' | 'retry' | 'redo'
}

/** Within a level: the first untried set, else the weakest uncleared one, else the lowest-scoring cleared one. */
export function nextSet(g: LevelGroup): NextSet | null {
  if (g.sets.length === 0) return null
  const fresh = g.sets.find((s) => s.state === 'new')
  if (fresh) return { set: fresh, reason: 'start' }
  const best = (s: PracticeSet) => s.paper.bestMarks ?? -1
  const tried = g.sets.filter((s) => s.state === 'tried')
  if (tried.length > 0) return { set: tried.reduce((a, b) => (best(b) < best(a) ? b : a)), reason: 'retry' }
  return { set: g.sets.reduce((a, b) => (best(b) < best(a) ? b : a)), reason: 'redo' }
}

export const setLabel = (n: number) => `Set ${String(n).padStart(2, '0')}`

/** Best marks over the full-length papers in the list (same maximum as the real paper), or null. */
export function bestOf(papers: PaperListItem[], fullMarks: number): number | null {
  let best: number | null = null
  for (const p of papers) if (p.bestMarks != null && p.maxMarks === fullMarks && (best == null || p.bestMarks > best)) best = p.bestMarks
  return best
}
