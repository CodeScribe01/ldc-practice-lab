import { cleanup, createEvent, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import raw from '../../../../content/papers/rssb-2026-official-sample-excel-en.json?raw'
import type { SimulatorEvent, WorkbookState } from '../efficiency/contract.ts'
import { ExcelSimulator } from './ExcelSimulator.tsx'

afterEach(cleanup)

const sample = (): WorkbookState => (JSON.parse(raw) as { spreadsheet: WorkbookState }).spreadsheet

function setup(props: { readOnly?: boolean } = {}) {
  const onChange = vi.fn<(s: WorkbookState) => void>()
  const onEvent = vi.fn<(e: SimulatorEvent) => void>()
  render(<ExcelSimulator initialState={sample()} onChange={onChange} onEvent={onEvent} titleBarExtra={<span>Time left 09:59</span>} {...props} />)
  const last = (): WorkbookState => {
    const calls = onChange.mock.calls
    if (calls.length === 0) throw new Error('onChange was not called')
    return calls[calls.length - 1][0]
  }
  return { onChange, onEvent, last, grid: screen.getByTestId('excel-grid'), cells: screen.getByTestId('excel-cells') }
}

// Default geometry at 100%: A=64px, B=117px (16 ch), C=64, D=64, E=89 (12 ch); rows are 20px.
const E2 = { clientX: 320, clientY: 30 }
const E7 = { clientX: 320, clientY: 130 }

function goTo(ref: string) {
  const box = screen.getByLabelText('Name Box')
  fireEvent.focus(box)
  fireEvent.change(box, { target: { value: ref } })
  fireEvent.keyDown(box, { key: 'Enter' })
}

function type(grid: HTMLElement, text: string) {
  fireEvent.keyDown(grid, { key: text[0] })
  const editor = screen.getByTestId('excel-cell-editor')
  fireEvent.change(editor, { target: { value: text } })
  fireEvent.keyDown(editor, { key: 'Enter' })
}

describe('ExcelSimulator', () => {
  it('mounts with the official sample', () => {
    setup()
    expect(screen.getByText('Total Score')).toBeInTheDocument()
    expect(screen.getByText('Anita Sharma')).toBeInTheDocument()
    expect(screen.getByText('Time left 09:59')).toBeInTheDocument()
    expect(screen.getByLabelText('Name Box')).toHaveValue('A1')
    expect(screen.getByTestId('excel-formula-bar')).toHaveValue('Roll No')
  })

  it('clicking a cell then typing a formula updates onChange, the value and the events', () => {
    const { cells, grid, last, onEvent } = setup()
    fireEvent.mouseDown(cells, { ...E2, button: 0 })
    fireEvent.mouseUp(document)
    expect(screen.getByLabelText('Name Box')).toHaveValue('E2')
    type(grid, '=c2+d2')
    expect(last().sheets[0].cells.E2).toEqual({ f: '=C2+D2' })
    expect(screen.getByText('135')).toBeInTheDocument()
    expect(screen.getByLabelText('Name Box')).toHaveValue('E3')
    expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ skill: 'excel.formula.basic' }))
    type(grid, '42')
    expect(last().sheets[0].cells.E3).toEqual({ v: 42 })
  })

  it('keeps editing and shows a message for an invalid formula', () => {
    const { grid, onChange } = setup()
    goTo('F2')
    fireEvent.keyDown(grid, { key: '=' })
    const editor = screen.getByTestId('excel-cell-editor')
    fireEvent.change(editor, { target: { value: '=C2+' } })
    fireEvent.keyDown(editor, { key: 'Enter' })
    expect(screen.getByRole('dialog')).toHaveTextContent("There's a problem with this formula.")
    expect(screen.getByTestId('excel-cell-editor')).toHaveValue('=C2+')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('fill handle drag copies =SUM(C2:D2) down to E7', () => {
    const { grid, last, onEvent } = setup()
    goTo('E2')
    type(grid, '=SUM(C2:D2)')
    goTo('E2')
    fireEvent.mouseDown(screen.getByTestId('excel-fill-handle'), { button: 0 })
    fireEvent.mouseMove(document, E7)
    fireEvent.mouseUp(document, E7)
    const cells = last().sheets[0].cells
    expect(cells.E7).toEqual({ f: '=SUM(C7:D7)' })
    expect(cells.E4).toEqual({ f: '=SUM(C4:D4)' })
    expect(screen.getByText('175')).toBeInTheDocument()
    expect(screen.getByLabelText('Name Box')).toHaveValue('E2:E7')
    expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ skill: 'excel.fillHandle' }))
  })

  it('Ctrl+B bolds the selected range and Ctrl+Z undoes it', () => {
    const { grid, last, onEvent } = setup()
    goTo('A1:E1')
    fireEvent.keyDown(grid, { key: 'b', ctrlKey: true })
    const bolded = last().sheets[0].cells
    for (const a of ['A1', 'B1', 'C1', 'D1', 'E1']) expect(bolded[a].s).toEqual({ bold: true })
    expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ skill: 'excel.font.bold' }))
    fireEvent.keyDown(grid, { key: 'z', ctrlKey: true })
    expect(last().sheets[0].cells.A1).toEqual({ v: 'Roll No' })
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('blocks Cut/Copy/Paste, Select All, F2 and the right-click menu', () => {
    const { grid, cells } = setup()
    const copy = createEvent.keyDown(grid, { key: 'c', ctrlKey: true })
    fireEvent(grid, copy)
    expect(copy.defaultPrevented).toBe(true)
    expect(screen.getByRole('alert')).toHaveTextContent('Cut, Copy and Paste are disabled in the efficiency test.')
    expect(fireEvent.keyDown(grid, { key: 'v', ctrlKey: true })).toBe(false)
    expect(fireEvent.keyDown(grid, { key: 'x', ctrlKey: true })).toBe(false)
    expect(fireEvent.keyDown(grid, { key: 'a', ctrlKey: true })).toBe(false)
    expect(fireEvent.keyDown(grid, { key: 'F2' })).toBe(false)
    expect(screen.queryByTestId('excel-cell-editor')).toBeNull()
    expect(fireEvent.contextMenu(cells)).toBe(false)
    expect(screen.getByRole('alert')).toHaveTextContent('right-click')
    expect(fireEvent.paste(grid)).toBe(false)
  })

  it('applies column width and borders from the ribbon', () => {
    const { last, onEvent } = setup()
    goTo('B2')
    fireEvent.click(screen.getByRole('button', { name: 'Format' }))
    fireEvent.click(screen.getByRole('menuitem', { name: /^Column Width…/ }))
    const dialog = screen.getByRole('dialog', { name: 'Column Width' })
    fireEvent.change(within(dialog).getByLabelText('Column width'), { target: { value: '20' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }))
    expect(last().sheets[0].colWidths).toEqual({ B: 20, E: 12 })
    expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ skill: 'excel.dimensions' }))

    goTo('A1:E7')
    fireEvent.click(screen.getByRole('button', { name: 'Borders options' }))
    fireEvent.click(screen.getByRole('menuitem', { name: /Thick Box Border/ }))
    const cells = last().sheets[0].cells
    expect(cells.A1.s?.borders).toEqual({ top: 'thick', left: 'thick' })
    expect(cells.E7.s?.borders).toEqual({ bottom: 'thick', right: 'thick' })
  })

  it('sets custom margins, header text and the page number in the footer', () => {
    const { last, onEvent } = setup()
    fireEvent.click(screen.getByRole('tab', { name: 'PAGE LAYOUT' }))
    fireEvent.click(screen.getByRole('button', { name: 'Margins' }))
    fireEvent.click(screen.getByRole('menuitem', { name: /Custom Margins/ }))
    let dialog = screen.getByRole('dialog', { name: 'Page Setup' })
    for (const side of ['Top:', 'Bottom:', 'Left:', 'Right:']) fireEvent.change(within(dialog).getByLabelText(`${side} margin`), { target: { value: '1' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }))
    expect(last().sheets[0].page.margins).toEqual({ top: 1, bottom: 1, left: 1, right: 1, header: 0.3, footer: 0.3 })

    fireEvent.click(screen.getByRole('tab', { name: 'INSERT' }))
    fireEvent.click(screen.getByRole('button', { name: /Header & Footer/ }))
    dialog = screen.getByRole('dialog', { name: 'Page Setup' })
    fireEvent.change(within(dialog).getByLabelText('header center section'), { target: { value: 'Student Marks' } })
    fireEvent.focus(within(dialog).getByLabelText('footer center section'))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Page Number' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }))
    const page = last().sheets[0].page
    expect(page.header.center).toBe('Student Marks')
    expect(page.footer.center).toBe('&[Page]')
    const skills = onEvent.mock.calls.map((c) => c[0].skill)
    expect(skills).toEqual(expect.arrayContaining(['excel.page.margins', 'excel.page.headerFooter', 'excel.page.pageNumber']))
  })

  it('renames the sheet by double-clicking its tab, hides gridlines and zooms', () => {
    const { last, onEvent } = setup()
    fireEvent.doubleClick(screen.getByRole('tab', { name: 'Sheet1' }))
    const input = screen.getByLabelText('Sheet name')
    fireEvent.change(input, { target: { value: 'Report' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(last().sheets[0].name).toBe('Report')
    expect(onEvent.mock.calls.filter((c) => c[0].skill === 'excel.sheet.rename')).toHaveLength(1)

    fireEvent.click(screen.getByRole('tab', { name: 'VIEW' }))
    fireEvent.click(screen.getByLabelText('Gridlines'))
    expect(last().sheets[0].showGridlines).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Zoom In' }))
    fireEvent.click(screen.getByRole('button', { name: 'Zoom In' }))
    expect(last().sheets[0].zoom).toBe(120)
  })

  it('readOnly ignores typing and disables the ribbon', () => {
    const { grid, onChange } = setup({ readOnly: true })
    fireEvent.keyDown(grid, { key: 'x' })
    expect(screen.queryByTestId('excel-cell-editor')).toBeNull()
    expect(screen.getByRole('button', { name: 'Bold' })).toBeDisabled()
    expect(onChange).not.toHaveBeenCalled()
  })
})
