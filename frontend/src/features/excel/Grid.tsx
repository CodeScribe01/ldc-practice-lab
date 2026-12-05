/**
 * Worksheet grid: virtualised cell rendering, selection overlay, fill handle, header selection/resizing and the
 * in-cell editor. All hit-testing is geometric (pointer position -> row/column), so overlays never get in the way.
 */
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode, type Ref } from 'react'
import type { BorderLine, CellStyle, SheetState } from '../efficiency/contract.ts'
import { columnName, type CellValue } from '../../engines/formula/index.ts'
import { fillTarget } from './commands.ts'
import { EXCEL_GREEN } from './actions.ts'
import {
  DEFAULT_FONT_SIZE,
  GRID_COLS,
  GRID_ROWS,
  addr,
  autoRowHeightFor,
  colWidthOf,
  colWidthToPx,
  estimateTextWidth,
  explicitRowHeight,
  fontStack,
  formatCellValue,
  hasContent,
  normRect,
  posOf,
  pxToColWidth,
  pxToRowHeight,
  rowHeightToPx,
  selectionRect,
  valueKind,
  type CellPos,
  type Rect,
  type Selection,
} from './model.ts'

const GRIDLINE = '#d9d9d9'
const HEADER_BG = '#f3f3f3'
const HEADER_LINE = '#c9c9c9'
const REF_COLORS = ['#3c6fd1', '#d13c3c', '#8a3cc4', '#2e9e4f', '#d9822b', '#2b9fb3']

export type DragKind = 'select' | 'point' | 'none'
export type Axis = 'col' | 'row'

export interface GridEditor {
  pos: CellPos
  text: string
  style: CellStyle
}

export interface GridProps {
  sheet: SheetState
  values: Readonly<Record<string, CellValue>>
  selection: Selection
  editor: GridEditor | null
  pointRect: Rect | null
  refRects: Rect[]
  showFormulas: boolean
  showHeadings: boolean
  readOnly: boolean
  /** Changing this number scrolls the active cell (or `scrollTo`) into view. */
  scrollKey: number
  scrollTo: CellPos
  focusRef: Ref<HTMLDivElement>
  editorRef: Ref<HTMLInputElement>
  onCellDown: (pos: CellPos, e: { shift: boolean }) => DragKind
  onCellDrag: (pos: CellPos, kind: 'select' | 'point') => void
  onDragEnd: (kind: 'select' | 'point' | 'header') => void
  onCellDoubleClick: (pos: CellPos) => void
  onHeaderDown: (axis: Axis, index: number, shift: boolean) => void
  onHeaderDrag: (axis: Axis, index: number) => void
  onFill: (dest: Rect) => void
  onFillDoubleClick: () => void
  onResize: (axis: Axis, index: number, size: number) => void
  onAutoFit: (axis: Axis, index: number) => void
  onCorner: () => void
  onEditorChange: (text: string) => void
  onEditorKeyDown: (e: KeyboardEvent<HTMLInputElement>) => void
  onEditorFocus: () => void
}

interface Geometry {
  z: number
  colW: number[]
  colX: number[]
  rowH: number[]
  rowY: number[]
  headerW: number
  headerH: number
}

function range(a: number, b: number): number[] {
  return Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i)
}

/** Largest index i with arr[i] <= x (arr ascending), clamped to [0, n-1]. */
function indexAt(arr: number[], x: number, n: number): number {
  let lo = 0
  let hi = n - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (arr[mid] <= x) lo = mid
    else hi = mid - 1
  }
  return lo
}

