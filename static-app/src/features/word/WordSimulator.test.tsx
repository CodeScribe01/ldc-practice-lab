import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import raw from '../../../../content/papers/rssb-2026-official-sample-word-hi.json?raw'
import { unicodeToDevlys } from '../../engines/devlys/index.ts'
import type { SimulatorEvent, WordState } from '../efficiency/contract.ts'
import { installRestrictions } from './restrictions.ts'
import { WordSimulator } from './WordSimulator.tsx'

const sample = (JSON.parse(raw) as { document: WordState }).document

beforeAll(() => {
  // jsdom has no layout: ProseMirror's scroll-into-view needs these.
  const rect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) } as DOMRect
  if (!Range.prototype.getClientRects) Range.prototype.getClientRects = () => [] as unknown as DOMRectList
  if (!Range.prototype.getBoundingClientRect) Range.prototype.getBoundingClientRect = () => rect
})

function key(target: Element, init: KeyboardEventInit) {
  const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
  act(() => {
    target.dispatchEvent(e)
  })
  return e
}

describe('restrictions (installRestrictions)', () => {
  let cleanup: (() => void) | null = null
  afterEach(() => {
    cleanup?.()
    cleanup = null
    document.body.innerHTML = ''
  })

  function setup() {
    const root = document.createElement('div')
    const child = document.createElement('div')
    root.appendChild(child)
    document.body.appendChild(root)
    const blocked = vi.fn()
    cleanup = installRestrictions(root, blocked)
    return { child, blocked }
  }

  it('blocks Ctrl+C, Ctrl+V, Ctrl+X, Ctrl+A and function keys', () => {
    const { child, blocked } = setup()
    for (const init of [{ key: 'c', ctrlKey: true }, { key: 'v', ctrlKey: true }, { key: 'x', ctrlKey: true }, { key: 'A', ctrlKey: true, shiftKey: true }, { key: 'a', metaKey: true }, { key: 'F5' }, { key: 'F12' }, { key: 'Insert', shiftKey: true }]) {
      expect(key(child, init).defaultPrevented, JSON.stringify(init)).toBe(true)
    }
    expect(blocked).toHaveBeenCalledWith('Cut, Copy and Paste are disabled in the efficiency test.')
    expect(blocked).toHaveBeenCalledWith('Select All is disabled in the efficiency test.')
    expect(blocked).toHaveBeenCalledWith('Function keys are disabled in the efficiency test.')
  })

  it('does not block Ctrl+Z, Ctrl+B or plain typing', () => {
    const { child, blocked } = setup()
    expect(key(child, { key: 'z', ctrlKey: true }).defaultPrevented).toBe(false)
    expect(key(child, { key: 'b', ctrlKey: true }).defaultPrevented).toBe(false)
    expect(key(child, { key: 'a' }).defaultPrevented).toBe(false)
    expect(blocked).not.toHaveBeenCalled()
  })

  it('blocks the context menu, clipboard and drag events', () => {
    const { child, blocked } = setup()
    for (const type of ['contextmenu', 'copy', 'cut', 'paste', 'drop', 'dragstart']) {
      const e = new Event(type, { bubbles: true, cancelable: true })
      child.dispatchEvent(e)
      expect(e.defaultPrevented, type).toBe(true)
    }
    expect(blocked).toHaveBeenCalledWith('The right-click menu is disabled in the efficiency test.')
  })
})

