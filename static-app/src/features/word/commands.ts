/**
 * Editor commands (pure ProseMirror commands: (state, dispatch) => boolean). Character formatting, paragraph
 * formatting, table/cell attributes, page settings, find and replace. Testable without a DOM.
 */
import { closeHistory } from '@tiptap/pm/history'
import type { Attrs, Mark, MarkType, Node as PMNode, ResolvedPos } from '@tiptap/pm/model'
import { TextSelection, type Command, type EditorState, type Transaction } from '@tiptap/pm/state'
import { CellSelection, TableMap, cellAround } from '@tiptap/pm/tables'
import type { WordSettings } from '../efficiency/contract.ts'
import { getSettings, type CellAttrs, type MarkName, type ParaAttrs, type TableAttrs, type TextStyleAttrs } from './schema.ts'

export interface Range {
  from: number
  to: number
}

export function selectionRanges(state: EditorState): Range[] {
  return state.selection.ranges.map((r) => ({ from: r.$from.pos, to: r.$to.pos }))
}

function finish(tr: Transaction): Transaction {
  return closeHistory(tr)
}

/** Calls `f` for every text node (clipped to the selection) in the selection. */
export function forEachSelectedText(state: EditorState, f: (node: PMNode, from: number, to: number) => void): void {
  for (const { from, to } of selectionRanges(state)) {
    if (from >= to) continue
    state.doc.nodesBetween(from, to, (node, pos) => {
      if (!node.isText) return true
      const start = Math.max(pos, from)
      const end = Math.min(pos + node.nodeSize, to)
      if (start < end) f(node, start, end)
      return false
    })
  }
}

/** Marks that typing would use at an empty selection. */
export function cursorMarks(state: EditorState): readonly Mark[] {
  return state.storedMarks ?? state.selection.$from.marks()
}

export type MarkUpdate = (marks: readonly Mark[]) => readonly Mark[]

/** Applies a mark-set transformation to every selected text run (or to the stored marks at a cursor). */
export function updateSelectedMarks(state: EditorState, tr: Transaction, update: MarkUpdate): void {
  if (state.selection.empty) {
    tr.setStoredMarks(update(cursorMarks(state)))
    return
  }
  forEachSelectedText(state, (node, from, to) => {
    const next = update(node.marks)
    for (const m of node.marks) if (!m.isInSet(next)) tr.removeMark(from, to, m)
    for (const m of next) if (!m.isInSet(node.marks)) tr.addMark(from, to, m)
  })
}

export function markCommand(update: MarkUpdate): Command {
  return (state, dispatch) => {
    if (dispatch) {
      const tr = state.tr
      updateSelectedMarks(state, tr, update)
      dispatch(finish(tr))
    }
    return true
  }
}

/** True when every selected character satisfies `test` (at a cursor: the marks typing would use). */
export function everySelected(state: EditorState, test: (marks: readonly Mark[]) => boolean): boolean {
  if (state.selection.empty) return test(cursorMarks(state))
  let seen = false
  let ok = true
  forEachSelectedText(state, (node) => {
    seen = true
    if (ok && !test(node.marks)) ok = false
  })
  return seen ? ok : test(cursorMarks(state))
}

export function markActive(state: EditorState, name: MarkName): boolean {
  const type = state.schema.marks[name]
  return everySelected(state, (marks) => !!type.isInSet(marks))
}

/** Adds (attrs given) or removes (null) a mark on the selection. */
export function setMark(name: MarkName, attrs: Attrs | null): Command {
  return (state, dispatch) => {
    const type: MarkType = state.schema.marks[name]
    return markCommand((marks) => (attrs ? type.create(attrs).addToSet(marks) : type.removeFromSet(marks)))(state, dispatch)
  }
}

/** Word-style toggle: if the whole selection has the mark it is removed, otherwise applied everywhere. */
export function toggleMark(name: 'bold' | 'italic' | 'subscript' | 'superscript' | 'shadow'): Command {
  return (state, dispatch) => setMark(name, markActive(state, name) ? null : {})(state, dispatch)
}

export function setUnderline(style: string | null): Command {
  return setMark('underline', style ? { style } : null)
}

export function setStrike(style: 'single' | 'double' | null): Command {
  return setMark('strike', style ? { style } : null)
}

