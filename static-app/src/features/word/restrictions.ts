/**
 * Official RSSB restrictions for the efficiency test: no Cut / Copy / Paste, no right-click, no Select All, no
 * function keys (Ctrl+Z is allowed). Installed as capture-phase listeners on the simulator root.
 */
import { blockedEfficiencyKey } from '../efficiency/contract.ts'

export const CLIPBOARD_MESSAGE = 'Cut, Copy and Paste are disabled in the efficiency test.'
export const CONTEXT_MENU_MESSAGE = 'The right-click menu is disabled in the efficiency test.'
export const DRAG_MESSAGE = 'Drag and drop is disabled in the efficiency test.'

const BLOCKED_EVENTS: Record<string, string> = {
  contextmenu: CONTEXT_MENU_MESSAGE,
  copy: CLIPBOARD_MESSAGE,
  cut: CLIPBOARD_MESSAGE,
  paste: CLIPBOARD_MESSAGE,
  drop: DRAG_MESSAGE,
  dragstart: DRAG_MESSAGE,
}

const BLOCKED_INPUT_TYPES = new Set(['insertFromPaste', 'insertFromPasteAsQuotation', 'deleteByCut', 'insertFromDrop', 'deleteByDrag', 'insertFromYank'])

/** Attaches the listeners; returns a function that removes them. `onBlocked` receives the reason to show. */
export function installRestrictions(root: HTMLElement, onBlocked: (message: string) => void): () => void {
  const onKey = (e: KeyboardEvent) => {
    const reason = blockedEfficiencyKey(e)
    if (reason) {
      e.preventDefault()
      e.stopPropagation()
      onBlocked(reason)
    }
  }
  const onEvent = (e: Event) => {
    e.preventDefault()
    e.stopPropagation()
    onBlocked(BLOCKED_EVENTS[e.type] ?? CLIPBOARD_MESSAGE)
  }
  const onBeforeInput = (e: Event) => {
    const type = (e as InputEvent).inputType
    if (type && BLOCKED_INPUT_TYPES.has(type)) {
      e.preventDefault()
      e.stopPropagation()
      onBlocked(type.includes('Drop') || type.includes('Drag') ? DRAG_MESSAGE : CLIPBOARD_MESSAGE)
    }
  }
  // Cancelling dragover keeps the browser from opening a dropped file; the drop itself is then blocked.
  const onDragOver = (e: Event) => e.preventDefault()
  root.addEventListener('keydown', onKey, true)
  root.addEventListener('beforeinput', onBeforeInput, true)
  root.addEventListener('dragover', onDragOver, true)
  for (const type of Object.keys(BLOCKED_EVENTS)) root.addEventListener(type, onEvent, true)
  return () => {
    root.removeEventListener('keydown', onKey, true)
    root.removeEventListener('beforeinput', onBeforeInput, true)
    root.removeEventListener('dragover', onDragOver, true)
    for (const type of Object.keys(BLOCKED_EVENTS)) root.removeEventListener(type, onEvent, true)
  }
}
