/** Reading the formatting of the current selection (for the ribbon's state). */
import type { Mark } from '@tiptap/pm/model'
import type { EditorState } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import type { Align, WordSettings } from '../efficiency/contract.ts'
import { cursorMarks, findSelectedTable, forEachSelectedText, selectedCells, selectedParagraphs } from './commands.ts'
import { CELL_DEFAULTS, PARA_DEFAULTS, getSettings, type CellAttrs, type ParaAttrs, type TableAttrs, type TextStyleAttrs } from './schema.ts'

export interface SelectionFormat {
  bold: boolean
  italic: boolean
  /** Underline style when every selected character is underlined with it ('mixed' when styles differ). */
  underline: string | null
  strike: 'single' | 'double' | null
  subscript: boolean
  superscript: boolean
  shadow: boolean
  highlight: string | null
  /** Font colour (null = Automatic or mixed). */
  color: string | null
  /** Effective size in points; null when the selection has several sizes. */
  fontSize: number | null
  /** Effective font family; null when mixed. */
  fontFamily: string | null
  para: ParaAttrs
  /** Common alignment of the selected paragraphs, null when mixed. */
  align: Align | null
  inTable: boolean
  cellSelection: boolean
  table: TableAttrs | null
  cell: CellAttrs | null
  hasSelection: boolean
}

interface Acc<T> {
  value: T | undefined
  mixed: boolean
}

function acc<T>(a: Acc<T>, v: T) {
  if (a.value === undefined) a.value = v
  else if (a.value !== v) a.mixed = true
}

export function getSelectionFormat(state: EditorState): SelectionFormat {
  const settings: WordSettings = getSettings(state.doc)
  const s = state.schema.marks
  const runs: Array<readonly Mark[]> = []
  if (!state.selection.empty) forEachSelectedText(state, (node) => runs.push(node.marks))
  if (runs.length === 0) runs.push(cursorMarks(state))

  const all = (f: (m: readonly Mark[]) => boolean) => runs.every(f)
  const underline: Acc<string | null> = { value: undefined, mixed: false }
  const strike: Acc<string | null> = { value: undefined, mixed: false }
  const highlight: Acc<string | null> = { value: undefined, mixed: false }
  const color: Acc<string | null> = { value: undefined, mixed: false }
  const size: Acc<number> = { value: undefined, mixed: false }
  const family: Acc<string> = { value: undefined, mixed: false }
  for (const marks of runs) {
    acc(underline, (s.underline.isInSet(marks)?.attrs.style as string | undefined) ?? null)
    acc(strike, (s.strike.isInSet(marks)?.attrs.style as string | undefined) ?? null)
    acc(highlight, (s.highlight.isInSet(marks)?.attrs.color as string | undefined) ?? null)
    const ts = s.textStyle.isInSet(marks)?.attrs as TextStyleAttrs | undefined
    acc(color, ts?.color ?? null)
    acc(size, ts?.fontSize ?? settings.defaults.fontSize)
    acc(family, ts?.fontFamily ?? settings.defaults.fontFamily)
  }

  const paras = selectedParagraphs(state)
  const para = (paras[0]?.node.attrs as ParaAttrs | undefined) ?? PARA_DEFAULTS
  const aligns = new Set(paras.map((p) => p.node.attrs.align as Align))
  const table = findSelectedTable(state)
  const cells = table ? selectedCells(state) : []

  return {
    bold: all((m) => !!s.bold.isInSet(m)),
    italic: all((m) => !!s.italic.isInSet(m)),
    underline: underline.mixed ? (all((m) => !!s.underline.isInSet(m)) ? 'mixed' : null) : (underline.value ?? null),
    strike: strike.mixed ? null : ((strike.value as 'single' | 'double' | null | undefined) ?? null),
    subscript: all((m) => !!s.subscript.isInSet(m)),
    superscript: all((m) => !!s.superscript.isInSet(m)),
    shadow: all((m) => !!s.shadow.isInSet(m)),
    highlight: highlight.mixed ? null : (highlight.value ?? null),
    color: color.mixed ? null : (color.value ?? null),
    fontSize: size.mixed ? null : (size.value ?? settings.defaults.fontSize),
    fontFamily: family.mixed ? null : (family.value ?? settings.defaults.fontFamily),
    para,
    align: aligns.size === 1 ? [...aligns][0] : aligns.size === 0 ? para.align : null,
    inTable: !!table,
    cellSelection: state.selection instanceof CellSelection,
    table: table ? (table.node.attrs as TableAttrs) : null,
    cell: cells[0] ? (cells[0].node.attrs as CellAttrs) : table ? CELL_DEFAULTS : null,
    hasSelection: !state.selection.empty,
  }
}
