import { afterEach, describe, expect, it } from 'vitest'
import { evaluateTyping } from '../../engines/typing/index.ts'
import type { TypingOp } from '../../lib/types.ts'
import { mistakeKind, mistakeSheet } from './mistakes.ts'
import {
  defaultTestSettings,
  getTestSettings,
  liveWpm,
  parseTestSettings,
  resetTestSettings,
  screenOptions,
  setTestSettings,
  settingsSummary,
  startOptions,
  TEST_SETTINGS_KEY,
} from './testSettings.ts'

/** Runs the real evaluator and returns its operations in the API's short form. */
function evaluate(passage: string, typed: string, language: 'en' | 'hi' = 'en', elapsedSeconds = 60) {
  const e = evaluateTyping({ passage, typed, language, rules: { marksPerWord: 0.05, maxMarks: 25, qualifyingMarks: 9 }, elapsedSeconds })
  const ops: TypingOp[] = e.operations.map((o) => ({ k: o.kind, e: o.error, ri: o.refIndex, rc: o.refCount, ti: o.typedIndex, tc: o.typedCount, x: o.expected, t: o.typed }))
  return { e, ops, sheet: mistakeSheet(ops, e) }
}

describe('full and half mistakes (practice measure)', () => {
  const passage = 'The office will remain closed on Monday, and all files must reach the section by noon.'

  it('counts no mistakes for a perfect copy, and gross = net speed', () => {
    const { sheet } = evaluate(passage, passage)
    expect(sheet).toMatchObject({ full: 0, half: 0, mistakes: 0, errorPercent: 0, accuracyPercent: 100, grossWpm: 16, netWpm: 16 })
  })

  it('counts wrong, missed, extra and repeated words as full mistakes', () => {
    const typed = 'The ofice will remain closed on Monday, and all all files must reach the the section by noon.'
    const { sheet, ops } = evaluate(passage, typed)
    expect(ops.filter((o) => mistakeKind(o)).map(mistakeKind)).toEqual(['wrong', 'repeated', 'repeated'])
    expect(sheet).toMatchObject({ full: 3, half: 0, mistakes: 3 })

    const skipped = evaluate(passage, 'The office will remain closed on Monday, and files must reach the main section by noon.').sheet
    expect(skipped.byKind).toMatchObject({ missed: 1, extra: 1 })
    expect(skipped.full).toBe(2)
  })

  it('counts spacing, capital letters and punctuation as half mistakes', () => {
    const typed = 'The office willremain closed on monday, and all files must reach the section by noon'
    const { sheet } = evaluate(passage, typed)
    expect(sheet.byKind).toMatchObject({ spacing: 1, case: 1, punctuation: 1 })
    expect(sheet).toMatchObject({ full: 0, half: 3, mistakes: 1.5 })
  })

  it('takes the error percentage over the passage words reached and the net speed after mistakes', () => {
    // 8 of 16 words reached, one wrong word and one punctuation slip, in 30 seconds.
    const { sheet } = evaluate(passage, 'The ofice will remain closed on Monday and', 'en', 30)
    expect(sheet.reachedWords).toBe(8)
    expect(sheet.mistakes).toBe(1.5)
    expect(sheet.errorPercent).toBe(18.75)
    expect(sheet.accuracyPercent).toBe(81.25)
    expect(sheet.grossWpm).toBe(16)
    expect(sheet.netWpm).toBe(13)
  })

  it('treats a wrong matra in Hindi (DevLys keys) as a wrong word', () => {
    // केवल (dsoy) typed as कवल (doy)
    const { ops, sheet } = evaluate('dsoy jke', 'doy jke', 'hi')
    expect(ops[0].e).toBe('matra')
    expect(sheet).toMatchObject({ full: 1, half: 0 })
  })

  it('gives zeros, not divisions by zero, when nothing was typed', () => {
    const { sheet } = evaluate(passage, '')
    expect(sheet).toMatchObject({ errorPercent: 0, accuracyPercent: 0, grossWpm: 0, netWpm: 0 })
  })
})

describe('typing test settings', () => {
  afterEach(() => resetTestSettings())

  it('defaults to a 10-minute test with the RSSB backspace rule', () => {
    expect(parseTestSettings(null)).toEqual(defaultTestSettings)
    expect(startOptions(defaultTestSettings)).toEqual({ mode: 'timed', durationSeconds: 600, backspace: 'word', layout: 'devlys' })
  })

  it('drops unknown stored values one by one', () => {
    expect(parseTestSettings(JSON.stringify({ duration: 7, backspace: 'off', highlight: 'yes', fontSize: 'large' }))).toEqual({
      ...defaultTestSettings,
      backspace: 'off',
      fontSize: 'large',
    })
    expect(parseTestSettings('{oops')).toEqual(defaultTestSettings)
  })

  it('keeps the Hindi keyboard choice and names it in the summary for Hindi only', () => {
    expect(parseTestSettings(JSON.stringify({ layout: 'inscript' })).layout).toBe('inscript')
    expect(parseTestSettings(JSON.stringify({ layout: 'phonetic' })).layout).toBe('devlys')
    const s = { ...defaultTestSettings, layout: 'gail' as const }
    expect(startOptions(s)).toMatchObject({ layout: 'gail' })
    expect(settingsSummary(s, 'hi')).toBe('10 min, backspace in current word, Mangal · Remington (GAIL)')
    expect(settingsSummary(s, 'en')).toBe('10 min, backspace in current word')
    expect(settingsSummary(defaultTestSettings, 'hi')).toBe('10 min, backspace in current word')
  })

  it('stores changes on this device', () => {
    setTestSettings({ duration: 0, backspace: 'free' })
    expect(JSON.parse(localStorage.getItem(TEST_SETTINGS_KEY)!)).toMatchObject({ duration: 0, backspace: 'free' })
    expect(startOptions(getTestSettings())).toEqual({ mode: 'practice', backspace: 'free', layout: 'devlys' })
  })

  it('RSSB conditions ignore every other choice', () => {
    const s = { ...defaultTestSettings, rssb: true, duration: 60, backspace: 'free' as const, highlight: true, liveColours: true }
    expect(startOptions(s)).toEqual({ mode: 'exam' })
    expect(screenOptions('exam', s)).toEqual({ highlight: false, liveColours: false, liveSpeed: false, fontSize: 'medium' })
    expect(screenOptions('timed', { ...s, fontSize: 'large' })).toMatchObject({ highlight: true, liveColours: true, fontSize: 'large' })
  })

  it('shows a live speed only after a few seconds of typing', () => {
    expect(liveWpm('one two', 3)).toBeNull()
    expect(liveWpm('', 30)).toBeNull()
    expect(liveWpm('one two three four five ', 15)).toBe(20)
  })
})