export function setHighlight(color: string | null): Command {
  return setMark('highlight', color ? { color } : null)
}

const EMPTY_TEXT_STYLE: TextStyleAttrs = { fontSize: null, color: null, fontFamily: null }

function withTextStyle(marks: readonly Mark[], type: MarkType, patch: (cur: TextStyleAttrs) => Partial<TextStyleAttrs>): readonly Mark[] {
  const cur = (type.isInSet(marks)?.attrs as TextStyleAttrs | undefined) ?? EMPTY_TEXT_STYLE
  const next: TextStyleAttrs = { ...cur, ...patch(cur) }
  if (next.fontSize === null && next.color === null && next.fontFamily === null) return type.removeFromSet(marks)
  return type.create(next).addToSet(marks)
}

/**
 * Sets textStyle attributes (font size, colour, font family) and keeps the other attributes of each run.
 * A value equal to the document default is stored as null so that no formatting difference is recorded.
 */
export function setTextStyle(patch: Partial<TextStyleAttrs> | ((cur: TextStyleAttrs, defaults: WordSettings['defaults']) => Partial<TextStyleAttrs>)): Command {
  return (state, dispatch) => {
    const type = state.schema.marks.textStyle
    const defaults = getSettings(state.doc).defaults
    return markCommand((marks) =>
      withTextStyle(marks, type, (cur) => {
        const p = typeof patch === 'function' ? patch(cur, defaults) : patch
        const out = { ...p }
        if (out.fontSize !== undefined && out.fontSize !== null && Math.abs(out.fontSize - defaults.fontSize) < 1e-9) out.fontSize = null
        if (out.fontFamily !== undefined && out.fontFamily !== null && out.fontFamily === defaults.fontFamily) out.fontFamily = null
        return out
      }),
    )(state, dispatch)
  }
}

/** Removes all character formatting (Clear Formatting). Paragraph formatting is kept. */
export const clearFormatting: Command = markCommand(() => [])

// ------------------------------------------------------------------------------------------ Paragraphs

export interface Located<N = PMNode> {
  node: N
  pos: number
}

function paragraphAt($pos: ResolvedPos): Located | null {
  for (let d = $pos.depth; d > 0; d--) {
    const n = $pos.node(d)
    if (n.type.name === 'paragraph') return { node: n, pos: $pos.before(d) }
  }
  return null
}

/** Paragraphs touched by the selection (a selection that only reaches the start of a paragraph excludes it). */
export function selectedParagraphs(state: EditorState): Located[] {
  const found = new Map<number, PMNode>()
  for (const r of state.selection.ranges) {
    const from = r.$from.pos
    const to = r.$to.pos
    if (from === to) {
      const p = paragraphAt(r.$from)
      if (p) found.set(p.pos, p.node)
      continue
    }
    state.doc.nodesBetween(from, to, (node, pos) => {
      if (node.type.name !== 'paragraph') return true
      if (!(to <= pos + 1 && from < pos)) found.set(pos, node)
      return false
    })
  }
  return [...found.entries()].sort((a, b) => a[0] - b[0]).map(([pos, node]) => ({ node, pos }))
}

export type ParaPatch = Partial<Omit<ParaAttrs, 'blockId'>>

/** Updates the attributes of every selected paragraph (blockId is never touched). */
export function setParagraphAttrs(patch: ParaPatch | ((attrs: ParaAttrs) => ParaPatch)): Command {
  return (state, dispatch) => {
    const paras = selectedParagraphs(state)
    if (paras.length === 0) return false
    if (dispatch) {
      const tr = state.tr
      for (const { node, pos } of paras) {
        const cur = node.attrs as ParaAttrs
        const p = { ...(typeof patch === 'function' ? patch(cur) : patch) } as Partial<ParaAttrs>
        delete p.blockId
        tr.setNodeMarkup(pos, undefined, { ...cur, ...p })
      }
      dispatch(finish(tr))
    }
    return true
  }
}

// ------------------------------------------------------------------------------------------ Tables

export function findSelectedTable(state: EditorState): Located | null {
  const sel = state.selection
  const $pos = sel instanceof CellSelection ? sel.$anchorCell : sel.$from
  for (let d = $pos.depth; d > 0; d--) {
    const n = $pos.node(d)
    if (n.type.spec.tableRole === 'table') return { node: n, pos: $pos.before(d) }
  }
  return null
}

