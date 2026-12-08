/**
 * Settings for typing tests, kept on this device: test length, what Backspace may do, what the screen shows while typing.
 * "RSSB conditions" overrides all of them with the examination's own rules (10 minutes, Backspace inside the word only,
 * no highlighting or live feedback, no early submission).
 */
import { useSyncExternalStore } from 'react'
import type { PassageWithStats, TypingMode } from '../../lib/types.ts'
import { isHindiLayout, layoutLabel, type HindiLayout } from './layouts.ts'

export type BackspaceMode = 'word' | 'free' | 'off'
export type TypingFontSize = 'small' | 'medium' | 'large' | 'larger'

export interface TypingTestSettings {
  /** Test length in seconds; 0 = no time limit. */
  duration: number
  backspace: BackspaceMode
  /** Mark the word to type next in the passage. */
  highlight: boolean
  /** Colour passage words green/red while typing. */
  liveColours: boolean
  /** Show the speed while typing. */
  liveSpeed: boolean
  fontSize: TypingFontSize
  /** Hindi keyboard for practice (the RSSB test uses DevLys 010). */
  layout: HindiLayout
  /** Ignore the settings above and use the examination's rules. */
  rssb: boolean
}

export const TEST_SETTINGS_KEY = 'ldc.typingTest'
/** The language of the typing tests opened last (for /typing). */
export const TYPING_LANG_KEY = 'ldc.typingLang'

export const durations = [60, 120, 180, 300, 600, 900, 1200, 0] as const
export const backspaceModes: { value: BackspaceMode; label: string; hint: string }[] = [
  { value: 'word', label: 'Current word only', hint: 'as in the RSSB test: a word is final after Space or Enter' },
  { value: 'free', label: 'Free', hint: 'correct anything you have typed' },
  { value: 'off', label: 'Off', hint: 'no corrections at all' },
]
export const fontSizes: { value: TypingFontSize; label: string }[] = [
  { value: 'small', label: 'Small' },
  { value: 'medium', label: 'Medium' },
  { value: 'large', label: 'Large' },
  { value: 'larger', label: 'Larger' },
]

export const defaultTestSettings: TypingTestSettings = {
  duration: 600,
  backspace: 'word',
  highlight: true,
  liveColours: false,
  liveSpeed: true,
  fontSize: 'medium',
  layout: 'devlys',
  rssb: false,
}

const listeners = new Set<() => void>()
let cached: { raw: string | null; value: TypingTestSettings } | null = null

export function parseTestSettings(raw: string | null): TypingTestSettings {
  let v: Partial<Record<keyof TypingTestSettings, unknown>> = {}
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : {}
    if (parsed && typeof parsed === 'object') v = parsed as typeof v
  } catch {
    /* broken value: defaults */
  }
  const d = defaultTestSettings
  const bool = (x: unknown, fallback: boolean) => (typeof x === 'boolean' ? x : fallback)
  return {
    duration: durations.includes(v.duration as (typeof durations)[number]) ? (v.duration as number) : d.duration,
    backspace: backspaceModes.some((b) => b.value === v.backspace) ? (v.backspace as BackspaceMode) : d.backspace,
    highlight: bool(v.highlight, d.highlight),
    liveColours: bool(v.liveColours, d.liveColours),
    liveSpeed: bool(v.liveSpeed, d.liveSpeed),
    fontSize: fontSizes.some((f) => f.value === v.fontSize) ? (v.fontSize as TypingFontSize) : d.fontSize,
    layout: isHindiLayout(v.layout) ? v.layout : d.layout,
    rssb: bool(v.rssb, d.rssb),
  }
}

export function getTestSettings(): TypingTestSettings {
  const raw = localStorage.getItem(TEST_SETTINGS_KEY)
  if (!cached || cached.raw !== raw) cached = { raw, value: parseTestSettings(raw) }
  return cached.value
}

export function setTestSettings(patch: Partial<TypingTestSettings>) {
  localStorage.setItem(TEST_SETTINGS_KEY, JSON.stringify({ ...getTestSettings(), ...patch }))
  listeners.forEach((l) => l())
}

export function resetTestSettings() {
  localStorage.removeItem(TEST_SETTINGS_KEY)
  listeners.forEach((l) => l())
}

