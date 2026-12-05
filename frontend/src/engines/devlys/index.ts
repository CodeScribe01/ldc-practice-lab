/** DevLys 010 support: key layout, Unicode -> keystroke encoder, keystroke -> Unicode decoder. */
export * from './keymap.ts'
export * from './encode.ts'
export * from './decode.ts'

/**
 * Canonical comparison form of a DevLys word: reph (Z) and anusvara (a) draw the same glyphs in either order,
 * so "Za" and "aZ" are treated as the same keystrokes. Mirrors TypingEvaluator.NormalizeDevlys (C#).
 */
export function normalizeDevlysWord(word: string): string {
  return word.replaceAll('aZ', 'Za')
}
