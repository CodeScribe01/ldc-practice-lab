/** Keystroke buffer of a "Hindi (DevLys keys)" text field (see HindiInput.tsx). */
import { devlysToUnicode } from '../../engines/devlys/index.ts'

export interface DevlysBuffer {
  /** Text before the DevLys-typed part (typed in English mode or pre-filled). */
  prefix: string
  /** DevLys keystrokes typed since the prefix. */
  keys: string
}

export function devlysValue(b: DevlysBuffer): string {
  return b.prefix + devlysToUnicode(b.keys)
}

/** Applies one key to the buffer; returns null when the key is not handled (navigation, shortcuts …). */
export function devlysKey(b: DevlysBuffer, key: string, mods: { ctrl?: boolean; alt?: boolean; meta?: boolean } = {}): DevlysBuffer | null {
  if (mods.ctrl || mods.meta || mods.alt) return null
  if (key === 'Backspace') {
    if (b.keys) return { ...b, keys: Array.from(b.keys).slice(0, -1).join('') }
    return { ...b, prefix: Array.from(b.prefix).slice(0, -1).join('') }
  }
  if (Array.from(key).length === 1) return { ...b, keys: b.keys + key }
  return null
}
