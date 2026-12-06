import type { MouseEvent } from 'react'

/** Keeps the focus (and the visible selection) in the document when a ribbon control is clicked. */
export function keepFocus(e: MouseEvent) {
  const t = e.target as HTMLElement
  if (t.closest('input, select, textarea')) return
  e.preventDefault()
}

/** Fired (bubbling) by ribbon fields after Enter so that the simulator puts the focus back into the document. */
export const RETURN_FOCUS_EVENT = 'wd-return-focus'

export function requestDocumentFocus(from: EventTarget) {
  from.dispatchEvent(new CustomEvent(RETURN_FOCUS_EVENT, { bubbles: true }))
}