function useGeometry(sheet: SheetState, values: Readonly<Record<string, CellValue>>, showHeadings: boolean): Geometry {
  return useMemo(() => {
    const z = sheet.zoom / 100
    const colW: number[] = []
    const colX: number[] = [0]
    for (let c = 0; c < GRID_COLS; c++) {
      const w = Math.round(colWidthToPx(colWidthOf(sheet, c)) * z)
      colW.push(w)
      colX.push(colX[c] + w)
    }
    // Rows without an explicit height grow for big fonts and wrapped text, as in Excel.
    const auto = new Map<number, number>()
    for (const [key, cell] of Object.entries(sheet.cells)) {
      const p = posOf(key)
      if (!p || p.row >= GRID_ROWS || explicitRowHeight(sheet, p.row) !== undefined) continue
      const s = cell.s
      const line = autoRowHeightFor(s?.fontSize ?? DEFAULT_FONT_SIZE)
      let h = line
      if (s?.wrap && hasContent(cell)) {
        const text = formatCellValue(values[key] ?? null, s.numFmt)
        const avail = Math.max(10, colWidthToPx(colWidthOf(sheet, p.col)) - 6)
        const lines = text.split('\n').reduce((n, part) => n + Math.max(1, Math.ceil(estimateTextWidth(part, s) / avail)), 0)
        h = Math.min(409, lines * line)
      }
      if (h > (auto.get(p.row) ?? 0)) auto.set(p.row, h)
    }
    const rowH: number[] = []
    const rowY: number[] = [0]
    for (let r = 0; r < GRID_ROWS; r++) {
      const pts = explicitRowHeight(sheet, r) ?? auto.get(r) ?? 15
      const h = Math.round(rowHeightToPx(pts) * z)
      rowH.push(h)
      rowY.push(rowY[r] + h)
    }
    const headerW = showHeadings ? Math.round(Math.max(26, 34 * z)) : 0
    const headerH = showHeadings ? Math.round(Math.max(14, 20 * z)) : 0
    return { z, colW, colX, rowH, rowY, headerW, headerH }
  }, [sheet, values, showHeadings])
}

function rectPx(g: Geometry, r: Rect) {
  return { x: g.colX[r.c1], y: g.rowY[r.r1], w: g.colX[r.c2 + 1] - g.colX[r.c1], h: g.rowY[r.r2 + 1] - g.rowY[r.r1] }
}

const BORDER_CSS: Record<BorderLine, string> = {
  thin: '1px solid #000',
  medium: '2px solid #000',
  thick: '3px solid #000',
  double: '3px double #000',
  dotted: '1px dotted #000',
  dashed: '1px dashed #000',
}

function textDecoration(s: CellStyle, z: number): CSSProperties {
  const lines: string[] = []
  const u = s.underline && s.underline !== 'none' ? s.underline : null
  if (u) lines.push('underline')
  if (s.strike) lines.push('line-through')
  if (lines.length === 0) return {}
  return {
    textDecorationLine: lines.join(' '),
    textDecorationStyle: u === 'double' || u === 'doubleAccounting' ? 'double' : 'solid',
    textUnderlineOffset: u === 'singleAccounting' || u === 'doubleAccounting' ? `${Math.round(3 * z)}px` : undefined,
  }
}

interface VisibleWindow {
  c0: number
  c1: number
  r0: number
  r1: number
}

