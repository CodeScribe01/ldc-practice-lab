import { liveWordStates } from '../../engines/typing/index.ts'
import type { WordState } from './PassageView.tsx'

/** Words of the typed text, and whether the last one is finished (followed by Space/Enter). */
export function typedProgress(typed: string) {
  const words = typed.split(/\s+/).filter(Boolean)
  const endsWithSpace = /\s$/.test(typed)
  const committed = endsWithSpace ? words.length : Math.max(0, words.length - 1)
  const partial = endsWithSpace || !words.length ? '' : words[words.length - 1]
  return { words, committed, partial }
}

/**
 * Live feedback while practising. It uses the same word alignment as the official marking (src/engines/typing, kept
 * identical to the server's evaluator by shared test vectors), so a skipped or repeated word does not mark every
 * following word wrong. Only committed words are judged; `current` is the passage word the candidate is on.
 * Timed and exam screens show no feedback at all.
 */
export function liveStates(passageWords: string[], typed: string, language: 'hi' | 'en'): { states: WordState[]; current: number } {
  const states = liveWordStates(passageWords.join(' '), typed, language) as WordState[]
  return { states, current: Math.min(reached(states), Math.max(0, passageWords.length - 1)) }
}

/** Index of the first passage word after the last judged one (= passage length when everything was reached). */
function reached(states: readonly WordState[]) {
  let last = -1
  for (let i = 0; i < states.length; i++) if (states[i] !== 'pending') last = i
  return last + 1
}

/** The next key to press for the current word, or null when the current word already has a mistake. */
export function nextChar(passageWords: string[], typed: string, language: 'hi' | 'en' = 'en'): string | null {
  const { partial } = typedProgress(typed)
  const target = passageWords[reached(liveWordStates(passageWords.join(' '), typed, language) as WordState[])]
  if (target === undefined) return null
  if (!target.startsWith(partial)) return null
  return partial.length >= target.length ? ' ' : target[partial.length]
}
