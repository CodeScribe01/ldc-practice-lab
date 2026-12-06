/**
 * Excel 2013-like worksheet simulator for the RSSB LDC efficiency test. State is the contract's WorkbookState
 * (src/features/efficiency/contract.ts), evaluated by the C# backend; all calculation goes through the shared
 * formula engine. Official restrictions: Cut/Copy/Paste, right click, Select All and function keys are blocked.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent, type MouseEvent } from 'react'
import { blockedEfficiencyKey, type CellStyle, type SheetState, type SimulatorProps, type WorkbookState } from '../efficiency/contract.ts'
import { columnName, formatGeneral } from '../../engines/formula/index.ts'
import type { Command, DialogState, FormatCellsResult, PageSetupResult, RibbonTab } from './actions.ts'
import { FormulaBar, SheetTabs, StatusBar } from './chrome.tsx'
import {
  BORDER_PRESETS,
  MARGIN_PRESETS,
  applyBorderPreset,
  applyStyle,
  autoFillDownTarget,
  autoFitColumns,
  autoFitRows,
  canInsertReference,
  clearAll,
  clearContents,
  clearFormats,
  enterIntoRange,
  fillRange,
  formulaRefRects,
  formulaSkills,
  guessSumRange,
  indentPatch,
  parseEntry,
  renameSheet,
  setBorders,
  setCellContent,
  setColumnWidth,
  setGridlines,
  setHeaderFooter,
  setMargins,
  setOrientation,
  setPaperSize,
  setRowHeight,
  setZoom,
  stepDecimals,
  stepFontSize,
  updateSheet,
  validateSheetName,
  type BorderPreset,
} from './commands.ts'
import { FormatCellsDialog, InsertFunctionDialog, MessageBox, PageSetupDialog, SizeDialog, ZoomDialog } from './dialogs.tsx'
import { Grid, type Axis, type DragKind } from './Grid.tsx'
import { IconAppTile, IconRedo, IconUndo } from './icons.tsx'
import {
  GRID_COLS,
  GRID_ROWS,
  MAX_COL_WIDTH,
  MAX_ROW_HEIGHT,
  PAGE_NUMBER_TOKEN,
  addr,
  cellEditText,
  colWidthOf,
  displayedDecimals,
  evaluateCells,
  explicitRowHeight,
  formatRect,
  hasContent,
  normRect,
  normalizeWorkbook,
  parseRef,
  posOf,
  rectCellCount,
  rectContains,
  rectToRef,
  selectionRect,
  selectionRef,
  singleSelection,
  usedRect,
  type CellPos,
  type Rect,
  type Selection,
} from './model.ts'
import { Ribbon } from './Ribbon.tsx'

const UNDO_LIMIT = 200
const COALESCE_MS = 1500

interface History {
  past: WorkbookState[]
  present: WorkbookState
  future: WorkbookState[]
  key: string | null
  at: number
}

interface PointRef {
  start: number
  end: number
  anchor: CellPos
  focus: CellPos
}

interface EditState {
  pos: CellPos
  text: string
  original: string
  /** 'enter': typing replaced the cell (arrows commit); 'edit': caret editing (arrows move the caret). */
  mode: 'enter' | 'edit'
  origin: 'cell' | 'bar'
  point: PointRef | null
}

type Dir = 'up' | 'down' | 'left' | 'right' | 'none'

const ARROWS: Record<string, { dr: number; dc: number; dir: Dir }> = {
  ArrowUp: { dr: -1, dc: 0, dir: 'up' },
  ArrowDown: { dr: 1, dc: 0, dir: 'down' },
  ArrowLeft: { dr: 0, dc: -1, dir: 'left' },
  ArrowRight: { dr: 0, dc: 1, dir: 'right' },
}

const DIR_DELTA: Record<Dir, [number, number]> = { up: [-1, 0], down: [1, 0], left: [0, -1], right: [0, 1], none: [0, 0] }

const clampPos = (p: CellPos): CellPos => ({ col: Math.max(0, Math.min(GRID_COLS - 1, p.col)), row: Math.max(0, Math.min(GRID_ROWS - 1, p.row)) })

function isTextField(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false
  return t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || t.isContentEditable
}

const STYLE_SKILLS: Partial<Record<keyof CellStyle, string>> = {
  bold: 'excel.font.bold',
  italic: 'excel.font.italic',
  strike: 'excel.font.strike',
  fontSize: 'excel.font.size',
  fontColor: 'excel.font.color',
  fill: 'excel.fill',
  hAlign: 'excel.align.horizontal',
  vAlign: 'excel.align.vertical',
  indent: 'excel.align.indent',
  numFmt: 'excel.numberFormat',
}

const VIEW_COMMANDS = new Set<Command['type']>(['showFormulas', 'formulaBar', 'headings', 'blocked'])

