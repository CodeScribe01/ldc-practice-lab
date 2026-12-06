/**
 * User-level actions: a ProseMirror command plus the analytics skill/action it reports
 * (skill codes from content/skills.json). Shared by the ribbon, the dialogs and the keyboard shortcuts.
 */
import { closeHistory } from '@tiptap/pm/history'
import type { Command, EditorState } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import type { Align, BorderStyle, WordSettings } from '../efficiency/contract.ts'
import {
  clearFormatting,
  everySelected,
  findSelectedTable,
  markActive,
  selectedCells,
  setCellAttrs,
  setHighlight,
  setMark,
  setParagraphAttrs,
  setStrike,
  setTableAttrs,
  setTextStyle,
  setUnderline,
  updateSettings,
  type ParaPatch,
} from './commands.ts'
import { getSettings, type BorderScope, type TableBorderStyle, type VAlign } from './schema.ts'
import { INDENT_STEP_PT, growSize, round2, shrinkSize } from './units.ts'

export interface WordAction {
  cmd: Command
  /** Skill code for analytics; null when no skill of the list matches. */
  skill: string | null
  action: string
}

function act(skill: string | null, action: string, cmd: Command): WordAction {
  return { skill, action, cmd }
}

type Toggleable = 'bold' | 'italic' | 'shadow' | 'subscript' | 'superscript'

const TOGGLE_SKILL: Record<Toggleable, string> = {
  bold: 'word.font.bold',
  italic: 'word.font.italic',
  shadow: 'word.font.shadow',
  subscript: 'word.font.subscript',
  superscript: 'word.font.superscript',
}

export function toggleAction(state: EditorState, name: Toggleable): WordAction {
  const on = !markActive(state, name)
  return act(TOGGLE_SKILL[name], `${name}:${on ? 'on' : 'off'}`, setMark(name, on ? {} : null))
}

export function setToggleAction(name: Toggleable, on: boolean): WordAction {
  return act(TOGGLE_SKILL[name], `${name}:${on ? 'on' : 'off'}`, setMark(name, on ? {} : null))
}

export function underlineAction(style: string | null): WordAction {
  return act(style === 'double' ? 'word.font.doubleUnderline' : 'word.font.underline', `underline:${style ?? 'none'}`, setUnderline(style))
}

/** Ctrl+U / the Underline button: single underline, or remove it when everything is underlined. */
export function toggleUnderlineAction(state: EditorState, style = 'single'): WordAction {
  const type = state.schema.marks.underline
  const all = everySelected(state, (m) => type.isInSet(m)?.attrs.style === style)
  return underlineAction(all ? null : style)
}

export function strikeAction(style: 'single' | 'double' | null): WordAction {
  return act(style === 'double' ? 'word.font.doubleStrike' : 'word.font.strike', `strike:${style ?? 'none'}`, setStrike(style))
}

export function toggleStrikeAction(state: EditorState): WordAction {
  const type = state.schema.marks.strike
  const all = everySelected(state, (m) => type.isInSet(m)?.attrs.style === 'single')
  return strikeAction(all ? null : 'single')
}

function fontSizeSkill(state: EditorState) {
  return findSelectedTable(state) ? 'word.table.fontSize' : 'word.font.size'
}

export function fontSizeAction(state: EditorState, size: number): WordAction {
  return act(fontSizeSkill(state), `fontSize:${size}`, setTextStyle({ fontSize: size }))
}

export function growFontAction(state: EditorState, grow: boolean): WordAction {
  return act(
    fontSizeSkill(state),
    grow ? 'growFont' : 'shrinkFont',
    setTextStyle((cur, d) => {
      const size = cur.fontSize ?? d.fontSize
      return { fontSize: grow ? growSize(size) : shrinkSize(size) }
    }),
  )
}

export function fontFamilyAction(family: string): WordAction {
  return act(null, `fontFamily:${family}`, setTextStyle({ fontFamily: family }))
}

export function fontColorAction(color: string | null): WordAction {
  return act('word.font.color', `color:${color ?? 'automatic'}`, setTextStyle({ color }))
}

export function highlightAction(color: string | null): WordAction {
  return act('word.font.highlight', `highlight:${color ?? 'none'}`, setHighlight(color))
}

export function clearFormattingAction(): WordAction {
  return act('word.font.clear', 'clearFormatting', clearFormatting)
}

// ------------------------------------------------------------------------------------------ Paragraph

export function alignAction(align: Align): WordAction {
  return act('word.para.align', `align:${align}`, setParagraphAttrs({ align }))
}

/** Increase / Decrease Indent: moves the left indent to the next / previous 1.27 cm stop. */
export function indentStepAction(increase: boolean): WordAction {
  return act(
    'word.para.leftIndent',
    increase ? 'increaseIndent' : 'decreaseIndent',
    setParagraphAttrs((a) => {
      const steps = a.indentLeft / INDENT_STEP_PT
      const next = increase ? Math.floor(steps + 1e-6) + 1 : Math.ceil(steps - 1e-6) - 1
      return { indentLeft: Math.max(0, next * INDENT_STEP_PT) }
    }),
  )
}

