import { afterEach, describe, expect, it } from 'vitest'
import { groupPapers, nextSet, recommendedLevel, bestOf, asSet, type LevelGroup } from '../features/practice/levels.ts'
import { APPEARANCE_KEY, applyAppearance, defaultAppearance, getAppearance, parseAppearance, resetAppearance, setAppearance } from './appearance.ts'
import { countdownText, parseExamWindow, windowLabel, windowStatus } from './examWindow.ts'
import type { PaperListItem } from './types.ts'

const day = (y: number, m: number, d: number) => new Date(y, m - 1, d)

describe('parseExamWindow', () => {
  it('reads the configured RSSB wording: day lists and ranges before one month', () => {
    const w = parseExamWindow('21–24, 26, 28 and 29 December 2026')!
    expect(w.first).toEqual(day(2026, 12, 21))
    expect(w.last).toEqual(day(2026, 12, 29))
    expect(windowLabel(w)).toBe('21–29 Dec 2026')
  })
  it('reads windows across months and years, and numeric dates', () => {
    const w = parseExamWindow('21 December 2026 to 2 January 2027')!
    expect(w.first).toEqual(day(2026, 12, 21))
    expect(w.last).toEqual(day(2027, 1, 2))
    expect(parseExamWindow('2026-12-21')!.first).toEqual(day(2026, 12, 21))
    expect(parseExamWindow('21/12/2026 – 29/12/2026')!.last).toEqual(day(2026, 12, 29))
    expect(parseExamWindow('21 Dec. 2026')!.first).toEqual(day(2026, 12, 21))
  })
  it('gives up (null) rather than guessing when there is no complete date', () => {
    expect(parseExamWindow(null)).toBeNull()
    expect(parseExamWindow('December 2026')).toBeNull()
    expect(parseExamWindow('to be announced')).toBeNull()
    expect(parseExamWindow('31 February 2027')).toBeNull()
  })
  it('counts whole days to the first exam day', () => {
    const w = parseExamWindow('21–24, 26, 28 and 29 December 2026')!
    expect(windowStatus(w, new Date(2026, 11, 7, 23, 30))).toEqual({ state: 'before', days: 14 })
    expect(countdownText(windowStatus(w, day(2026, 12, 20)))).toBe('1 day to go')
    expect(windowStatus(w, day(2026, 12, 21))).toEqual({ state: 'during' })
    expect(windowStatus(w, day(2026, 12, 29))).toEqual({ state: 'during' })
    expect(windowStatus(w, day(2026, 12, 30))).toEqual({ state: 'after' })
  })
})

describe('appearance', () => {
  afterEach(() => resetAppearance())

  it('defaults to the soft (not bright white) light theme with the sidebar', () => {
    expect(parseAppearance(null)).toEqual(defaultAppearance)
    expect(defaultAppearance.brightness).toBe(2)
    expect(defaultAppearance.nav).toBe('sidebar')
  })
  it('drops unknown or broken stored values back to the defaults, one field at a time', () => {
    expect(parseAppearance('not json')).toEqual(defaultAppearance)
    expect(parseAppearance(JSON.stringify({ brightness: 9, accent: 'pink', textSize: 'large', nav: 'top' }))).toEqual({
      ...defaultAppearance,
      textSize: 'large',
      nav: 'top',
    })
  })
  it('stores changes on this device and puts them on <html>', () => {
    setAppearance({ brightness: 0, accent: 'teal', density: 'compact' })
    expect(JSON.parse(localStorage.getItem(APPEARANCE_KEY)!)).toMatchObject({ brightness: 0, accent: 'teal', density: 'compact' })
    expect(getAppearance().accent).toBe('teal')
    const root = document.documentElement
    expect(root.dataset.brightness).toBe('0')
    expect(root.dataset.accent).toBe('teal')
    expect(root.dataset.density).toBe('compact')
    resetAppearance()
    expect(localStorage.getItem(APPEARANCE_KEY)).toBeNull()
    expect(root.dataset.brightness).toBe('2')
  })
  it('applies to any element (used before the first paint by theme-init.js too)', () => {
    const el = document.createElement('div')
    applyAppearance({ ...defaultAppearance, textSize: 'larger', sidebar: 'light' }, el)
    expect(el.dataset.text).toBe('larger')
    expect(el.dataset.sidebar).toBe('light')
  })
})

