import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { HindiLayout } from './layouts.ts'
import { TypingInput, type TypingStats } from './TypingInput.tsx'

function Harness(props: {
  language?: 'en' | 'hi'
  backspace?: 'word' | 'free' | 'off'
  layout?: HindiLayout
  onRefused?: (m: string) => void
  onStats?: (s: TypingStats) => void
  onValue?: (v: string) => void
}) {
  const [value, setValue] = useState('')
  const [stats, setStats] = useState<TypingStats>({ keystrokes: 0, backspaces: 0 })
  return (
    <TypingInput
      value={value}
      stats={stats}
      onChange={(v, s) => {
        setValue(v)
        setStats(s)
        props.onStats?.(s)
        props.onValue?.(v)
      }}
      language={props.language ?? 'en'}
      backspace={props.backspace ?? 'word'}
      blockAltCtrl
      devlysFont={false}
      layout={props.layout}
      onRefused={props.onRefused}
    />
  )
}

const box = () => screen.getByRole('textbox') as HTMLTextAreaElement
const type = (text: string) => {
  for (const ch of text) fireEvent.keyDown(box(), { key: ch === '\n' ? 'Enter' : ch })
}

describe('TypingInput (official typing-test key rules)', () => {
  it('appends typed keys and counts keystrokes', () => {
    const onStats = vi.fn()
    render(<Harness onStats={onStats} />)
    type('Hello world')
    expect(box().value).toBe('Hello world')
    expect(onStats).toHaveBeenLastCalledWith({ keystrokes: 11, backspaces: 0 })
  })

  it('allows Backspace inside the current word only', () => {
    const onRefused = vi.fn()
    render(<Harness onRefused={onRefused} />)
    type('cat')
    fireEvent.keyDown(box(), { key: 'Backspace' })
    expect(box().value).toBe('ca')
    type('t ')
    fireEvent.keyDown(box(), { key: 'Backspace' })
    expect(box().value).toBe('cat ')
    expect(onRefused).toHaveBeenCalledWith(expect.stringMatching(/Backspace works only inside the word/))
  })

  it('treats Enter like Space: the line is final', () => {
    render(<Harness />)
    type('one\n')
    fireEvent.keyDown(box(), { key: 'Backspace' })
    expect(box().value).toBe('one\n')
  })

  it('allows free correction when Backspace is free (learning mode, or chosen for practice)', () => {
    render(<Harness backspace="free" />)
    type('ab ')
    fireEvent.keyDown(box(), { key: 'Backspace' })
    fireEvent.keyDown(box(), { key: 'Backspace' })
    expect(box().value).toBe('a')
  })

  it('refuses every Backspace when it is switched off', () => {
    const onRefused = vi.fn()
    render(<Harness backspace="off" onRefused={onRefused} />)
    type('ab')
    fireEvent.keyDown(box(), { key: 'Backspace' })
    expect(box().value).toBe('ab')
    expect(onRefused).toHaveBeenCalledWith(expect.stringMatching(/switched off/))
  })

  it('blocks Alt and Ctrl shortcuts', () => {
    const onRefused = vi.fn()
    render(<Harness onRefused={onRefused} />)
    type('abc')
    fireEvent.keyDown(box(), { key: 'a', ctrlKey: true })
    fireEvent.keyDown(box(), { key: 'Backspace', ctrlKey: true })
    fireEvent.keyDown(box(), { key: 'x', altKey: true })
    expect(box().value).toBe('abc')
    expect(onRefused).toHaveBeenCalledWith('Alt and Ctrl keys are disabled in the typing test.')
  })

  it('refuses paste, cursor movement and forward delete', () => {
    const onRefused = vi.fn()
    render(<Harness onRefused={onRefused} />)
    type('abc')
    fireEvent.paste(box(), { clipboardData: { getData: () => 'pasted' } })
    fireEvent.keyDown(box(), { key: 'ArrowLeft' })
    fireEvent.keyDown(box(), { key: 'Delete' })
    expect(box().value).toBe('abc')
    expect(onRefused).toHaveBeenCalledWith('Pasting is not allowed.')
    expect(onRefused).toHaveBeenCalledWith(expect.stringMatching(/cursor cannot be moved/))
  })

  it('accepts only English-layout keystrokes for Hindi (DevLys 010 is typed on US keys)', () => {
    const onRefused = vi.fn()
    render(<Harness language="hi" onRefused={onRefused} />)
    type('dsoy ')
    fireEvent.keyDown(box(), { key: 'क' })
    expect(box().value).toBe('dsoy ')
    expect(onRefused).toHaveBeenCalledWith(expect.stringMatching(/Switch your keyboard layout to English/))
  })

  it('Remington (GAIL): keys by position, shown in Unicode, stored as DevLys keystrokes', () => {
    const onRefused = vi.fn()
    const onValue = vi.fn()
    render(<Harness language="hi" layout="gail" onRefused={onRefused} onValue={onValue} />)
    fireEvent.keyDown(box(), { key: 'f', code: 'KeyF' }) // ि first, as on a typewriter
    fireEvent.keyDown(box(), { key: 'd', code: 'KeyD' }) // क
    fireEvent.keyDown(box(), { key: ' ', code: 'Space' })
    fireEvent.keyDown(box(), { key: 'd', code: 'KeyD' }) // क
    fireEvent.keyDown(box(), { key: 'A', code: 'KeyA', shiftKey: true }) // ा: Shift+A in GAIL, k in DevLys
    expect(onValue).toHaveBeenLastCalledWith('fd dk')
    expect(box().value).toBe('कि का')
    fireEvent.keyDown(box(), { key: '\\', code: 'Backslash' })
    expect(onValue).toHaveBeenLastCalledWith('fd dk')
    expect(onRefused).toHaveBeenCalledWith(expect.stringMatching(/no DevLys 010 equivalent/))
  })

  it('InScript: types in Unicode order, Backspace removes the last letter, a finished word is final', () => {
    const onRefused = vi.fn()
    const onValue = vi.fn()
    render(<Harness language="hi" layout="inscript" onRefused={onRefused} onValue={onValue} />)
    fireEvent.keyDown(box(), { key: 'k', code: 'KeyK' }) // क
    fireEvent.keyDown(box(), { key: 'f', code: 'KeyF' }) // ि
    expect(box().value).toBe('कि')
    expect(onValue).toHaveBeenLastCalledWith('fd')
    fireEvent.keyDown(box(), { key: 'Backspace' })
    expect(box().value).toBe('क')
    expect(onValue).toHaveBeenLastCalledWith('d')
    fireEvent.keyDown(box(), { key: 'f', code: 'KeyF' })
    fireEvent.keyDown(box(), { key: ' ', code: 'Space' })
    expect(box().value).toBe('कि ')
    fireEvent.keyDown(box(), { key: 'Backspace' })
    expect(box().value).toBe('कि ')
    expect(onRefused).toHaveBeenCalledWith(expect.stringMatching(/Backspace works only inside the word/))
  })
})
