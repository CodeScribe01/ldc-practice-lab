/** Creating the ProseMirror editor state from stored JSON and reading `{settings, doc}` back. No DOM needed. */
import { baseKeymap, chainCommands } from '@tiptap/pm/commands'
import { history } from '@tiptap/pm/history'
import { keymap } from '@tiptap/pm/keymap'
import type { Node as PMNode } from '@tiptap/pm/model'
import { EditorState, Plugin, PluginKey, TextSelection, type Command } from '@tiptap/pm/state'
import { goToNextCell, tableEditing } from '@tiptap/pm/tables'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { PmNode, WordSettings, WordState } from '../efficiency/contract.ts'
import { normalizeWordState } from './normalize.ts'
import { getSettings, wordSchema } from './schema.ts'

/** Builds the document node (settings are stored as an attribute of the doc node). */
export function docFromWordState(state: WordState): PMNode {
  const n = normalizeWordState(state)
  const doc = wordSchema.nodeFromJSON({ type: 'doc', attrs: { settings: n.settings }, content: n.doc.content })
  doc.check()
  return doc
}

// ------------------------------------------------------------------------------------------ Plugins

/** Keeps the selection visible (grey) while the editor is not focused, e.g. while a dialog is open. */
export const inactiveSelectionKey = new PluginKey<boolean>('wordInactiveSelection')

function inactiveSelectionPlugin() {
  return new Plugin<boolean>({
    key: inactiveSelectionKey,
    state: {
      init: () => false,
      apply: (tr, focused) => {
        const meta = tr.getMeta(inactiveSelectionKey) as boolean | undefined
        return meta === undefined ? focused : meta
      },
    },
    props: {
      decorations(state) {
        if (inactiveSelectionKey.getState(state)) return null
        const sel = state.selection
        if (!(sel instanceof TextSelection) || sel.empty) return null
        return DecorationSet.create(state.doc, [Decoration.inline(sel.from, sel.to, { class: 'wd-inactive-sel' })])
      },
      handleDOMEvents: {
        focus(view) {
          view.dispatch(view.state.tr.setMeta(inactiveSelectionKey, true))
          return false
        },
        blur(view) {
          view.dispatch(view.state.tr.setMeta(inactiveSelectionKey, false))
          return false
        },
      },
    },
  })
}

const insertHardBreak: Command = (state, dispatch) => {
  if (dispatch) dispatch(state.tr.replaceSelectionWith(wordSchema.nodes.hardBreak.create()).scrollIntoView())
  return true
}

const insertTab: Command = (state, dispatch) => {
  if (dispatch) dispatch(state.tr.insertText('\t').scrollIntoView())
  return true
}

function editingKeymap() {
  const base: Record<string, Command> = { ...baseKeymap }
  // Select All is not allowed in the efficiency test.
  delete base['Mod-a']
  return [
    keymap({
      'Shift-Enter': insertHardBreak,
      Tab: chainCommands(goToNextCell(1), insertTab),
      'Shift-Tab': goToNextCell(-1),
    }),
    keymap(base),
  ]
}

export function wordPlugins(): Plugin[] {
  return [history(), ...editingKeymap(), inactiveSelectionPlugin(), tableEditing({ allowTableNodeSelection: false })]
}

export function createEditorState(state: WordState): EditorState {
  return EditorState.create({ doc: docFromWordState(state), plugins: wordPlugins() })
}

// ------------------------------------------------------------------------------------------ Serialisation

function cleanNode(n: PmNode): PmNode {
  const out: PmNode = { ...n }
  if (n.marks) {
    out.marks = n.marks.map((m) => {
      if (m.type !== 'textStyle' || !m.attrs) return m
      const attrs: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(m.attrs)) if (v !== null && v !== undefined) attrs[k] = v
      return { type: m.type, attrs }
    })
  }
  if (n.content) out.content = n.content.map(cleanNode)
  return out
}

/** ProseMirror JSON of the document without the settings attribute (textStyle marks without null attrs). */
export function serializeDoc(doc: PMNode): PmNode {
  const json = doc.toJSON() as PmNode
  return { type: 'doc', content: (json.content ?? []).map(cleanNode) }
}

export function getWordState(state: EditorState): WordState {
  const settings = structuredClone(getSettings(state.doc)) as WordSettings
  return { settings, doc: serializeDoc(state.doc) }
}