describe('WordSimulator', () => {
  afterEach(() => cleanup())

  function renderSim(extra: Partial<Parameters<typeof WordSimulator>[0]> = {}) {
    const onChange = vi.fn<(s: WordState) => void>()
    const onEvent = vi.fn<(e: SimulatorEvent) => void>()
    const utils = render(<WordSimulator initialState={sample} onChange={onChange} onEvent={onEvent} titleBarExtra={<span>09:59 left</span>} documentName="Hindi test" {...extra} />)
    const editor = utils.container.querySelector('.ProseMirror') as HTMLElement
    return { ...utils, onChange, onEvent, editor }
  }

  it('renders the document, title bar and status bar', () => {
    const { editor } = renderSim()
    expect(screen.getByText('Hindi test - Word')).toBeInTheDocument()
    expect(screen.getByText('09:59 left')).toBeInTheDocument()
    expect(screen.getByText('PAGE 1 OF 1')).toBeInTheDocument()
    expect(screen.getByText('HINDI (INDIA)')).toBeInTheDocument()
    expect(editor).toBeTruthy()
    expect(editor.querySelector('p[data-block-id="p1"]')?.textContent).toContain('अब उनकी कहानी')
    expect(editor.querySelectorAll('table td')).toHaveLength(20)
  })

  it('blocks copy / paste / select all / F5 / right-click with a toast, but not Ctrl+Z', () => {
    const { editor, onChange } = renderSim()
    expect(key(editor, { key: 'c', ctrlKey: true }).defaultPrevented).toBe(true)
    expect(screen.getByText('Cut, Copy and Paste are disabled in the efficiency test.')).toBeInTheDocument()
    expect(key(editor, { key: 'v', ctrlKey: true }).defaultPrevented).toBe(true)
    expect(key(editor, { key: 'a', ctrlKey: true }).defaultPrevented).toBe(true)
    expect(key(editor, { key: 'F5' }).defaultPrevented).toBe(true)
    const ctx = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    editor.dispatchEvent(ctx)
    expect(ctx.defaultPrevented).toBe(true)
    // Ctrl+Z is allowed: it reaches the undo handler and shows no restriction message
    const z = key(editor, { key: 'z', ctrlKey: true })
    expect(z.defaultPrevented).toBe(true) // handled by Undo, not by the restrictions
    expect(screen.queryByText('Select All is disabled in the efficiency test.')).toBeNull()
    expect(screen.getByText('Function keys are disabled in the efficiency test.')).toBeInTheDocument()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('Replace All through the dialog with DevLys typing', () => {
    const { editor, onChange, onEvent } = renderSim()
    key(editor, { key: 'h', ctrlKey: true })
    const dlg = screen.getByRole('dialog', { name: 'Find and Replace' })
    const toggle = within(dlg).getByLabelText('Hindi (DevLys keys)') as HTMLInputElement
    expect(toggle.checked).toBe(true)
    const findBox = within(dlg).getByLabelText('Find what') as HTMLInputElement
    const repBox = within(dlg).getByLabelText('Replace with') as HTMLInputElement
    for (const ch of Array.from(unicodeToDevlys('पुस्तकालय').text)) fireEvent.keyDown(findBox, { key: ch })
    for (const ch of Array.from(unicodeToDevlys('लाइब्रेरी').text)) fireEvent.keyDown(repBox, { key: ch })
    expect(findBox.value).toBe('पुस्तकालय')
    expect(repBox.value).toBe('लाइब्रेरी')
    fireEvent.click(within(dlg).getByRole('button', { name: 'Replace All' }))
    expect(within(dlg).getByText('All done. We made 5 replacements.')).toBeInTheDocument()
    const state = onChange.mock.calls.at(-1)![0]
    expect(JSON.stringify(state.doc)).not.toContain('पुस्तकालय')
    expect(state.doc.content!.map((n) => n.attrs?.blockId)).toEqual(['h1', 'p1', 'p2', 'p3', 'p4', 't1'])
    expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ skill: 'word.edit.replace', action: 'replaceAll:5' }))
    expect(typeof onEvent.mock.calls[0][0].t).toBe('number')
  })

  it('inserts a page number at the bottom right from the INSERT tab', () => {
    const { onChange, onEvent } = renderSim()
    fireEvent.click(screen.getByRole('tab', { name: 'INSERT' }))
    fireEvent.click(screen.getByRole('button', { name: 'Page Number' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Bottom of Page' }))
    fireEvent.click(screen.getByRole('button', { name: /Plain Number 3/ }))
    expect(onChange.mock.calls.at(-1)![0].settings.pageNumber).toEqual({ position: 'footer', align: 'right' })
    expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ skill: 'word.pageNumber' }))
    expect(screen.getByTestId('page-footer').textContent).toContain('1')
  })

  it('sets the page orientation from PAGE LAYOUT and undo restores it', () => {
    const { onChange } = renderSim()
    fireEvent.click(screen.getByRole('tab', { name: 'PAGE LAYOUT' }))
    fireEvent.click(screen.getByRole('button', { name: 'Orientation' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Landscape' }))
    expect(onChange.mock.calls.at(-1)![0].settings.page.orientation).toBe('landscape')
    expect(parseFloat(screen.getByTestId('word-page').style.width)).toBeCloseTo((842 * 4) / 3, 1)
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(onChange.mock.calls.at(-1)![0].settings.page.orientation).toBe('portrait')
  })

  it('writes the header text with alignment through the header dialog', () => {
    const { onChange } = renderSim()
    fireEvent.click(screen.getByRole('tab', { name: 'INSERT' }))
    fireEvent.click(screen.getByRole('button', { name: 'Header' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit Header' }))
    const dlg = screen.getByRole('dialog', { name: 'Edit Header' })
    fireEvent.change(within(dlg).getByLabelText('Header text'), { target: { value: 'Hindi Efficiency Test' } })
    fireEvent.click(within(dlg).getByLabelText('Right'))
    fireEvent.click(within(dlg).getByRole('button', { name: 'OK' }))
    expect(onChange.mock.calls.at(-1)![0].settings.header).toEqual({ text: 'Hindi Efficiency Test', align: 'right' })
    expect(screen.getByTestId('page-header').textContent).toContain('Hindi Efficiency Test')
  })

  it('read-only mode disables editing and the ribbon', () => {
    const { editor } = renderSim({ readOnly: true })
    expect(editor.getAttribute('contenteditable')).toBe('false')
    expect(screen.getByRole('toolbar', { name: 'Ribbon' })).toHaveAttribute('aria-disabled', 'true')
  })
})