export function ExcelSimulator({ initialState, onChange, onEvent, readOnly = false, titleBarExtra, height = '70vh' }: SimulatorProps<WorkbookState>) {
  const [hist, setHist] = useState<History>(() => ({ past: [], present: normalizeWorkbook(initialState), future: [], key: null, at: 0 }))
  const wb = hist.present
  const [sheetIndex, setSheetIndex] = useState(0)
  const si = Math.min(sheetIndex, wb.sheets.length - 1)
  const sheet = wb.sheets[si]
  const values = useMemo(() => evaluateCells(sheet.cells), [sheet.cells])

  const [sel, setSel] = useState<Selection>(() => singleSelection({ col: 0, row: 0 }))
  const [editing, setEditing] = useState<EditState | null>(null)
  const [dialog, setDialog] = useState<DialogState | null>(null)
  const [tab, setTab] = useState<RibbonTab>('home')
  const [toast, setToast] = useState<string | null>(null)
  const [renaming, setRenaming] = useState(false)
  const [showFormulas, setShowFormulas] = useState(false)
  const [showFormulaBar, setShowFormulaBar] = useState(true)
  const [showHeadings, setShowHeadings] = useState(true)
  const [colors, setColors] = useState({ fill: '#FFFF00', font: '#FF0000' })
  const [borderPreset, setBorderPreset] = useState<BorderPreset>('bottom')
  const [scroll, setScroll] = useState<{ key: number; to: CellPos }>({ key: 0, to: { col: 0, row: 0 } })

  const gridRef = useRef<HTMLDivElement>(null)
  const cellEditorRef = useRef<HTMLInputElement>(null)
  const barRef = useRef<HTMLInputElement>(null)
  const caretRef = useRef<number | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const mountedAt = useRef(0)
  const lastSelectEmit = useRef(0)
  const onChangeRef = useRef(onChange)
  const onEventRef = useRef(onEvent)
  const notified = useRef(wb)

  useLayoutEffect(() => {
    onChangeRef.current = onChange
    onEventRef.current = onEvent
  })
  useEffect(() => {
    mountedAt.current = performance.now()
    return () => clearTimeout(toastTimer.current)
  }, [])
  useEffect(() => {
    if (notified.current === wb) return
    notified.current = wb
    onChangeRef.current(wb)
  }, [wb])

  // ---------------------------------------------------------------------------------------- infrastructure

  const emit = useCallback((skill: string, action: string) => {
    onEventRef.current?.({ t: Math.round((performance.now() - mountedAt.current) / 100) / 10, skill, action })
  }, [])

  const showToast = useCallback((msg: string) => {
    setToast(msg)
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 2200)
  }, [])

  const commit = useCallback((fn: (w: WorkbookState) => WorkbookState, coalesce?: string) => {
    setHist((h) => {
      const next = fn(h.present)
      if (next === h.present) return h
      const now = Date.now()
      if (coalesce && h.key === coalesce && now - h.at < COALESCE_MS) return { ...h, present: next, at: now }
      return { past: [...h.past.slice(-(UNDO_LIMIT - 1)), h.present], present: next, future: [], key: coalesce ?? null, at: now }
    })
  }, [])

  const commitSheet = (fn: (s: SheetState) => SheetState, coalesce?: string) => commit((w) => updateSheet(w, si, fn), coalesce)

  const undo = () =>
    setHist((h) => (h.past.length === 0 ? h : { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future], key: null, at: 0 }))
  const redo = () => setHist((h) => (h.future.length === 0 ? h : { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1), key: null, at: 0 }))

  const focusGrid = () => gridRef.current?.focus({ preventScroll: true })
  const focusEditor = (origin: 'cell' | 'bar') => (origin === 'bar' ? barRef.current : cellEditorRef.current)?.focus()

  const select = (next: Selection, scrollTo: CellPos = next.focus) => {
    setSel(next)
    setScroll((s) => ({ key: s.key + 1, to: scrollTo }))
  }

  const emitSelect = (s: Selection) => {
    const r = selectionRect(s)
    if (rectCellCount(r) < 2) return
    const now = performance.now()
    if (now - lastSelectEmit.current < 800) return
    lastSelectEmit.current = now
    emit('excel.select.range', `select ${selectionRef(s)}`)
  }

  // Focus the active editor when editing starts / moves between the cell and the formula bar.
  useLayoutEffect(() => {
    if (!editing) return
    const el = editing.origin === 'bar' ? barRef.current : cellEditorRef.current
    if (!el) return
    if (document.activeElement !== el) el.focus({ preventScroll: true })
    if (caretRef.current !== null) {
      const c = Math.min(caretRef.current, el.value.length)
      el.setSelectionRange(c, c)
      caretRef.current = null
    }
  }, [editing])

  const activeKey = addr(sel.active.col, sel.active.row)
  const activeCell = sheet.cells[activeKey]
  const activeStyle: CellStyle = activeCell?.s ?? {}
  const target = formatRect(sel, sheet)
  const targetRef = rectToRef(target)

  // ---------------------------------------------------------------------------------------- editing

  const startEdit = (pos: CellPos, text: string, mode: EditState['mode'], origin: EditState['origin'] = 'cell') => {
    if (readOnly) return
    caretRef.current = text.length
    setEditing({ pos, text, original: cellEditText(sheet.cells[addr(pos.col, pos.row)]), mode, origin, point: null })
  }

  const cancelEdit = () => {
    setEditing(null)
    focusGrid()
  }

  const caretOf = (e: EditState): { start: number; end: number } => {
    const el = e.origin === 'bar' ? barRef.current : cellEditorRef.current
    const start = el?.selectionStart ?? e.text.length
    return { start, end: el?.selectionEnd ?? start }
  }

  const pointable = (e: EditState): boolean => {
    if (!e.text.startsWith('=')) return false
    if (e.point) return true
    return canInsertReference(e.text.slice(0, caretOf(e).start))
  }

  const insertPoint = (e: EditState, anchor: CellPos, focus: CellPos) => {
    const ref = rectToRef(normRect(anchor, focus))
    const { start, end } = e.point ?? caretOf(e)
    const text = e.text.slice(0, start) + ref + e.text.slice(end)
    caretRef.current = start + ref.length
    setEditing({ ...e, text, point: { start, end: start + ref.length, anchor, focus } })
  }

  const moveAfterEntry = (dir: Dir, s: Selection) => {
    if (dir === 'none') return
    const [dr, dc] = DIR_DELTA[dir]
    const rect = selectionRect(s)
    if (s.mode === 'cells' && rectCellCount(rect) > 1 && rectContains(rect, s.active)) {
      // Enter/Tab move inside a selected range (wrapping), as in Excel.
      let { col, row } = s.active
      if (dr !== 0) {
        row += dr
        if (row > rect.r2) {
          row = rect.r1
          col = col + 1 > rect.c2 ? rect.c1 : col + 1
        } else if (row < rect.r1) {
          row = rect.r2
          col = col - 1 < rect.c1 ? rect.c2 : col - 1
        }
      } else {
        col += dc
        if (col > rect.c2) {
          col = rect.c1
          row = row + 1 > rect.r2 ? rect.r1 : row + 1
        } else if (col < rect.c1) {
          col = rect.c2
          row = row - 1 < rect.r1 ? rect.r2 : row - 1
        }
      }
      const active = { col, row }
      select({ ...s, active }, active)
      return
    }
    const next = clampPos({ col: s.active.col + dc, row: s.active.row + dr })
    select(singleSelection(next))
  }

  /** Commits the cell being edited. Returns false (and shows Excel's message) when the formula is invalid. */
  const commitEdit = (dir: Dir, ctrlEnter = false): boolean => {
    const e = editing
    if (!e) return true
    const r = parseEntry(e.text)
    if (!r.ok) {
      setDialog({
        kind: 'message',
        text: "There's a problem with this formula.",
        detail: `Not trying to type a formula?\nWhen the first character is an equal (=) or minus (-) sign, Excel thinks it's a formula. To enter text, type an apostrophe (') first.\n\n(${r.message})`,
        after: 'editor',
      })
      return false
    }
    const key = addr(e.pos.col, e.pos.row)
    const rect = selectionRect(sel)
    const multi = ctrlEnter && sel.mode === 'cells' && rectCellCount(rect) > 1 && rectContains(rect, e.pos)
    if (e.text !== e.original || multi) {
      commitSheet((s) => (multi ? enterIntoRange(s, rect, e.pos, e.text) : setCellContent(s, key, r.cell)))
      if (r.cell.f) for (const skill of formulaSkills(r.cell.f)) emit(skill, `enter ${r.cell.f} in ${multi ? rectToRef(rect) : key}`)
    }
    setEditing(null)
    if (!multi) moveAfterEntry(dir, sel)
    focusGrid()
    return true
  }

  const onEditorKeyDown = (ev: KeyboardEvent<HTMLInputElement>) => {
    const e = editing
    if (!e) return
    const k = ev.key
    if (k === 'Enter') {
      ev.preventDefault()
      commitEdit(ev.shiftKey ? 'up' : 'down', ev.ctrlKey || ev.metaKey)
    } else if (k === 'Tab') {
      ev.preventDefault()
      commitEdit(ev.shiftKey ? 'left' : 'right')
    } else if (k === 'Escape') {
      ev.preventDefault()
      cancelEdit()
    } else if (ARROWS[k] && e.mode === 'enter') {
      const a = ARROWS[k]
      if (pointable(e)) {
        ev.preventDefault()
        const base = e.point ? e.point.focus : e.pos
        const focus = clampPos({ col: base.col + a.dc, row: base.row + a.dr })
        insertPoint(e, ev.shiftKey && e.point ? e.point.anchor : focus, focus)
      } else if (e.origin === 'cell') {
        ev.preventDefault()
        commitEdit(a.dir)
      }
    }
  }

  // ---------------------------------------------------------------------------------------- navigation

  const filledAt = (col: number, row: number) => hasContent(sheet.cells[addr(col, row)])

  /** Ctrl+Arrow: jump to the edge of the data region. */
  const jumpFrom = (p: CellPos, dr: number, dc: number): CellPos => {
    const inside = (c: number, r: number) => c >= 0 && r >= 0 && c < GRID_COLS && r < GRID_ROWS
    let c = p.col
    let r = p.row
    if (filledAt(c, r) && inside(c + dc, r + dr) && filledAt(c + dc, r + dr)) {
      while (inside(c + dc, r + dr) && filledAt(c + dc, r + dr)) {
        c += dc
        r += dr
      }
      return { col: c, row: r }
    }
    c += dc
    r += dr
    while (inside(c, r) && !filledAt(c, r)) {
      c += dc
      r += dr
    }
    return clampPos({ col: c, row: r })
  }

  const navigate = (dr: number, dc: number, opts: { extend?: boolean; jump?: boolean }) => {
    const from = opts.extend ? sel.focus : sel.active
    const next = opts.jump ? jumpFrom(from, dr, dc) : clampPos({ col: from.col + dc, row: from.row + dr })
    if (opts.extend) {
      const s: Selection = { ...sel, focus: next }
      select(s)
      emitSelect(s)
    } else select(singleSelection(next))
  }

  // ---------------------------------------------------------------------------------------- commands

  const fmtCmd = (patch: Parameters<typeof applyStyle>[2], skill: string | null, action: string) => {
    commitSheet((s) => applyStyle(s, target, patch))
    if (skill) emit(skill, `${action} ${targetRef}`)
  }

  const autoSum = (fn: string) => {
    const rect = selectionRect(sel)
    if (sel.mode === 'cells' && rectCellCount(rect) > 1) {
      // A selected block: fill every empty cell; if none is empty, put the results below each column.
      const cells: CellPos[] = []
      for (let r = rect.r1; r <= rect.r2; r++) for (let c = rect.c1; c <= rect.c2; c++) if (!filledAt(c, r)) cells.push({ col: c, row: r })
      const entries: Array<{ key: string; f: string }> = []
      if (cells.length > 0) {
        for (const p of cells) {
          const g = guessSumRange(values, p)
          if (g) entries.push({ key: addr(p.col, p.row), f: `=${fn}(${rectToRef(g)})` })
        }
      } else if (rect.r2 + 1 < GRID_ROWS) {
        for (let c = rect.c1; c <= rect.c2; c++) entries.push({ key: addr(c, rect.r2 + 1), f: `=${fn}(${rectToRef({ c1: c, c2: c, r1: rect.r1, r2: rect.r2 })})` })
      }
      if (entries.length === 0) return
      commitSheet((s) => entries.reduce((acc, e) => setCellContent(acc, e.key, { f: e.f }), s))
      for (const skill of formulaSkills(entries[0].f)) emit(skill, `AutoSum ${entries.map((e) => e.key).join(',')}`)
      return
    }
    const g = guessSumRange(values, sel.active)
    const ref = g ? rectToRef(g) : ''
    const text = `=${fn}(${ref})`
    const start = fn.length + 2
    caretRef.current = start + ref.length
    setEditing({
      pos: sel.active,
      text,
      original: cellEditText(activeCell),
      mode: 'enter',
      origin: 'cell',
      point: g ? { start, end: start + ref.length, anchor: { col: g.c1, row: g.r1 }, focus: { col: g.c2, row: g.r2 } } : null,
    })
  }

  const insertFunction = (name: string) => {
    if (['SUM', 'AVERAGE', 'MAX', 'MIN', 'COUNT'].includes(name)) {
      autoSum(name)
      return
    }
    caretRef.current = name.length + 2
    setEditing({ pos: sel.active, text: `=${name}(`, original: cellEditText(activeCell), mode: 'enter', origin: 'cell', point: null })
  }

  const run = (cmd: Command) => {
    if (readOnly && !VIEW_COMMANDS.has(cmd.type)) return
    if (editing && cmd.type !== 'blocked' && !VIEW_COMMANDS.has(cmd.type) && !commitEdit('none')) return
    let keepFocus = false
    switch (cmd.type) {
      case 'toggle': {
        const on = !activeStyle[cmd.prop]
        fmtCmd({ [cmd.prop]: on || undefined }, STYLE_SKILLS[cmd.prop] ?? null, on ? `apply ${cmd.prop}` : `remove ${cmd.prop}`)
        break
      }
      case 'underline': {
        const next = activeStyle.underline === cmd.kind ? undefined : cmd.kind
        fmtCmd({ underline: next }, cmd.kind === 'double' ? 'excel.font.doubleUnderline' : 'excel.font.underline', next ? `${cmd.kind} underline` : 'remove underline')
        break
      }
      case 'fontFamily':
        fmtCmd({ fontFamily: cmd.value }, null, 'font')
        break
      case 'fontSize':
        fmtCmd({ fontSize: cmd.value }, 'excel.font.size', `font size ${cmd.value}`)
        break
      case 'growFont': {
        const size = stepFontSize(activeStyle.fontSize ?? 11, cmd.dir)
        fmtCmd({ fontSize: size }, 'excel.font.size', `font size ${size}`)
        break
      }
      case 'fontColor':
        if (cmd.value) setColors((c) => ({ ...c, font: cmd.value as string }))
        fmtCmd({ fontColor: cmd.value }, 'excel.font.color', `font colour ${cmd.value ?? 'automatic'}`)
        break
      case 'fill':
        if (cmd.value) setColors((c) => ({ ...c, fill: cmd.value as string }))
        fmtCmd({ fill: cmd.value }, 'excel.fill', `fill ${cmd.value ?? 'none'}`)
        break
      case 'border':
        setBorderPreset(cmd.preset === 'none' ? borderPreset : cmd.preset)
        commitSheet((s) => applyBorderPreset(s, target, cmd.preset))
        emit('excel.borders', `${BORDER_PRESETS[cmd.preset].label} ${targetRef}`)
        break
      case 'hAlign': {
        const next = (activeStyle.hAlign ?? 'general') === cmd.value ? undefined : cmd.value
        fmtCmd(next === 'center' || !next ? { hAlign: next, indent: undefined } : { hAlign: next }, 'excel.align.horizontal', `align ${next ?? 'general'}`)
        break
      }
      case 'vAlign':
        fmtCmd({ vAlign: cmd.value }, 'excel.align.vertical', `vertical ${cmd.value}`)
        break
      case 'indent':
        fmtCmd((old) => indentPatch(old, cmd.dir), 'excel.align.indent', cmd.dir > 0 ? 'increase indent' : 'decrease indent')
        break
      case 'wrap':
        fmtCmd({ wrap: !activeStyle.wrap || undefined }, null, 'wrap')
        break
      case 'numFmt':
        fmtCmd({ numFmt: cmd.value }, 'excel.numberFormat', `number format ${cmd.value}`)
        break
      case 'decimals': {
        const next = stepDecimals(activeStyle.numFmt, displayedDecimals(values[activeKey] ?? null, activeStyle.numFmt), cmd.dir)
        fmtCmd({ numFmt: next }, 'excel.numberFormat', `number format ${next}`)
        break
      }
      case 'dialog':
        setDialog(cmd.dialog)
        keepFocus = true
        break
      case 'autoSum':
        autoSum(cmd.fn)
        keepFocus = true
        break
      case 'insertFunction':
        insertFunction(cmd.name)
        keepFocus = true
        break
      case 'clear': {
        const fn = cmd.what === 'all' ? clearAll : cmd.what === 'formats' ? clearFormats : clearContents
        commitSheet((s) => fn(s, target))
        break
      }
      case 'fillDir': {
        const rect = normRect(sel.anchor, sel.focus)
        if (sel.mode !== 'cells') break
        const src: Rect = cmd.dir === 'down' ? { ...rect, r2: rect.r1 } : { ...rect, c2: rect.c1 }
        if (rectCellCount(src) === rectCellCount(rect)) break
        commitSheet((s) => fillRange(s, src, rect))
        emit('excel.fillHandle', `fill ${cmd.dir} ${rectToRef(rect)}`)
        break
      }
      case 'autoFitCols':
        commitSheet((s) => autoFitColumns(s, target.c1, target.c2, values))
        emit('excel.dimensions', `autofit columns ${columnName(target.c1)}:${columnName(target.c2)}`)
        break
      case 'autoFitRows':
        commitSheet((s) => autoFitRows(s, target.r1, target.r2))
        emit('excel.dimensions', `autofit rows ${target.r1 + 1}:${target.r2 + 1}`)
        break
      case 'renameSheet':
        setRenaming(true)
        keepFocus = true
        break
      case 'gridlines':
        commitSheet((s) => setGridlines(s, cmd.value))
        emit('excel.sheet.gridlines', cmd.value ? 'show gridlines' : 'hide gridlines')
        break
      case 'zoom':
        commitSheet((s) => setZoom(s, cmd.value), 'zoom')
        if (!cmd.live) emit('excel.sheet.zoom', `zoom ${cmd.value}%`)
        keepFocus = Boolean(cmd.live)
        break
      case 'orientation':
        commitSheet((s) => setOrientation(s, cmd.value))
        emit('excel.page.orientation', cmd.value)
        break
      case 'paperSize':
        commitSheet((s) => setPaperSize(s, cmd.value))
        break
      case 'margins':
        commitSheet((s) => setMargins(s, MARGIN_PRESETS[cmd.preset].margins))
        emit('excel.page.margins', `${cmd.preset} margins`)
        break
      case 'showFormulas':
        setShowFormulas((v) => !v)
        break
      case 'formulaBar':
        setShowFormulaBar((v) => !v)
        break
      case 'headings':
        setShowHeadings((v) => !v)
        break
      case 'undo':
        undo()
        break
      case 'redo':
        redo()
        break
      case 'blocked':
        showToast(cmd.message)
        break
    }
    if (!keepFocus) focusGrid()
  }

  // ---------------------------------------------------------------------------------------- dialogs

  const closeDialog = () => {
    const d = dialog
    setDialog(null)
    if (d?.kind === 'message' && d.after === 'editor' && editing) requestAnimationFrame(() => focusEditor(editing.origin))
    else requestAnimationFrame(focusGrid)
  }

  const onFormatCells = (r: FormatCellsResult) => {
    commitSheet((s) => {
      let n = s
      if (Object.keys(r.patch).length > 0) n = applyStyle(n, target, r.patch)
      if (r.borders) n = setBorders(n, target, r.borders)
      return n
    })
    const p = r.patch
    const emitted = new Set<string>()
    const once = (skill: string, action: string) => {
      if (emitted.has(skill)) return
      emitted.add(skill)
      emit(skill, `${action} ${targetRef} (Format Cells)`)
    }
    for (const k of Object.keys(p) as Array<keyof CellStyle>) {
      if (k === 'underline') once(p.underline === 'double' || p.underline === 'doubleAccounting' ? 'excel.font.doubleUnderline' : 'excel.font.underline', `underline ${p.underline ?? 'none'}`)
      else if (k === 'sup' && p.sup) once('excel.font.superscript', 'superscript')
      else if (k === 'sub' && p.sub) once('excel.font.subscript', 'subscript')
      else if (STYLE_SKILLS[k]) once(STYLE_SKILLS[k] as string, `${k} ${String(p[k] ?? 'default')}`)
    }
    if (r.borders) once('excel.borders', 'borders')
    closeDialog()
  }

  const onPageSetup = (r: PageSetupResult) => {
    const old = sheet.page
    commitSheet((s) => {
      let n = setPaperSize(setOrientation(s, r.orientation), r.size)
      n = setMargins(n, r.margins)
      for (const part of ['header', 'footer'] as const) for (const section of ['left', 'center', 'right'] as const) n = setHeaderFooter(n, part, section, r.texts[part][section])
      return n
    })
    if (old.orientation !== r.orientation) emit('excel.page.orientation', r.orientation)
    if ((Object.keys(r.margins) as Array<keyof typeof r.margins>).some((k) => Math.abs(r.margins[k] - old.margins[k]) > 1e-9)) {
      emit('excel.page.margins', `margins ${r.margins.top}/${r.margins.bottom}/${r.margins.left}/${r.margins.right}`)
    }
    let pageNumber = false
    let headerFooter = false
    for (const part of ['header', 'footer'] as const) {
      for (const section of ['left', 'center', 'right'] as const) {
        const before = old[part][section]
        const after = r.texts[part][section]
        if (before === after) continue
        if (after.includes(PAGE_NUMBER_TOKEN) && !before.includes(PAGE_NUMBER_TOKEN)) pageNumber = true
        if (after.replaceAll(PAGE_NUMBER_TOKEN, '') !== before.replaceAll(PAGE_NUMBER_TOKEN, '')) headerFooter = true
      }
    }
    if (pageNumber) emit('excel.page.pageNumber', 'insert page number')
    if (headerFooter) emit('excel.page.headerFooter', 'edit header/footer')
    closeDialog()
  }

  const onSize = (kind: 'colWidth' | 'rowHeight', n: number) => {
    if (kind === 'colWidth') {
      commitSheet((s) => setColumnWidth(s, target.c1, target.c2, n))
      emit('excel.dimensions', `column width ${columnName(target.c1)}:${columnName(target.c2)} = ${n}`)
    } else {
      commitSheet((s) => setRowHeight(s, target.r1, target.r2, n))
      emit('excel.dimensions', `row height ${target.r1 + 1}:${target.r2 + 1} = ${n}`)
    }
    closeDialog()
  }

  // ---------------------------------------------------------------------------------------- grid callbacks

  const onCellDown = (pos: CellPos, e: { shift: boolean }): DragKind => {
    if (editing) {
      if (pointable(editing)) {
        insertPoint(editing, e.shift && editing.point ? editing.point.anchor : pos, pos)
        return 'point'
      }
      if (!commitEdit('none')) return 'none'
    }
    focusGrid()
    if (e.shift) setSel((s) => ({ ...s, focus: pos, mode: 'cells', active: s.mode === 'cells' ? s.active : s.anchor }))
    else setSel(singleSelection(pos))
    return 'select'
  }

  const onCellDrag = (pos: CellPos, kind: 'select' | 'point') => {
    if (kind === 'point') {
      if (editing?.point && (editing.point.focus.col !== pos.col || editing.point.focus.row !== pos.row)) insertPoint(editing, editing.point.anchor, pos)
      return
    }
    setSel((s) => (s.focus.col === pos.col && s.focus.row === pos.row ? s : { ...s, focus: pos, mode: 'cells' }))
  }

  const onHeaderDown = (axis: Axis, index: number, shift: boolean) => {
    if (editing && !commitEdit('none')) return
    focusGrid()
    const mode = axis === 'col' ? 'cols' : 'rows'
    const p = axis === 'col' ? { col: index, row: 0 } : { col: 0, row: index }
    if (shift && sel.mode === mode) setSel({ ...sel, focus: p })
    else setSel({ active: p, anchor: p, focus: p, mode })
  }

  const onHeaderDrag = (axis: Axis, index: number) => {
    setSel((s) => {
      const focus = axis === 'col' ? { col: index, row: 0 } : { col: 0, row: index }
      return s.focus.col === focus.col && s.focus.row === focus.row ? s : { ...s, focus }
    })
  }

  const onFill = (dest: Rect) => {
    if (readOnly) return
    const src = normRect(sel.anchor, sel.focus)
    commitSheet((s) => fillRange(s, src, dest))
    setSel({ ...sel, anchor: { col: dest.c1, row: dest.r1 }, focus: { col: dest.c2, row: dest.r2 } })
    emit('excel.fillHandle', `fill ${rectToRef(src)} to ${rectToRef(dest)}`)
    focusGrid()
  }

  const onResize = (axis: Axis, index: number, size: number) => {
    const mode = axis === 'col' ? 'cols' : 'rows'
    const r = selectionRect(sel)
    const inSel = sel.mode === mode && (axis === 'col' ? index >= r.c1 && index <= r.c2 : index >= r.r1 && index <= r.r2)
    const [a, b] = inSel ? (axis === 'col' ? [r.c1, r.c2] : [r.r1, r.r2]) : [index, index]
    if (axis === 'col') {
      commitSheet((s) => setColumnWidth(s, a, b, size))
      emit('excel.dimensions', `drag column ${columnName(index)} width ${size}`)
    } else {
      commitSheet((s) => setRowHeight(s, a, b, size))
      emit('excel.dimensions', `drag row ${index + 1} height ${size}`)
    }
  }

  const onAutoFit = (axis: Axis, index: number) => {
    if (axis === 'col') commitSheet((s) => autoFitColumns(s, index, index, values))
    else commitSheet((s) => autoFitRows(s, index, index))
    emit('excel.dimensions', `autofit ${axis === 'col' ? columnName(index) : index + 1}`)
  }

  // ---------------------------------------------------------------------------------------- keyboard

  const onKeyDownCapture = (e: KeyboardEvent<HTMLDivElement>) => {
    const reason = blockedEfficiencyKey(e)
    if (reason) {
      e.preventDefault()
      e.stopPropagation()
      showToast(reason)
    }
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (dialog || renaming || editing) return
    const t = e.target as HTMLElement
    if (isTextField(t)) return
    if (t.tagName === 'BUTTON' && (e.key === 'Enter' || e.key === ' ')) return
    const ctrl = e.ctrlKey || e.metaKey
    const k = e.key
    const arrow = ARROWS[k]
    if (ctrl && !e.altKey) {
      const lower = k.toLowerCase()
      let handled = true
      if (lower === 'z' && !e.shiftKey) run({ type: 'undo' })
      else if (lower === 'y' || (lower === 'z' && e.shiftKey)) run({ type: 'redo' })
      else if (lower === 'b') run({ type: 'toggle', prop: 'bold' })
      else if (lower === 'i') run({ type: 'toggle', prop: 'italic' })
      else if (lower === 'u') run({ type: 'underline', kind: 'single' })
      else if (k === '5') run({ type: 'toggle', prop: 'strike' })
      else if (k === '1') run({ type: 'dialog', dialog: { kind: 'formatCells', tab: 'number' } })
      else if (lower === 'd') run({ type: 'fillDir', dir: 'down' })
      else if (lower === 'r') run({ type: 'fillDir', dir: 'right' })
      else if (k === '`') run({ type: 'showFormulas' })
      else if (k === 'Home') select(singleSelection({ col: 0, row: 0 }))
      else if (k === 'End') {
        const u = usedRect(sheet)
        select(singleSelection(u ? { col: u.c2, row: u.r2 } : { col: 0, row: 0 }))
      } else if (arrow) navigate(arrow.dr, arrow.dc, { extend: e.shiftKey, jump: true })
      else handled = false
      if (handled) e.preventDefault()
      return
    }
    if (e.altKey) {
      if (k === '=') {
        e.preventDefault()
        run({ type: 'autoSum', fn: 'SUM' })
      }
      return
    }
    if (arrow) {
      e.preventDefault()
      navigate(arrow.dr, arrow.dc, { extend: e.shiftKey })
      return
    }
    switch (k) {
      case 'Enter':
        e.preventDefault()
        moveAfterEntry(e.shiftKey ? 'up' : 'down', sel)
        return
      case 'Tab':
        e.preventDefault()
        moveAfterEntry(e.shiftKey ? 'left' : 'right', sel)
        return
      case 'Home':
        e.preventDefault()
        select(singleSelection({ col: 0, row: sel.active.row }))
        return
      case 'PageDown':
      case 'PageUp': {
        e.preventDefault()
        const d = k === 'PageDown' ? 20 : -20
        navigate(d, 0, { extend: e.shiftKey })
        return
      }
      case 'Delete':
        e.preventDefault()
        if (!readOnly) commitSheet((s) => clearContents(s, target))
        return
      case 'Backspace':
        e.preventDefault()
        startEdit(sel.active, '', 'enter')
        return
      case 'Escape':
        return
    }
    if (k.length === 1 && !readOnly) {
      e.preventDefault()
      if (sel.mode !== 'cells') setSel(singleSelection(sel.active))
      startEdit(sel.active, k, 'enter')
    }
  }

  const blockClipboard = (e: ClipboardEvent | DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    showToast('Cut, Copy and Paste are disabled in the efficiency test.')
  }

  const onContextMenu = (e: MouseEvent) => {
    e.preventDefault()
    showToast('The right-click menu is disabled in the efficiency test.')
  }

  // ---------------------------------------------------------------------------------------- derived view data

  const nameBox = editing?.point ? rectToRef(normRect(editing.point.anchor, editing.point.focus)) : selectionRef(sel)
  const formulaText = editing ? editing.text : cellEditText(activeCell)
  const mode = editing ? (editing.point ? 'POINT' : editing.mode === 'enter' ? 'ENTER' : 'EDIT') : readOnly ? 'READ-ONLY' : 'READY'
  const refRects = useMemo(() => (editing ? formulaRefRects(editing.text) : []), [editing])
  const pointRect = editing?.point ? normRect(editing.point.anchor, editing.point.focus) : null

  const stats = useMemo(() => {
    const r = sel.mode === 'cells' ? selectionRect(sel) : formatRect(sel, sheet)
    if (rectCellCount(r) < 2) return null
    let count = 0
    let numbers = 0
    let sum = 0
    for (const [key, v] of Object.entries(values)) {
      const p = posOf(key)
      if (!p || !rectContains(r, p) || v === null || v === '') continue
      count++
      if (typeof v === 'number') {
        numbers++
        sum += v
      }
    }
    if (count < 2) return null
    return { count, sum: numbers > 0 ? sum : null, average: numbers > 0 ? sum / numbers : null }
  }, [sel, sheet, values])

  const editorStyle = editing ? (sheet.cells[addr(editing.pos.col, editing.pos.row)]?.s ?? {}) : {}

  // ---------------------------------------------------------------------------------------- render

  return (
    <div
      className="office-surface relative flex flex-col overflow-hidden border border-[#217346] bg-white text-[#262626] select-none"
      style={{ height, fontFamily: '"Segoe UI", system-ui, sans-serif' }}
      data-testid="excel-simulator"
      onKeyDownCapture={onKeyDownCapture}
      onKeyDown={onKeyDown}
      onContextMenuCapture={onContextMenu}
      onCopyCapture={blockClipboard}
      onCutCapture={blockClipboard}
      onPasteCapture={blockClipboard}
      onDropCapture={blockClipboard}
      onDragStartCapture={(e) => e.preventDefault()}
    >
      {/* title bar */}
      <div className="flex h-[30px] shrink-0 items-center gap-1 bg-white pl-2 text-[12px]">
        <IconAppTile />
        <span className="mx-1 h-4 w-px bg-[#d4d4d4]" />
        <button type="button" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={readOnly || hist.past.length === 0} onMouseDown={(e) => e.preventDefault()} onClick={() => run({ type: 'undo' })} className="flex h-6 w-6 items-center justify-center enabled:hover:bg-[#e3f1e8] disabled:opacity-35">
          <IconUndo />
        </button>
        <button type="button" title="Redo (Ctrl+Y)" aria-label="Redo" disabled={readOnly || hist.future.length === 0} onMouseDown={(e) => e.preventDefault()} onClick={() => run({ type: 'redo' })} className="flex h-6 w-6 items-center justify-center enabled:hover:bg-[#e3f1e8] disabled:opacity-35">
          <IconRedo />
        </button>
        <div className="flex-1 truncate text-center text-[12.5px] text-[#444]">Book1 - Excel</div>
        {titleBarExtra && <div className="flex items-center px-2 text-[12px] font-semibold text-[#217346]">{titleBarExtra}</div>}
        <div className="flex h-full items-center text-[#666]" aria-hidden="true">
          <span className="flex h-full w-10 items-center justify-center">?</span>
          <span className="flex h-full w-10 items-center justify-center">—</span>
          <span className="flex h-full w-10 items-center justify-center">▢</span>
          <span className="flex h-full w-10 items-center justify-center">✕</span>
        </div>
      </div>

      <Ribbon
        tab={tab}
        onTab={setTab}
        onFile={() => showToast('The FILE (Backstage) menu is not used in the efficiency test.')}
        style={activeStyle}
        sheet={sheet}
        activeValue={values[activeKey] ?? null}
        disabled={readOnly}
        run={run}
        fillColor={colors.fill}
        fontColor={colors.font}
        borderPreset={borderPreset}
        showFormulas={showFormulas}
        showFormulaBar={showFormulaBar}
        showHeadings={showHeadings}
      />

      {showFormulaBar && (
        <FormulaBar
          nameBox={nameBox}
          onNameBox={(text) => {
            if (text === '') {
              focusGrid()
              return true
            }
            const r = parseRef(text)
            if (!r) {
              setDialog({ kind: 'message', text: "Reference isn't valid.", after: 'grid' })
              return false
            }
            if (editing && !commitEdit('none')) return false
            const start = { col: r.rect.c1, row: r.rect.r1 }
            const s: Selection = { active: start, anchor: start, focus: { col: r.rect.c2, row: r.rect.r2 }, mode: r.mode }
            select(s, start)
            emitSelect(s)
            focusGrid()
            return true
          }}
          text={formulaText}
          editing={Boolean(editing)}
          readOnly={readOnly}
          inputRef={barRef}
          onFocus={() => {
            if (readOnly) return
            if (!editing) setEditing({ pos: sel.active, text: cellEditText(activeCell), original: cellEditText(activeCell), mode: 'edit', origin: 'bar', point: null })
            else if (editing.origin !== 'bar') setEditing({ ...editing, origin: 'bar', mode: 'edit' })
          }}
          onChange={(text) => setEditing((e) => (e ? { ...e, text, point: null } : e))}
          onKeyDown={onEditorKeyDown}
          onCancel={cancelEdit}
          onEnter={() => commitEdit('none')}
          onInsertFunction={() => run({ type: 'dialog', dialog: { kind: 'insertFunction' } })}
        />
      )}

      <Grid
        sheet={sheet}
        values={values}
        selection={sel}
        editor={editing ? { pos: editing.pos, text: editing.text, style: editorStyle } : null}
        pointRect={pointRect}
        refRects={refRects}
        showFormulas={showFormulas}
        showHeadings={showHeadings}
        readOnly={readOnly}
        scrollKey={scroll.key}
        scrollTo={scroll.to}
        focusRef={gridRef}
        editorRef={cellEditorRef}
        onCellDown={onCellDown}
        onCellDrag={onCellDrag}
        onDragEnd={(kind) => {
          if (kind !== 'point') emitSelect(sel)
        }}
        onCellDoubleClick={(pos) => {
          if (readOnly || editing) return
          setSel(singleSelection(pos))
          startEdit(pos, cellEditText(sheet.cells[addr(pos.col, pos.row)]), 'edit')
        }}
        onHeaderDown={onHeaderDown}
        onHeaderDrag={onHeaderDrag}
        onFill={onFill}
        onFillDoubleClick={() => {
          const dest = autoFillDownTarget(sheet, normRect(sel.anchor, sel.focus))
          if (dest) onFill(dest)
        }}
        onResize={onResize}
        onAutoFit={onAutoFit}
        onCorner={() => showToast('Select All is disabled in the efficiency test.')}
        onEditorChange={(text) => setEditing((e) => (e ? { ...e, text, point: null } : e))}
        onEditorKeyDown={onEditorKeyDown}
        onEditorFocus={() => setEditing((e) => (e && e.origin !== 'cell' ? { ...e, origin: 'cell', mode: 'edit' } : e))}
      />

      <SheetTabs
        names={wb.sheets.map((s) => s.name)}
        active={si}
        renaming={renaming}
        readOnly={readOnly}
        onSelect={(i) => {
          if (editing && !commitEdit('none')) return
          setSheetIndex(i)
          setSel(singleSelection({ col: 0, row: 0 }))
          focusGrid()
        }}
        onStartRename={() => {
          if (editing && !commitEdit('none')) return
          setRenaming(true)
        }}
        onRename={(name, fromBlur) => {
          if (name === sheet.name) {
            setRenaming(false)
            focusGrid()
            return true
          }
          const error = validateSheetName(wb, si, name)
          if (error) {
            if (fromBlur) {
              setRenaming(false)
              return true
            }
            setRenaming(false)
            setDialog({ kind: 'message', text: error, after: 'grid' })
            return false
          }
          commit((w) => renameSheet(w, si, name))
          emit('excel.sheet.rename', `rename sheet to ${name}`)
          setRenaming(false)
          focusGrid()
          return true
        }}
        onCancelRename={() => {
          setRenaming(false)
          focusGrid()
        }}
        onBlocked={showToast}
      />

      <StatusBar
        mode={mode}
        stats={stats}
        zoom={sheet.zoom}
        readOnly={readOnly}
        onZoom={(z, live) => run({ type: 'zoom', value: z, live })}
        onZoomDialog={() => run({ type: 'dialog', dialog: { kind: 'zoom' } })}
        format={(n) => formatGeneral(n)}
      />

      {toast && (
        <div role="alert" className="pointer-events-none absolute bottom-10 left-1/2 z-[70] -translate-x-1/2 rounded border border-[#c9a227] bg-[#fff4ce] px-3 py-1.5 text-[12.5px] text-[#5c4400] shadow-md">
          {toast}
        </div>
      )}

      {dialog?.kind === 'formatCells' && (
        <FormatCellsDialog style={activeStyle} sample={values[activeKey] ?? null} initialTab={dialog.tab} multi={rectCellCount(target) > 1} onOk={onFormatCells} onCancel={closeDialog} />
      )}
      {dialog?.kind === 'pageSetup' && <PageSetupDialog sheet={sheet} initialTab={dialog.tab} onOk={onPageSetup} onCancel={closeDialog} />}
      {dialog?.kind === 'colWidth' && <SizeDialog title="Column Width" label="Column width:" initial={colWidthOf(sheet, sel.active.col)} max={MAX_COL_WIDTH} onOk={(n) => onSize('colWidth', n)} onCancel={closeDialog} />}
      {dialog?.kind === 'rowHeight' && <SizeDialog title="Row Height" label="Row height:" initial={explicitRowHeight(sheet, sel.active.row) ?? 15} max={MAX_ROW_HEIGHT} onOk={(n) => onSize('rowHeight', n)} onCancel={closeDialog} />}
      {dialog?.kind === 'zoom' && (
        <ZoomDialog
          zoom={sheet.zoom}
          onOk={(z) => {
            commitSheet((s) => setZoom(s, z))
            emit('excel.sheet.zoom', `zoom ${z}%`)
            closeDialog()
          }}
          onCancel={closeDialog}
        />
      )}
      {dialog?.kind === 'insertFunction' && (
        <InsertFunctionDialog
          onOk={(name) => {
            setDialog(null)
            insertFunction(name)
          }}
          onCancel={closeDialog}
        />
      )}
      {dialog?.kind === 'message' && <MessageBox title={dialog.title} text={dialog.text} detail={dialog.detail} onClose={closeDialog} />}
    </div>
  )
}