const CellsLayer = memo(function CellsLayer({ sheet, values, g, win, showFormulas }: { sheet: SheetState; values: Readonly<Record<string, CellValue>>; g: Geometry; win: VisibleWindow; showFormulas: boolean }) {
  const z = g.z
  const lines: ReactNode[] = []
  if (sheet.showGridlines) {
    const top = g.rowY[win.r0]
    const height = g.rowY[win.r1 + 1] - top
    const left = g.colX[win.c0]
    const width = g.colX[win.c1 + 1] - left
    for (let c = win.c0; c <= win.c1; c++) {
      if (g.colW[c] > 0) lines.push(<div key={`v${c}`} style={{ position: 'absolute', left: g.colX[c + 1] - 1, top, width: 1, height, background: GRIDLINE }} />)
    }
    for (let r = win.r0; r <= win.r1; r++) {
      if (g.rowH[r] > 0) lines.push(<div key={`h${r}`} style={{ position: 'absolute', top: g.rowY[r + 1] - 1, left, height: 1, width, background: GRIDLINE }} />)
    }
  }
  const fills: ReactNode[] = []
  const texts: ReactNode[] = []
  const borders: ReactNode[] = []
  const empty = (col: number, row: number): boolean => !hasContent(sheet.cells[addr(col, row)])
  for (const [key, cell] of Object.entries(sheet.cells)) {
    const p = posOf(key)
    if (!p || p.row < win.r0 || p.row > win.r1 || p.col < win.c0 - 12 || p.col > win.c1 + 12 || p.col >= GRID_COLS) continue
    const x = g.colX[p.col]
    const y = g.rowY[p.row]
    const w = g.colW[p.col]
    const h = g.rowH[p.row]
    if (w === 0 || h === 0) continue
    const s = cell.s ?? {}
    if (s.fill) fills.push(<div key={key} style={{ position: 'absolute', left: x, top: y, width: w, height: h, background: s.fill }} />)
    if (s.borders && Object.keys(s.borders).length > 0) {
      const b = s.borders
      borders.push(
        <div
          key={key}
          style={{
            position: 'absolute',
            left: x - 1,
            top: y - 1,
            width: w + 1,
            height: h + 1,
            boxSizing: 'border-box',
            borderTop: b.top ? BORDER_CSS[b.top] : undefined,
            borderBottom: b.bottom ? BORDER_CSS[b.bottom] : undefined,
            borderLeft: b.left ? BORDER_CSS[b.left] : undefined,
            borderRight: b.right ? BORDER_CSS[b.right] : undefined,
          }}
        />,
      )
    }
    const value = values[key] ?? null
    const formulaView = showFormulas && typeof cell.f === 'string'
    const text = formulaView ? (cell.f as string) : formatCellValue(value, s.numFmt)
    if (text === '') continue
    const kind = formulaView ? 'text' : valueKind(value)
    let align = s.hAlign ?? 'general'
    if (align === 'general') align = kind === 'number' ? 'right' : kind === 'bool' || kind === 'error' ? 'center' : 'left'
    const wrap = Boolean(s.wrap) || align === 'justify'
    const indentPx = (s.indent ?? 0) * 9 * z
    let left = x
    let width = w
    if (!wrap && kind === 'text') {
      const extra = estimateTextWidth(text, s) * z + 5 * z + indentPx - w
      if (extra > 0) {
        const grow = (dir: 1 | -1, limit: number): number => {
          let add = 0
          for (let c = p.col + dir; add < limit && c >= 0 && c < GRID_COLS && empty(c, p.row); c += dir) add += g.colW[c]
          return add
        }
        if (align === 'left') width += grow(1, extra)
        else if (align === 'right') {
          const add = grow(-1, extra)
          left -= add
          width += add
        } else {
          const add = Math.min(grow(1, extra / 2), grow(-1, extra / 2))
          left -= add
          width += 2 * add
        }
      }
    }
    const vAlign = s.vAlign ?? 'bottom'
    const script = s.sup ? 'super' : s.sub ? 'sub' : undefined
    texts.push(
      <div
        key={key}
        data-cell={key}
        style={{
          position: 'absolute',
          left,
          top: y,
          width: Math.max(0, width - 1),
          height: Math.max(0, h - 1),
          display: 'flex',
          alignItems: vAlign === 'top' ? 'flex-start' : vAlign === 'center' ? 'center' : 'flex-end',
          justifyContent: wrap ? 'stretch' : align === 'left' ? 'flex-start' : align === 'center' ? 'center' : 'flex-end',
          paddingLeft: 2 * z + (align === 'left' ? indentPx : 0),
          paddingRight: 2 * z + (align === 'right' ? indentPx : 0),
          overflow: 'hidden',
          whiteSpace: wrap ? 'pre-wrap' : 'pre',
          overflowWrap: wrap ? 'anywhere' : undefined,
          textAlign: wrap ? (align as CSSProperties['textAlign']) : undefined,
          fontFamily: fontStack(s.fontFamily),
          fontSize: ((s.fontSize ?? DEFAULT_FONT_SIZE) * 4 * z) / 3,
          fontWeight: s.bold ? 700 : 400,
          fontStyle: s.italic ? 'italic' : 'normal',
          color: s.fontColor ?? '#000',
          lineHeight: 1.2,
        }}
      >
        <span style={{ width: wrap ? '100%' : undefined }}>
          <span style={{ ...textDecoration(s, z), verticalAlign: script, fontSize: script ? '70%' : undefined }}>{text}</span>
        </span>
      </div>,
    )
  }
  return (
    <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
      {lines}
      {fills}
      {texts}
      {borders}
    </div>
  )
})