function subscribe(l: () => void) {
  listeners.add(l)
  const onStorage = (e: StorageEvent) => e.key === TEST_SETTINGS_KEY && l()
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(l)
    window.removeEventListener('storage', onStorage)
  }
}

export function useTestSettings() {
  return useSyncExternalStore(subscribe, getTestSettings, () => defaultTestSettings)
}

/** What to send when starting a test with these settings (the server ignores the layout for English). */
export function startOptions(s: TypingTestSettings): { mode: TypingMode; durationSeconds?: number; backspace?: BackspaceMode; layout?: HindiLayout } {
  if (s.rssb) return { mode: 'exam' }
  if (s.duration === 0) return { mode: 'practice', backspace: s.backspace, layout: s.layout }
  return { mode: 'timed', durationSeconds: s.duration, backspace: s.backspace, layout: s.layout }
}

/** What the test screen shows while typing. Exam conditions show nothing extra; learning mode shows everything. */
export function screenOptions(mode: TypingMode, s: TypingTestSettings) {
  if (mode === 'exam') return { highlight: false, liveColours: false, liveSpeed: false, fontSize: 'medium' as TypingFontSize }
  if (mode === 'learning') return { highlight: true, liveColours: true, liveSpeed: false, fontSize: s.fontSize }
  return { highlight: s.highlight, liveColours: s.liveColours, liveSpeed: s.liveSpeed, fontSize: s.fontSize }
}

export function durationLabel(seconds: number | null | undefined) {
  if (!seconds) return 'No time limit'
  return seconds % 60 === 0 ? `${seconds / 60} min` : `${seconds} s`
}

export function backspaceLabel(b: string) {
  return b === 'free' ? 'Backspace free' : b === 'off' ? 'Backspace off' : 'Backspace in current word'
}

/** Text classes for the passage and the typing box at each size. */
export function typingTextClass(language: 'hi' | 'en', devlysFont: boolean, size: TypingFontSize, box: 'passage' | 'input') {
  const steps = ['small', 'medium', 'large', 'larger'] as const
  const i = steps.indexOf(size)
  if (language === 'hi' && devlysFont) return ['text-xl', 'text-2xl', 'text-3xl', 'text-4xl'][i]
  if (language === 'hi' && box === 'input') return ['text-base', 'text-lg', 'text-xl', 'text-2xl'][i]
  return ['text-lg', 'text-xl', 'text-2xl', 'text-3xl'][i]
}

/** Gross words per minute while typing (words = space-separated groups typed so far). */
export function liveWpm(typed: string, seconds: number) {
  const words = typed.split(/\s+/).filter(Boolean).length
  if (seconds < 5 || words === 0) return null
  return Math.round(words / (seconds / 60))
}

export function settingsSummary(s: TypingTestSettings, language: 'hi' | 'en' = 'en') {
  if (s.rssb) return 'RSSB exam conditions'
  const keyboard = language === 'hi' && s.layout !== 'devlys' ? `, ${layoutLabel(s.layout)}` : ''
  return `${durationLabel(s.duration).toLowerCase()}, ${backspaceLabel(s.backspace).toLowerCase()}${keyboard}`
}

const groupRank: Record<string, number> = { beginner: 0, intermediate: 1, advanced: 2 }
const levels = ['medium', 'hard', 'extreme'] as const
export type TestLevel = (typeof levels)[number]

export interface NumberedTest extends PassageWithStats {
  number: number
  /** Ranked exam-length sets (hi-hard-03 …), which are also the MODEL PAPER sets of the Practice page. */
  level: TestLevel | null
}

export function testLevel(slug: string): TestLevel | null {
  const m = /^(?:hi|en)-(medium|hard|extreme)-\d\d$/.exec(slug)
  return m ? (m[1] as TestLevel) : null
}

/**
 * The test series: every passage of a language in a fixed order — beginner, intermediate, exam length (unranked first,
 * then Medium, Hard, Extreme sets) — numbered from 1.
 */
export function numberTests(list: readonly PassageWithStats[]): NumberedTest[] {
  const rank = (p: PassageWithStats) => (groupRank[p.difficulty] ?? 9) * 10 + levels.indexOf(testLevel(p.slug) as TestLevel) + 1
  return [...list]
    .sort((a, b) => rank(a) - rank(b) || a.slug.localeCompare(b.slug, 'en', { numeric: true }))
    .map((p, i) => ({ ...p, number: i + 1, level: testLevel(p.slug) }))
}