let n = 0
function paper(p: Partial<PaperListItem>): PaperListItem {
  n++
  return {
    slug: `p-${n}`,
    title: `Paper ${n}`,
    year: null,
    setCode: null,
    shift: null,
    examDate: null,
    paperNumber: 3,
    language: 'hi',
    kind: 'efficiency',
    application: 'word',
    difficulty: 'standard',
    paperType: 'Model',
    authenticity: 'ModelPaper',
    authenticityNotes: null,
    durationSeconds: 600,
    maxMarks: 25,
    qualifyingMarks: 9,
    isGenerated: false,
    wordCount: null,
    source: null,
    attempts: 0,
    bestMarks: null,
    ...p,
  }
}
const set = (level: string, i: number, extra: Partial<PaperListItem> = {}) => paper({ slug: `model-word-${level}-${String(i).padStart(2, '0')}`, difficulty: level, ...extra })

describe('practice levels', () => {
  it('only counts published model papers named and marked as a level set', () => {
    expect(asSet(set('hard', 3))).toMatchObject({ level: 'hard', number: 3, state: 'new' })
    expect(asSet(set('hard', 3, { difficulty: 'standard' }))).toBeNull()
    expect(asSet(set('hard', 3, { paperType: 'PreviousYear' }))).toBeNull()
    expect(asSet(set('hard', 3, { isGenerated: true }))).toBeNull()
    expect(asSet(paper({ slug: 'model-word-set-04', difficulty: 'hard' }))).toBeNull()
  })
  it('groups sets by level in set order and keeps everything else apart', () => {
    const official = paper({ slug: 'rssb-sample', paperType: 'OfficialSample', maxMarks: 5 })
    const g = groupPapers([set('medium', 2), official, set('medium', 1, { attempts: 2, bestMarks: 9 }), set('extreme', 1, { attempts: 1, bestMarks: 4 })])
    expect(g.levels.map((l) => l.sets.map((s) => s.number))).toEqual([[1, 2], [], [1]])
    expect(g.levels[0]).toMatchObject({ cleared: 1, tried: 1 })
    expect(g.levels[2]).toMatchObject({ cleared: 0, tried: 1 })
    expect(g.others).toEqual([official])
  })
  it('recommends the first level with fewer than 7 of 10 sets cleared', () => {
    const level = (name: string, cleared: number) =>
      Array.from({ length: 10 }, (_, i) => set(name, i + 1, i < cleared ? { attempts: 1, bestMarks: 12 } : {}))
    expect(recommendedLevel(groupPapers([...level('medium', 6), ...level('hard', 0)]).levels)).toBe('medium')
    expect(recommendedLevel(groupPapers([...level('medium', 7), ...level('hard', 2)]).levels)).toBe('hard')
    expect(recommendedLevel(groupPapers([...level('medium', 10), ...level('hard', 10), ...level('extreme', 10)]).levels)).toBe('extreme')
    expect(recommendedLevel(groupPapers([]).levels)).toBeNull()
  })
  it('picks the next set: first untried, then the weakest uncleared, then the lowest cleared', () => {
    const g = (sets: PaperListItem[]): LevelGroup => groupPapers(sets).levels[0]
    expect(nextSet(g([set('medium', 1, { attempts: 1, bestMarks: 10 }), set('medium', 2)]))).toMatchObject({ reason: 'start', set: { number: 2 } })
    expect(nextSet(g([set('medium', 1, { attempts: 1, bestMarks: 7 }), set('medium', 2, { attempts: 1, bestMarks: 3 })]))).toMatchObject({ reason: 'retry', set: { number: 2 } })
    expect(nextSet(g([set('medium', 1, { attempts: 1, bestMarks: 20 }), set('medium', 2, { attempts: 1, bestMarks: 11 })]))).toMatchObject({ reason: 'redo', set: { number: 2 } })
  })
  it('takes the best mark from full-length papers only', () => {
    expect(bestOf([paper({ bestMarks: 4.5, maxMarks: 5 }), paper({ bestMarks: 3 }), paper({ bestMarks: null })], 25)).toBe(3)
    expect(bestOf([], 25)).toBeNull()
  })
})