function Box({ r, g, style }: { r: Rect; g: Geometry; style: CSSProperties }) {
  const p = rectPx(g, r)
  return <div style={{ position: 'absolute', left: p.x - 2, top: p.y - 2, width: p.w + 3, height: p.h + 3, boxSizing: 'border-box', pointerEvents: 'none', ...style }} />
}

type Drag =
  | { kind: 'select' }
  | { kind: 'point' }
  | { kind: 'header'; axis: Axis }
  | { kind: 'fill'; src: Rect }
  | { kind: 'resize'; axis: Axis; index: number; start: number; orig: number }

export function Grid(props: GridProps) {
  const { sheet, values, selection, editor, showFormulas, showHeadings, readOnly } = props
  const g = useGeometry(sheet, values, showHeadings)
  const viewportRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const colStripRef = useRef<HTMLDivElement>(null)
  const rowStripRef = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ left: 0, top: 0, w: 1100, h: 600 })
  const [fillPreview, setFillPreview] = useState<Rect | null>(null)
  const [resize, setResize] = useState<{ axis: Axis; index: number; px: number } | null>(null)
  const latest = useRef(props)
  const geo = useRef(g)
  const viewSize = useRef(view)
  useLayoutEffect(() => {
    latest.current = props
    geo.current = g
    viewSize.current = view
  })

  // Viewport size (ResizeObserver is missing in jsdom: keep the default window).
  useEffect(() => {
    const el = viewportRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => {
      if (el.clientWidth > 0 && el.clientHeight > 0) setView((v) => ({ ...v, w: el.clientWidth, h: el.clientHeight }))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const frame = useRef(0)
  const onScroll = () => {
    const el = viewportRef.current
    if (!el) return
    if (colStripRef.current) colStripRef.current.style.transform = `translateX(${-el.scrollLeft}px)`
    if (rowStripRef.current) rowStripRef.current.style.transform = `translateY(${-el.scrollTop}px)`
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(() => setView((v) => (v.left === el.scrollLeft && v.top === el.scrollTop ? v : { ...v, left: el.scrollLeft, top: el.scrollTop })))
  }

  // Scroll the requested cell into view.
  useEffect(() => {
    const el = viewportRef.current
    const target = latest.current.scrollTo
    const gg = geo.current
    if (!el) return
    const x1 = gg.colX[target.col]
    const x2 = gg.colX[target.col + 1]
    const y1 = gg.rowY[target.row]
    const y2 = gg.rowY[target.row + 1]
    const w = el.clientWidth || viewSize.current.w
    const h = el.clientHeight || viewSize.current.h
    if (x1 < el.scrollLeft) el.scrollLeft = x1
    else if (x2 > el.scrollLeft + w) el.scrollLeft = Math.min(x1, x2 - w + 2)
    if (y1 < el.scrollTop) el.scrollTop = y1
    else if (y2 > el.scrollTop + h) el.scrollTop = Math.min(y1, y2 - h + 2)
  }, [props.scrollKey])

  const win: VisibleWindow = useMemo(
    () => ({
      c0: Math.max(0, indexAt(g.colX, view.left, GRID_COLS) - 1),
      c1: Math.min(GRID_COLS - 1, indexAt(g.colX, view.left + view.w, GRID_COLS) + 1),
      r0: Math.max(0, indexAt(g.rowY, view.top, GRID_ROWS) - 1),
      r1: Math.min(GRID_ROWS - 1, indexAt(g.rowY, view.top + view.h, GRID_ROWS) + 1),
    }),
    [g, view],
  )

  // ---------------------------------------------------------------------------------------- pointer helpers

  const cellFromClient = (clientX: number, clientY: number): CellPos => {
    const rect = contentRef.current?.getBoundingClientRect()
    const gg = geo.current
    const x = clientX - (rect?.left ?? 0)
    const y = clientY - (rect?.top ?? 0)
    return { col: indexAt(gg.colX, Math.max(0, x), GRID_COLS), row: indexAt(gg.rowY, Math.max(0, y), GRID_ROWS) }
  }

  const headerIndex = (axis: Axis, clientX: number, clientY: number): number => {
    const strip = axis === 'col' ? colStripRef.current : rowStripRef.current
    const rect = strip?.getBoundingClientRect()
    const gg = geo.current
    return axis === 'col' ? indexAt(gg.colX, Math.max(0, clientX - (rect?.left ?? 0)), GRID_COLS) : indexAt(gg.rowY, Math.max(0, clientY - (rect?.top ?? 0)), GRID_ROWS)
  }

  const autoScroll = (clientX: number, clientY: number) => {
    const el = viewportRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    if (r.width === 0) return
    if (clientY > r.bottom - 12) el.scrollTop += 20
    else if (clientY < r.top + 4) el.scrollTop -= 20
    if (clientX > r.right - 12) el.scrollLeft += 30
    else if (clientX < r.left + 4) el.scrollLeft -= 30
  }

  const startDrag = (drag: Drag) => {
    const move = (e: MouseEvent) => {
      const h = latest.current
      if (drag.kind === 'select' || drag.kind === 'point') {
        autoScroll(e.clientX, e.clientY)
        h.onCellDrag(cellFromClient(e.clientX, e.clientY), drag.kind)
      } else if (drag.kind === 'header') {
        h.onHeaderDrag(drag.axis, headerIndex(drag.axis, e.clientX, e.clientY))
      } else if (drag.kind === 'fill') {
        autoScroll(e.clientX, e.clientY)
        setFillPreview(fillTarget(drag.src, cellFromClient(e.clientX, e.clientY)))
      } else {
        const delta = (drag.axis === 'col' ? e.clientX : e.clientY) - drag.start
        setResize({ axis: drag.axis, index: drag.index, px: Math.max(0, drag.orig + delta) })
      }
    }
    const up = (e: MouseEvent) => {
      document.removeEventListener('mousemove', move)
      document.removeEventListener('mouseup', up)
      const h = latest.current
      if (drag.kind === 'select' || drag.kind === 'point' || drag.kind === 'header') h.onDragEnd(drag.kind)
      else if (drag.kind === 'fill') {
        const dest = fillTarget(drag.src, cellFromClient(e.clientX, e.clientY))
        setFillPreview(null)
        if (dest) h.onFill(dest)
      } else {
        const delta = (drag.axis === 'col' ? e.clientX : e.clientY) - drag.start
        const px = Math.max(0, drag.orig + delta) / geo.current.z
        setResize(null)
        if (delta !== 0) h.onResize(drag.axis, drag.index, drag.axis === 'col' ? pxToColWidth(Math.round(px)) : pxToRowHeight(Math.round(px)))
      }
    }
    document.addEventListener('mousemove', move)
    document.addEventListener('mouseup', up)
  }

  const onCellsMouseDown = (e: ReactMouseEvent) => {
    if (e.button !== 0) return
    const kind = props.onCellDown(cellFromClient(e.clientX, e.clientY), { shift: e.shiftKey })
    if (kind === 'none') return
    e.preventDefault()
    startDrag(kind === 'point' ? { kind: 'point' } : { kind: 'select' })
  }

  const onHeaderMouseDown = (axis: Axis) => (e: ReactMouseEvent) => {
    if (e.button !== 0) return
    e.preventDefault()
    props.onHeaderDown(axis, headerIndex(axis, e.clientX, e.clientY), e.shiftKey)
    startDrag({ kind: 'header', axis })
  }

  const onResizeDown = (axis: Axis, index: number) => (e: ReactMouseEvent) => {
    e.stopPropagation()
    e.preventDefault()
    if (readOnly || e.button !== 0) return
    const orig = axis === 'col' ? g.colW[index] : g.rowH[index]
    setResize({ axis, index, px: orig })
    startDrag({ kind: 'resize', axis, index, start: axis === 'col' ? e.clientX : e.clientY, orig })
  }

  const onFillMouseDown = (e: ReactMouseEvent) => {
    e.stopPropagation()
    e.preventDefault()
    if (e.button !== 0) return
    startDrag({ kind: 'fill', src: normRect(selection.anchor, selection.focus) })
  }

  // ---------------------------------------------------------------------------------------- render pieces

  const selRect = selectionRect(selection)
  const selPx = rectPx(g, selRect)
  const active = selection.active
  const activeRect: Rect = { c1: active.col, r1: active.row, c2: active.col, r2: active.row }
  const activePx = rectPx(g, activeRect)
  const multi = selRect.c1 !== selRect.c2 || selRect.r1 !== selRect.r2
  const shade = 'rgba(40, 40, 40, 0.12)'
  const shades: ReactNode[] = []
  if (multi) {
    const { x, y, w, h } = selPx
    const parts = [
      { left: x, top: y, width: w, height: activePx.y - y },
      { left: x, top: activePx.y + activePx.h, width: w, height: y + h - activePx.y - activePx.h },
      { left: x, top: activePx.y, width: activePx.x - x, height: activePx.h },
      { left: activePx.x + activePx.w, top: activePx.y, width: x + w - activePx.x - activePx.w, height: activePx.h },
    ]
    parts.forEach((p, i) => {
      if (p.width > 0 && p.height > 0) shades.push(<div key={i} style={{ position: 'absolute', ...p, background: shade, pointerEvents: 'none' }} />)
    })
  }
  const showHandle = !readOnly && !editor && selection.mode === 'cells'

  const colHeaders: ReactNode[] = []
  const rowHeaders: ReactNode[] = []
  if (showHeadings) {
    const fontSize = Math.max(9, Math.round(11 * g.z))
    for (const c of range(win.c0, win.c1)) {
      const inSel = c >= selRect.c1 && c <= selRect.c2
      const whole = inSel && selection.mode === 'cols'
      colHeaders.push(
        <div
          key={c}
          style={{
            position: 'absolute',
            left: g.colX[c],
            top: 0,
            width: g.colW[c],
            height: g.headerH,
            boxSizing: 'border-box',
            borderRight: `1px solid ${HEADER_LINE}`,
            borderBottom: inSel ? `2px solid ${EXCEL_GREEN}` : `1px solid ${HEADER_LINE}`,
            background: whole ? '#cfd8d2' : inSel ? '#e0e0e0' : HEADER_BG,
            color: inSel ? EXCEL_GREEN : '#444',
            fontSize,
            display: g.colW[c] > 0 ? 'flex' : 'none',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
          }}
        >
          {columnName(c)}
        </div>,
        <div key={`rz${c}`} title="Drag to change the column width (double-click: AutoFit)" onMouseDown={onResizeDown('col', c)} onDoubleClick={() => !readOnly && props.onAutoFit('col', c)} style={{ position: 'absolute', left: g.colX[c + 1] - 3, top: 0, width: 6, height: g.headerH, cursor: 'col-resize', zIndex: 2 }} />,
      )
    }
    for (const r of range(win.r0, win.r1)) {
      const inSel = r >= selRect.r1 && r <= selRect.r2
      const whole = inSel && selection.mode === 'rows'
      rowHeaders.push(
        <div
          key={r}
          style={{
            position: 'absolute',
            top: g.rowY[r],
            left: 0,
            height: g.rowH[r],
            width: g.headerW,
            boxSizing: 'border-box',
            borderBottom: `1px solid ${HEADER_LINE}`,
            borderRight: inSel ? `2px solid ${EXCEL_GREEN}` : `1px solid ${HEADER_LINE}`,
            background: whole ? '#cfd8d2' : inSel ? '#e0e0e0' : HEADER_BG,
            color: inSel ? EXCEL_GREEN : '#444',
            fontSize,
            display: g.rowH[r] > 0 ? 'flex' : 'none',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
          }}
        >
          {r + 1}
        </div>,
        <div key={`rz${r}`} title="Drag to change the row height (double-click: AutoFit)" onMouseDown={onResizeDown('row', r)} onDoubleClick={() => !readOnly && props.onAutoFit('row', r)} style={{ position: 'absolute', top: g.rowY[r + 1] - 3, left: 0, height: 6, width: g.headerW, cursor: 'row-resize', zIndex: 2 }} />,
      )
    }
  }

  const totalW = g.colX[GRID_COLS]
  const totalH = g.rowY[GRID_ROWS]

  let editorEl: ReactNode = null
  if (editor) {
    const p = rectPx(g, { c1: editor.pos.col, r1: editor.pos.row, c2: editor.pos.col, r2: editor.pos.row })
    const s = editor.style
    const width = Math.max(p.w + 1, estimateTextWidth(editor.text + 'MM', s) * g.z)
    editorEl = (
      <input
        ref={props.editorRef}
        aria-label="Cell editor"
        data-testid="excel-cell-editor"
        spellCheck={false}
        autoComplete="off"
        value={editor.text}
        onChange={(e) => props.onEditorChange(e.target.value)}
        onKeyDown={props.onEditorKeyDown}
        onFocus={props.onEditorFocus}
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          position: 'absolute',
          left: p.x - 1,
          top: p.y - 1,
          width,
          height: p.h + 1,
          zIndex: 6,
          margin: 0,
          border: 'none',
          outline: 'none',
          boxShadow: `0 0 0 2px ${EXCEL_GREEN}`,
          padding: `0 ${2 * g.z}px`,
          background: '#fff',
          color: s.fontColor ?? '#000',
          fontFamily: fontStack(s.fontFamily),
          fontSize: ((s.fontSize ?? DEFAULT_FONT_SIZE) * 4 * g.z) / 3,
          fontWeight: s.bold ? 700 : 400,
          fontStyle: s.italic ? 'italic' : 'normal',
        }}
      />
    )
  }

  const resizeTip = resize
    ? resize.axis === 'col'
      ? `Width: ${pxToColWidth(Math.round(resize.px / g.z)).toFixed(2)} (${Math.round(resize.px / g.z)} pixels)`
      : `Height: ${pxToRowHeight(Math.round(resize.px / g.z)).toFixed(2)} (${Math.round(resize.px / g.z)} pixels)`
    : null

  return (
    <div
      ref={props.focusRef}
      tabIndex={0}
      data-testid="excel-grid"
      aria-label="Worksheet grid"
      className="relative min-h-0 flex-1 bg-white outline-none select-none"
      style={{ display: 'grid', gridTemplateColumns: `${g.headerW}px 1fr`, gridTemplateRows: `${g.headerH}px 1fr` }}
    >
      {/* corner (Select All is disabled in the test) */}
      <div
        title="Select All"
        onMouseDown={(e) => {
          e.preventDefault()
          props.onCorner()
        }}
        style={{ background: HEADER_BG, borderRight: `1px solid ${HEADER_LINE}`, borderBottom: `1px solid ${HEADER_LINE}`, position: 'relative', overflow: 'hidden' }}
      >
        {showHeadings && <div style={{ position: 'absolute', right: 2, bottom: 2, width: 0, height: 0, borderLeft: '9px solid transparent', borderBottom: '9px solid #b5b5b5' }} />}
      </div>
      <div style={{ position: 'relative', overflow: 'hidden', background: HEADER_BG }} onMouseDown={onHeaderMouseDown('col')}>
        <div ref={colStripRef} data-testid="excel-col-headers" style={{ position: 'absolute', left: 0, top: 0, width: totalW, height: g.headerH, transform: `translateX(${-view.left}px)` }}>
          {colHeaders}
        </div>
      </div>
      <div style={{ position: 'relative', overflow: 'hidden', background: HEADER_BG }} onMouseDown={onHeaderMouseDown('row')}>
        <div ref={rowStripRef} data-testid="excel-row-headers" style={{ position: 'absolute', left: 0, top: 0, height: totalH, width: g.headerW, transform: `translateY(${-view.top}px)` }}>
          {rowHeaders}
        </div>
      </div>
      <div ref={viewportRef} onScroll={onScroll} className="relative overflow-auto" style={{ cursor: 'cell' }}>
        <div
          ref={contentRef}
          data-testid="excel-cells"
          onMouseDown={onCellsMouseDown}
          onDoubleClick={(e) => props.onCellDoubleClick(cellFromClient(e.clientX, e.clientY))}
          style={{ position: 'relative', width: totalW, height: totalH }}
        >
          <CellsLayer sheet={sheet} values={values} g={g} win={win} showFormulas={showFormulas} />
          {shades}
          {props.refRects.map((r, i) => (
            <Box key={`ref${i}`} r={r} g={g} style={{ border: `2px solid ${REF_COLORS[i % REF_COLORS.length]}`, background: 'rgba(80,120,200,0.06)' }} />
          ))}
          <Box r={selRect} g={g} style={{ border: `2px solid ${EXCEL_GREEN}` }} />
          {props.pointRect && <Box r={props.pointRect} g={g} style={{ border: `2px dashed ${REF_COLORS[0]}` }} />}
          {fillPreview && <Box r={fillPreview} g={g} style={{ border: '2px dashed #6b6b6b' }} />}
          {showHandle && (
            <div
              title="Fill handle: drag to fill, double-click to fill down"
              data-testid="excel-fill-handle"
              onMouseDown={onFillMouseDown}
              onDoubleClick={(e) => {
                e.stopPropagation()
                props.onFillDoubleClick()
              }}
              style={{ position: 'absolute', left: selPx.x + selPx.w - 4, top: selPx.y + selPx.h - 4, width: 7, height: 7, background: EXCEL_GREEN, border: '1px solid #fff', boxSizing: 'border-box', cursor: 'crosshair', zIndex: 4 }}
            />
          )}
          {editorEl}
          {resize && (
            <div
              style={
                resize.axis === 'col'
                  ? { position: 'absolute', left: g.colX[resize.index] + resize.px - 1, top: view.top, width: 0, height: view.h, borderLeft: '1px dashed #333', zIndex: 7, pointerEvents: 'none' }
                  : { position: 'absolute', top: g.rowY[resize.index] + resize.px - 1, left: view.left, height: 0, width: view.w, borderTop: '1px dashed #333', zIndex: 7, pointerEvents: 'none' }
              }
            />
          )}
        </div>
      </div>
      {resizeTip && (
        <div role="status" className="pointer-events-none absolute top-1 left-1/2 z-20 border border-[#999] bg-[#ffffe1] px-1.5 py-0.5 text-[11px] text-[#222] shadow">
          {resizeTip}
        </div>
      )}
    </div>
  )
}
