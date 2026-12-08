/**
 * Full and half mistakes: the counting used by many Indian typing tests, offered here as a PRACTICE MEASURE. RSSB marks
 * the LDC typing paper differently (marks per correct word); that official figure is always shown separately.
 *
 * Full mistake: a wrong, misspelt or half-typed word, a missed word, an extra word, a repeated word.
 * Half mistake: spacing (words joined or split), capital/small letter, punctuation.
 * Mistakes = full + half ÷ 2. Net speed = (words typed − mistakes) ÷ minutes.
 *
 * Computed from the server's word alignment, so it always agrees with the word-by-word comparison.
 */
import type { TypingOp } from '../../lib/types.ts'

export type MistakeKind = 'wrong' | 'missed' | 'extra' | 'repeated' | 'spacing' | 'case' | 'punctuation'
export type MistakeWeight = 'full' | 'half'

export const mistakeKinds: { key: MistakeKind; label: string; weight: MistakeWeight; text: string }[] = [
  { key: 'wrong', label: 'Wrong word', weight: 'full', text: 'a different or misspelt word, a wrong matra, a key pressed twice, or a word left half-typed' },
  { key: 'missed', label: 'Missed word', weight: 'full', text: 'a passage word left out' },
  { key: 'extra', label: 'Extra word', weight: 'full', text: 'a word that is not in the passage' },
  { key: 'repeated', label: 'Repeated word', weight: 'full', text: 'a word or phrase typed again' },
  { key: 'spacing', label: 'Spacing', weight: 'half', text: 'two words joined without a space, or one word split by a space' },
  { key: 'case', label: 'Capital/small letter', weight: 'half', text: 'the word is right except for capital or small letters' },
  { key: 'punctuation', label: 'Punctuation', weight: 'half', text: 'the word is right except for a punctuation mark' },
]

const weightOf = Object.fromEntries(mistakeKinds.map((k) => [k.key, k.weight])) as Record<MistakeKind, MistakeWeight>

export function mistakeKind(op: TypingOp): MistakeKind | null {
  switch (op.k) {
    case 'correct':
    case 'notAttempted':
      return null
    case 'missed':
      return 'missed'
    case 'extra':
      return op.e === 'repeatedWord' ? 'repeated' : 'extra'
    case 'spacingMerged':
    case 'spacingSplit':
      return 'spacing'
    default:
      return op.e === 'case' ? 'case' : op.e === 'punctuation' ? 'punctuation' : 'wrong'
  }
}

export function mistakeWeight(op: TypingOp): MistakeWeight | null {
  const k = mistakeKind(op)
  return k ? weightOf[k] : null
}

export interface MistakeSheet {
  full: number
  half: number
  /** full + half ÷ 2 */
  mistakes: number
  byKind: Record<MistakeKind, number>
  typedWords: number
  /** Passage words up to where typing stopped (the base of the error percentage). */
  reachedWords: number
  errorPercent: number
  accuracyPercent: number
  grossWpm: number
  netWpm: number
}

const round = (v: number, digits: number) => Math.round(v * 10 ** digits) / 10 ** digits

export function mistakeSheet(
  ops: readonly TypingOp[],
  m: { typedWords: number; passageWords: number; notAttemptedWords: number; elapsedSeconds: number },
): MistakeSheet {
  const byKind = Object.fromEntries(mistakeKinds.map((k) => [k.key, 0])) as Record<MistakeKind, number>
  for (const op of ops) {
    const k = mistakeKind(op)
    if (k) byKind[k]++
  }
  const full = mistakeKinds.filter((k) => k.weight === 'full').reduce((n, k) => n + byKind[k.key], 0)
  const half = mistakeKinds.filter((k) => k.weight === 'half').reduce((n, k) => n + byKind[k.key], 0)
  const mistakes = full + half / 2
  const reachedWords = Math.max(0, m.passageWords - m.notAttemptedWords)
  const errorPercent = m.typedWords === 0 || reachedWords === 0 ? 0 : Math.min(100, round((100 * mistakes) / reachedWords, 2))
  const minutes = Math.max(m.elapsedSeconds, 1) / 60
  return {
    full,
    half,
    mistakes,
    byKind,
    typedWords: m.typedWords,
    reachedWords,
    errorPercent,
    accuracyPercent: m.typedWords === 0 ? 0 : round(100 - errorPercent, 2),
    grossWpm: round(m.typedWords / minutes, 1),
    netWpm: round(Math.max(0, m.typedWords - mistakes) / minutes, 1),
  }
}
