import { BandedAligner } from './aligner.ts'
import { isWhiteSpace, normalizeDevlys, tokenize } from './text.ts'
import type { TypingLanguage } from './types.ts'

/** Live judgement of one passage word while the candidate is typing. */
export type LiveWordState = 'correct' | 'incorrect' | 'missed' | 'pending'

interface LiveCache {
  passage: string
  language: TypingLanguage
  aligner: BandedAligner
  committed: string | null
  states: readonly LiveWordState[]
}

let cache: LiveCache | null = null

/**
 * Per passage word: 'correct' | 'incorrect' | 'missed' for the part reached so far, 'pending' for the rest.
 * Uses the same tokenizer, normalisation and aligner as evaluateTyping and judges the same way: spacing merges and
 * splits mark their passage words 'incorrect'; extra typed words have no passage word; the not-attempted tail is
 * 'pending'. Once everything typed is committed, the states match evaluateTyping(...).operations exactly.
 *
 * Only committed words (followed by whitespace) are judged: the word being typed stays 'pending'.
 *
 * Speed (meant to be called on every keystroke):
 * - the result is memoised on the committed text, so keystrokes inside a word return the cached array (frozen and
 *   referentially stable, so it is safe as a React dependency) without aligning;
 * - one incremental BandedAligner is kept per passage: committing a word adds one DP column (≤ 161 cells) to the
 *   columns already computed for the unchanged typed prefix, plus an O(n + m) backtrack. Editing or deleting
 *   committed words recomputes from the first changed word. Nothing is approximated.
 */
export function liveWordStates(passage: string, typed: string, language: TypingLanguage): readonly LiveWordState[] {
  if (cache === null || cache.passage !== passage || cache.language !== language) {
    const words = tokenize(language === 'hi' ? normalizeDevlys(passage) : passage)
    cache = { passage, language, aligner: new BandedAligner(words), committed: null, states: [] }
  }

  let end = typed.length
  while (end > 0 && !isWhiteSpace(typed.charCodeAt(end - 1))) end--
  const committed = typed.slice(0, end)
  if (cache.committed === committed) return cache.states

  const typedWords = tokenize(language === 'hi' ? normalizeDevlys(committed) : committed)
  const states = new Array<LiveWordState>(cache.aligner.passage.length).fill('pending')
  for (const op of cache.aligner.align(typedWords)) {
    switch (op.kind) {
      case 'correct':
        states[op.refIndex] = 'correct'
        break
      case 'missed':
        states[op.refIndex] = 'missed'
        break
      case 'incorrect':
      case 'spacingMerged':
      case 'spacingSplit':
        for (let r = op.refIndex; r < op.refIndex + op.refCount; r++) states[r] = 'incorrect'
        break
      default:
        break
    }
  }

  cache.committed = committed
  cache.states = Object.freeze(states)
  return cache.states
}