export function selectedCells(state: EditorState): Located[] {
  const sel = state.selection
  const out: Located[] = []
  if (sel instanceof CellSelection) {
    sel.forEachCell((node, pos) => out.push({ node, pos }))
    return out
  }
  const seen = new Set<number>()
  const add = ($p: ResolvedPos) => {
    const $cell = cellAround($p)
    if ($cell && $cell.nodeAfter && !seen.has($cell.pos)) {
      seen.add($cell.pos)
      out.push({ node: $cell.nodeAfter, pos: $cell.pos })
    }
  }
  add(sel.$from)
  if (!sel.empty) {
    state.doc.nodesBetween(sel.from, sel.to, (node, pos) => {
      const role = node.type.spec.tableRole
      if (role === 'cell' || role === 'header_cell') {
        if (!seen.has(pos)) {
          seen.add(pos)
          out.push({ node, pos })
        }
        return false
      }
      return true
    })
  }
  return out
}

export function setTableAttrs(patch: Partial<Omit<TableAttrs, 'blockId'>>): Command {
  return (state, dispatch) => {
    const t = findSelectedTable(state)
    if (!t) return false
    if (dispatch) {
      const p = { ...patch } as Partial<TableAttrs>
      delete p.blockId
      dispatch(finish(state.tr.setNodeMarkup(t.pos, undefined, { ...t.node.attrs, ...p })))
    }
    return true
  }
}

export function setCellAttrs(patch: Partial<Pick<CellAttrs, 'background' | 'vAlign'>>): Command {
  return (state, dispatch) => {
    const cells = selectedCells(state)
    if (cells.length === 0) return false
    if (dispatch) {
      const tr = state.tr
      for (const { node, pos } of cells) tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...patch })
      dispatch(finish(tr))
    }
    return true
  }
}

/** Cell selection over a rectangle (0-based, inclusive) of the table at `tablePos`. */
export function cellSelectionFor(doc: PMNode, tablePos: number, rect: { top: number; left: number; bottom: number; right: number }): CellSelection {
  const table = doc.nodeAt(tablePos)
  if (!table) throw new RangeError('No table at ' + tablePos)
  const map = TableMap.get(table)
  const start = tablePos + 1
  const anchor = start + map.map[rect.top * map.width + rect.left]
  const head = start + map.map[rect.bottom * map.width + rect.right]
  return CellSelection.create(doc, anchor, head)
}

/** Table Tools › Layout › Select (Cell / Column / Row / Table). */
export function selectTablePart(kind: 'cell' | 'row' | 'column' | 'table'): Command {
  return (state, dispatch) => {
    const t = findSelectedTable(state)
    if (!t) return false
    const sel = state.selection
    let $anchor: ResolvedPos | null
    let $head: ResolvedPos | null
    if (sel instanceof CellSelection) {
      $anchor = sel.$anchorCell
      $head = sel.$headCell
    } else {
      $anchor = cellAround(sel.$from)
      $head = cellAround(sel.$to) ?? $anchor
    }
    if (!$anchor || !$head) return false
    let next: CellSelection
    if (kind === 'cell') next = CellSelection.create(state.doc, $anchor.pos, $head.pos)
    else if (kind === 'row') next = CellSelection.rowSelection($anchor, $head)
    else if (kind === 'column') next = CellSelection.colSelection($anchor, $head)
    else {
      const map = TableMap.get(t.node)
      next = cellSelectionFor(state.doc, t.pos, { top: 0, left: 0, bottom: map.height - 1, right: map.width - 1 })
    }
    if (dispatch) dispatch(state.tr.setSelection(next))
    return true
  }
}

// ------------------------------------------------------------------------------------------ Page settings

export function updateSettings(f: (s: WordSettings) => WordSettings): Command {
  return (state, dispatch) => {
    if (dispatch) dispatch(finish(state.tr.setDocAttribute('settings', f(structuredClone(getSettings(state.doc))))))
    return true
  }
}

// ------------------------------------------------------------------------------------------ Find & replace

export interface FindOptions {
  matchCase?: boolean
}

