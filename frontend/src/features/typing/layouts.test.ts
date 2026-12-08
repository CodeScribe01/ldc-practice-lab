import { describe, expect, it } from 'vitest'
import { devlysToUnicode } from '../../engines/devlys/index.ts'
import { decodeTypedWord, encodeTypedWord, GAIL_TO_DEVLYS, gailKey, inscriptKey, NO_DEVLYS } from './layouts.ts'

describe('Remington (GAIL) keys → DevLys 010 keystrokes', () => {
  it('keeps the DevLys key where both layouts put the same character', () => {
    expect(gailKey('KeyD', false)).toBe('d') // क
    expect(gailKey('KeyF', false)).toBe('f') // ि (typed before the consonant in both)
    expect(gailKey('KeyQ', false)).toBe('q') // ु
  })

  it('moves to the DevLys key of the same character where the layouts differ', () => {
    expect(gailKey('KeyA', true)).toBe('k') // ा: Shift+A in GAIL, k in DevLys
    expect(gailKey('Digit1', true)).toBe('A') // ।
    expect(devlysToUnicode(gailKey('Minus', true)!)).toBe('.')
  })

  it('refuses the three keys DevLys 010 cannot type without Alt, and ignores keys outside the layout', () => {
    expect(gailKey('Backslash', false)).toBeNull() // (
    expect(gailKey('Backslash', true)).toBeNull() // )
    expect(gailKey('Digit4', true)).toBeNull() // *
    expect(gailKey('F1', false)).toBeUndefined()
    const all = Object.values(GAIL_TO_DEVLYS).flat()
    expect(all).toHaveLength(94)
    expect(all.filter((k) => k === null)).toHaveLength(3)
  })
})

describe('InScript (Hindi Traditional)', () => {
  it('reads keys by position', () => {
    expect(inscriptKey('KeyK', false)).toBe('क')
    expect(inscriptKey('KeyK', true)).toBe('ख')
    expect(inscriptKey('KeyF', false)).toBe('ि')
    expect(inscriptKey('KeyV', true)).toBeUndefined() // no character there
  })

  it('stores each word as DevLys keystrokes, and marks a word that has no DevLys form', () => {
    expect(encodeTypedWord('कि')).toBe('fd')
    expect(decodeTypedWord('fd')).toBe('कि')
    expect(encodeTypedWord('')).toBe('')
    const stray = encodeTypedWord('ि')
    expect(stray.endsWith(NO_DEVLYS)).toBe(true)
    expect(decodeTypedWord(stray)).not.toContain(NO_DEVLYS)
  })
})
