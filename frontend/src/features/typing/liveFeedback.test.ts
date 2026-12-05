import { describe, expect, it } from 'vitest'
import { liveStates, nextChar } from './liveFeedback.ts'

const passage = 'the quick brown fox jumps over the lazy dog'.split(' ')

describe('live typing feedback (aligned like the official marking)', () => {
  it('judges committed words only', () => {
    const { states, current } = liveStates(passage, 'the quick bro', 'en')
    expect(states.slice(0, 3)).toEqual(['correct', 'correct', 'pending'])
    expect(current).toBe(2)
  })

  it('a skipped word is missed without marking the following words wrong', () => {
    const { states, current } = liveStates(passage, 'the quick fox jumps ', 'en')
    expect(states.slice(0, 5)).toEqual(['correct', 'correct', 'missed', 'correct', 'correct'])
    expect(current).toBe(5)
  })

  it('an extra word does not shift the rest', () => {
    const { states } = liveStates(passage, 'the very quick brown ', 'en')
    expect(states.slice(0, 3)).toEqual(['correct', 'correct', 'correct'])
  })

  it('a misspelt word is incorrect', () => {
    expect(liveStates(passage, 'the quikc brown ', 'en').states.slice(0, 3)).toEqual(['correct', 'incorrect', 'correct'])
  })

  it('suggests the next key in learning mode', () => {
    expect(nextChar(passage, 'the qu')).toBe('i')
    expect(nextChar(passage, 'the quick')).toBe(' ')
    expect(nextChar(passage, 'the qx')).toBeNull()
    expect(nextChar(passage, passage.join(' ') + ' ')).toBeNull()
  })
})