/** Text of a textblock where every inline leaf counts as one character, so index i maps to position start+1+i. */
function blockText(node: PMNode): string {
  let s = ''
  node.forEach((child) => {
    s += child.isText ? child.text! : '￼'.repeat(child.nodeSize)
  })
  return s
}

function indexesOf(text: string, find: string, matchCase: boolean): number[] {
  let hay = text
  let needle = find
  if (!matchCase) {
    const lt = text.toLowerCase()
    const lf = find.toLowerCase()
    if (lt.length === text.length && lf.length === find.length) {
      hay = lt
      needle = lf
    }
  }
  const out: number[] = []
  let i = 0
  while ((i = hay.indexOf(needle, i)) >= 0) {
    out.push(i)
    i += needle.length
  }
  return out
}

function findWith(doc: PMNode, find: string, matchCase: boolean): Range[] {
  const out: Range[] = []
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true
    for (const i of indexesOf(blockText(node), find, matchCase)) out.push({ from: pos + 1 + i, to: pos + 1 + i + find.length })
    return false
  })
  return out
}

/** All non-overlapping occurrences of `find` in document order (tries NFC/NFD variants of the search text). */
export function findMatches(doc: PMNode, find: string, opts: FindOptions = {}): Range[] {
  if (!find) return []
  const variants = [...new Set([find, find.normalize('NFC'), find.normalize('NFD')])]
  for (const v of variants) {
    const m = findWith(doc, v, !!opts.matchCase)
    if (m.length) return m
  }
  return []
}

function replaceRange(tr: Transaction, doc: PMNode, m: Range, replace: string) {
  if (!replace) {
    tr.delete(m.from, m.to)
    return
  }
  const marks = doc.nodeAt(m.from)?.marks ?? []
  tr.replaceWith(m.from, m.to, doc.type.schema.text(replace, marks))
}

/** Replace All: returns the transaction (null when nothing matched) and the number of replacements. */
export function replaceAllTr(state: EditorState, find: string, replace: string, opts: FindOptions = {}): { tr: Transaction | null; count: number } {
  const matches = findMatches(state.doc, find, opts)
  if (matches.length === 0) return { tr: null, count: 0 }
  const tr = state.tr
  for (const m of [...matches].reverse()) replaceRange(tr, state.doc, m, replace)
  return { tr: finish(tr), count: matches.length }
}

/** Next match at or after `from`, wrapping around to the start of the document. */
export function findNextMatch(doc: PMNode, find: string, from: number, opts: FindOptions = {}): Range | null {
  const matches = findMatches(doc, find, opts)
  if (matches.length === 0) return null
  return matches.find((m) => m.from >= from) ?? matches[0]
}

export function selectRange(m: Range, scroll = true): Command {
  return (state, dispatch) => {
    if (dispatch) {
      const tr = state.tr.setSelection(TextSelection.create(state.doc, m.from, m.to))
      dispatch(scroll ? tr.scrollIntoView() : tr)
    }
    return true
  }
}

/** Replace (single): replaces the selection when it is exactly a match of `find`. Returns whether it replaced. */
export function replaceSelectionMatch(state: EditorState, find: string, replace: string, opts: FindOptions = {}): Transaction | null {
  const { from, to } = state.selection
  if (from === to) return null
  const m = findMatches(state.doc, find, opts).find((x) => x.from === from && x.to === to)
  if (!m) return null
  const tr = state.tr
  replaceRange(tr, state.doc, m, replace)
  return finish(tr)
}

// ------------------------------------------------------------------------------------------ Document statistics

export function documentText(doc: PMNode): string {
  const parts: string[] = []
  doc.descendants((node) => {
    if (node.isTextblock) {
      parts.push(node.textContent)
      return false
    }
    return true
  })
  return parts.join('\n')
}

export function countWords(doc: PMNode): number {
  return documentText(doc)
    .split(/\s+/u)
    .filter((w) => /[\p{L}\p{N}]/u.test(w)).length
}

/** True when most letters of the document are Devanagari. */
export function looksHindi(doc: PMNode): boolean {
  const text = documentText(doc)
  const dev = (text.match(/[ऀ-ॿ]/gu) ?? []).length
  const latin = (text.match(/[A-Za-z]/g) ?? []).length
  return dev > 0 && dev >= latin
}
