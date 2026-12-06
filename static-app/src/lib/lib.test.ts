import { describe, expect, it } from 'vitest'
import { blockedEfficiencyKey } from '../features/efficiency/contract.ts'
import { buildDrill, drillPoolSize, drillsFor } from '../features/typing/drills.ts'
import { fmtClock, fmtMarks, fmtMinutes } from './format.ts'

describe('fmtMarks', () => {
  it('shows official marks exactly, without rounding them up', () => {
    expect(fmtMarks(375 * 0.0625)).toBe('23.4375')
    expect(fmtMarks(9)).toBe('9')
    expect(fmtMarks(0.05 * 181)).toBe('9.05')
    expect(fmtMarks(null)).toBe('—')
  })
  it('formats clocks and durations', () => {
    expect(fmtClock(600)).toBe('10:00')
    expect(fmtClock(-3)).toBe('00:00')
    expect(fmtClock(59.2)).toBe('01:00')
    expect(fmtMinutes(125)).toBe('2 min 5 s')
  })
})

describe('efficiency-test key restrictions (RSSB directions)', () => {
  const k = (key: string, mods: Partial<Record<'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey', boolean>> = {}) =>
    blockedEfficiencyKey({ key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods })
  it('blocks cut, copy, paste, select all, function keys and the menu key', () => {
    for (const key of ['x', 'c', 'v', 'a', 'X', 'C']) expect(k(key, { ctrlKey: true })).not.toBeNull()
    expect(k('v', { metaKey: true })).not.toBeNull()
    for (let f = 1; f <= 12; f++) expect(k(`F${f}`)).not.toBeNull()
    expect(k('Insert', { shiftKey: true })).not.toBeNull()
    expect(k('Delete', { shiftKey: true })).not.toBeNull()
    expect(k('ContextMenu')).not.toBeNull()
  })
  it('allows undo and ordinary editing and formatting shortcuts', () => {
    expect(k('z', { ctrlKey: true })).toBeNull()
    expect(k('b', { ctrlKey: true })).toBeNull()
    expect(k('u', { ctrlKey: true })).toBeNull()
    expect(k('a')).toBeNull()
    expect(k('Delete')).toBeNull()
    expect(k('Enter')).toBeNull()
  })
})

describe('typing drills', () => {
  it('are repeatable for a seed and differ between seeds', () => {
    for (const lang of ['en', 'hi'] as const) {
      for (const d of drillsFor(lang)) {
        const a = buildDrill(lang, d.id, 42)
        expect(a, `${lang}/${d.id}`).toBe(buildDrill(lang, d.id, 42))
        expect(a.split(/\s+/).filter(Boolean).length, `${lang}/${d.id}`).toBeGreaterThanOrEqual(30)
        expect(drillPoolSize(lang, d.id), `${lang}/${d.id} pool`).toBeGreaterThanOrEqual(8)
      }
    }
    expect(buildDrill('en', 'home', 1)).not.toBe(buildDrill('en', 'home', 2))
  })
  it('home-row drills use only home-row keys', () => {
    const text = buildDrill('en', 'home', 7)
    expect(text.replace(/\s/g, '')).toMatch(/^[asdfghjkl;']+$/i)
  })
  it('Hindi drills are DevLys keystrokes (printable ASCII only)', () => {
    for (const d of drillsFor('hi')) expect(buildDrill('hi', d.id, 3)).toMatch(/^[\x20-\x7E\n]+$/)
  })
})