const PARA_SKILL: Record<keyof ParaPatch, string | null> = {
  align: 'word.para.align',
  indentLeft: 'word.para.leftIndent',
  indentRight: 'word.para.rightIndent',
  firstLine: 'word.para.firstLineIndent',
  lineSpacing: 'word.para.lineSpacing',
  spaceBefore: 'word.para.spacing',
  spaceAfter: 'word.para.spacing',
  shading: null,
}

/** One paragraph attribute (values already in points / multiples). */
export function paragraphAction<K extends keyof ParaPatch>(key: K, value: ParaPatch[K]): WordAction {
  const v = typeof value === 'number' ? round2(value) : value
  return act(PARA_SKILL[key], `${key}:${v ?? 'none'}`, setParagraphAttrs({ [key]: v } as ParaPatch))
}

/** HOME › Shading: shades the selected cells (cell selection) or the selected paragraphs. */
export function shadingAction(state: EditorState, color: string | null): WordAction {
  if (state.selection instanceof CellSelection) return cellShadingAction(color)
  return act(null, `paragraphShading:${color ?? 'none'}`, setParagraphAttrs({ shading: color }))
}

// ------------------------------------------------------------------------------------------ Table

export function cellShadingAction(color: string | null): WordAction {
  return act(color ? 'word.table.shading' : 'word.table.removeShading', `cellShading:${color ?? 'none'}`, setCellAttrs({ background: color }))
}

export function cellVAlignAction(vAlign: VAlign): WordAction {
  return act('word.table.align', `cellVAlign:${vAlign}`, setCellAttrs({ vAlign }))
}

/** Table Tools › Layout › Alignment grid: vertical alignment of the selected cells + alignment of their paragraphs. */
export function cellAlignmentAction(vAlign: VAlign, align: 'left' | 'center' | 'right'): WordAction {
  return act('word.para.align', `cellAlign:${vAlign}-${align}`, (state, dispatch) => {
    const cells = selectedCells(state)
    if (cells.length === 0) return false
    if (dispatch) {
      const tr = state.tr
      for (const { node, pos } of cells) {
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, vAlign })
        node.descendants((child, offset) => {
          if (child.type.name !== 'paragraph') return true
          tr.setNodeMarkup(pos + 1 + offset, undefined, { ...child.attrs, align })
          return false
        })
      }
      dispatch(closeHistory(tr))
    }
    return true
  })
}

export function tableAlignAction(align: 'left' | 'center' | 'right'): WordAction {
  return act('word.table.align', `tableAlign:${align}`, setTableAttrs({ align }))
}

export function tableBorderScopeAction(scope: BorderScope): WordAction {
  return act('word.table.borders', `borderScope:${scope}`, setTableAttrs(scope === 'none' ? { borderScope: 'none' } : { borderScope: scope }))
}

export function tableBorderStyleAction(style: TableBorderStyle): WordAction {
  return act('word.table.borders', `borderStyle:${style}`, setTableAttrs({ borderStyle: style }))
}

export function tableBorderColorAction(color: string): WordAction {
  return act('word.table.borders', `borderColor:${color}`, setTableAttrs({ borderColor: color }))
}

// ------------------------------------------------------------------------------------------ Page

function settingsAction(skill: string, action: string, f: (s: WordSettings) => WordSettings): WordAction {
  return act(skill, action, updateSettings(f))
}

export function pageSizeAction(size: string): WordAction {
  return settingsAction('word.page.size', `size:${size}`, (s) => ({ ...s, page: { ...s.page, size } }))
}

export function orientationAction(orientation: 'portrait' | 'landscape'): WordAction {
  return settingsAction('word.page.orientation', `orientation:${orientation}`, (s) => ({ ...s, page: { ...s.page, orientation } }))
}

export function marginsAction(m: { top: number; bottom: number; left: number; right: number }, label = 'custom'): WordAction {
  const margins = { top: round2(m.top), bottom: round2(m.bottom), left: round2(m.left), right: round2(m.right) }
  return settingsAction('word.page.margins', `margins:${label}`, (s) => ({ ...s, page: { ...s.page, margins } }))
}

export function pageColorAction(color: string | null): WordAction {
  return settingsAction('word.page.color', `pageColor:${color ?? 'none'}`, (s) => ({ ...s, page: { ...s.page, color } }))
}

export function pageBorderAction(border: { style: BorderStyle; color: string; width: number } | null): WordAction {
  return settingsAction('word.page.border', `pageBorder:${border ? border.style : 'none'}`, (s) => ({
    ...s,
    page: { ...s.page, border: border && border.style !== 'none' ? border : null },
  }))
}

export function headerFooterAction(which: 'header' | 'footer', text: string, align: Align): WordAction {
  return settingsAction(which === 'header' ? 'word.header.text' : 'word.footer.text', text ? `${which}:${align}` : `${which}:remove`, (s) => ({
    ...s,
    [which]: { text, align },
  }))
}

export function pageNumberAction(pn: WordSettings['pageNumber']): WordAction {
  return settingsAction('word.pageNumber', pn ? `pageNumber:${pn.position}-${pn.align}` : 'pageNumber:remove', (s) => ({ ...s, pageNumber: pn ?? null }))
}

export function settingsOf(state: EditorState): WordSettings {
  return getSettings(state.doc)
}
