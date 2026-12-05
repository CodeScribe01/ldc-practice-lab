import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { TypingInput, type TypingStats } from './TypingInput.tsx'

function Harness(props: { language?: 'en' | 'hi'; backspaceUntilSpace?: boolean; onRefused?: (m: string) => void; onStats?: (s: TypingStats) => void }) {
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
      }}
      language={props.language ?? 'en'}
      backspaceUntilSpace={props.backspaceUntilSpace ?? true}
      blockAltCtrl
      devlysFont={false}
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

  it('allows free correction when the rule is off (learning mode)', () => {
    render(<Harness backspaceUntilSpace={false} />)
    type('ab ')
    fireEvent.keyDown(box(), { key: 'Backspace' })
    fireEvent.keyDown(box(), { key: 'Backspace' })
    expect(box().value).toBe('a')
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
})
