import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { devlysToUnicode } from '../../engines/devlys/index.ts'
import { cx } from '../../ui/primitives.tsx'
import { decodeTypedWord, encodeTypedWord, gailKey, inscriptKey, layoutLabel, NO_DEVLYS, type HindiLayout } from './layouts.ts'
import { typingTextClass, type BackspaceMode, type TypingFontSize } from './testSettings.ts'

export interface TypingStats {
  keystrokes: number
  backspaces: number
}

export interface TypingInputProps {
  value: string
  onChange: (next: string, stats: TypingStats) => void
  stats: TypingStats
  language: 'hi' | 'en'
  /**
   * word: the official RSSB rule (S1 para क) — Backspace works only until Space/Enter is pressed, a word is final once
   * committed. free: any correction (learning mode, practice by choice). off: no correction at all (practice by choice).
   */
  backspace: BackspaceMode
  /** Official rule: Alt and Ctrl keys (and their shortcuts) do not work in the typing test. */
  blockAltCtrl: boolean
  /** Hindi: draw the ASCII keystrokes with the DevLys 010 font (false = plain ASCII; a Unicode preview is shown elsewhere). */
  devlysFont: boolean
  /**
   * Hindi keyboard layout (practice). The value is always DevLys 010 keystrokes; with GAIL and InScript the box shows
   * the Unicode text instead, and keys are read by their physical position.
   */
  layout?: HindiLayout
  fontSize?: TypingFontSize
  disabled?: boolean
  autoFocus?: boolean
  /** Short explanation shown when a key is refused. */
  onRefused?: (message: string) => void
  className?: string
  style?: CSSProperties
  ariaLabel?: string
}

const MAX_LENGTH = 20000

/**
 * Append-only typing box. Every key is handled here (the browser's own editing is disabled), so the caret always stays
 * at the end, committed words cannot be changed, and paste/drop/autocorrect cannot insert text.
 */
export function TypingInput({
  value,
  onChange,
  stats,
  language,
  backspace: backspaceMode,
  blockAltCtrl,
  devlysFont,
  layout = 'devlys',
  fontSize = 'medium',
  disabled,
  autoFocus,
  onRefused,
  className,
  style,
  ariaLabel,
}: TypingInputProps) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const mode: HindiLayout = language === 'hi' ? layout : 'devlys'
  // InScript: the word being typed, in Unicode, and the DevLys keystrokes it was stored as.
  const [word, setWord] = useState({ stored: '', text: '' })
  // Latest props for the native listener.
  const latest = useRef({ value, stats, onChange, onRefused, language, backspaceMode, disabled, mode, word })
  latest.current = { value, stats, onChange, onRefused, language, backspaceMode, disabled, mode, word }

  /** What the box shows: DevLys keystrokes (legacy fonts), or their Unicode reading (GAIL, InScript). */
  const display = useMemo(() => {
    if (mode === 'gail') return devlysToUnicode(value.split(NO_DEVLYS).join(''))
    if (mode !== 'inscript') return value
    const [committed, tail] = splitWord(value)
    return devlysToUnicode(committed.split(NO_DEVLYS).join('')) + currentText(word, tail)
  }, [mode, value, word])

  const keepCaretAtEnd = () => {
    const el = ref.current
    if (!el) return
    const end = el.value.length
    if (el.selectionStart !== end || el.selectionEnd !== end) el.setSelectionRange(end, end)
  }

  useEffect(() => {
    keepCaretAtEnd()
    const el = ref.current
    if (el) el.scrollTop = el.scrollHeight
  }, [value])

  useEffect(() => {
    if (autoFocus && !disabled) ref.current?.focus()
  }, [autoFocus, disabled])

  const insert = (text: string) => {
    const l = latest.current
    if (l.disabled) return
    if (l.language === 'hi' && l.mode !== 'inscript' && /[^\x20-\x7E\n]/.test(text)) {
      l.onRefused?.('Hindi is typed with English (US) keys in DevLys 010. Switch your keyboard layout to English; do not use a Hindi input method.')
      return
    }
    if (l.value.length + text.length > MAX_LENGTH) return
    l.onChange(l.value + text, { keystrokes: l.stats.keystrokes + text.length, backspaces: l.stats.backspaces })
  }

  const backspace = () => {
    const l = latest.current
    if (l.disabled || !l.value) return
    if (l.backspaceMode === 'off') {
      l.onRefused?.('Backspace is switched off for this test: keep typing (mistakes are counted at the end).')
      return
    }
    if (l.backspaceMode === 'word' && /\s$/.test(l.value)) {
      l.onRefused?.('Backspace works only inside the word you are typing. A word is final once you press Space or Enter (RSSB rule).')
      return
    }
    l.onChange(l.value.slice(0, -1), { keystrokes: l.stats.keystrokes + 1, backspaces: l.stats.backspaces + 1 })
  }

  /** InScript: add a character to the word being typed (stored again as DevLys keystrokes). */
  const typeInscript = (ch: string) => {
    const l = latest.current
    if (l.disabled) return
    const [committed, tail] = splitWord(l.value)
    const text = currentText(l.word, tail) + ch
    const stored = encodeTypedWord(text)
    if (committed.length + stored.length > MAX_LENGTH) return
    setWord({ stored, text })
    l.onChange(committed + stored, { keystrokes: l.stats.keystrokes + 1, backspaces: l.stats.backspaces })
  }

  /** InScript: Backspace removes the last character (code point) of the word being typed. */
  const backspaceInscript = () => {
    const l = latest.current
    if (l.disabled || !l.value) return
    const [committed, tail] = splitWord(l.value)
    if (!tail || l.backspaceMode === 'off') return backspace() // at a word boundary the usual rules apply
    const chars = Array.from(currentText(l.word, tail))
    chars.pop()
    const text = chars.join('')
    const stored = encodeTypedWord(text)
    setWord({ stored, text })
    l.onChange(committed + stored, { keystrokes: l.stats.keystrokes + 1, backspaces: l.stats.backspaces + 1 })
  }

  /** GAIL and InScript keys, read by their position on the keyboard. Returns false for keys handled elsewhere. */
  const layoutKey = (code: string, shift: boolean, key: string): boolean => {
    const l = latest.current
    if (l.mode === 'gail') {
      const keys = gailKey(code, shift)
      if (keys === undefined) return false
      if (keys === null) l.onRefused?.('This Remington (GAIL) key has no DevLys 010 equivalent without Alt, so it is not used in these tests.')
      else insert(keys)
      return true
    }
    if (l.mode === 'inscript') {
      const ch = inscriptKey(code, shift)
      if (ch) typeInscript(ch)
      else if (key.length === 1 && key !== ' ') l.onRefused?.('This key types nothing in the InScript layout.')
      else return false
      return true
    }
    return false
  }

  // Fallback for keyboards that do not report keys in keydown (mobile soft keyboards): handle the input intent instead.
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onBeforeInput = (e: InputEvent) => {
      if (!e.cancelable) return
      e.preventDefault()
      if (latest.current.mode === 'gail' || latest.current.mode === 'inscript') {
        if (e.inputType === 'insertText') latest.current.onRefused?.('This layout needs a physical keyboard.')
        if (e.inputType !== 'insertText' && e.inputType !== 'deleteContentBackward') return
      }
      switch (e.inputType) {
        case 'insertText':
          if (e.data && latest.current.mode !== 'gail' && latest.current.mode !== 'inscript') insert(e.data)
          break
        case 'insertLineBreak':
        case 'insertParagraph':
          insert('\n')
          break
        case 'deleteContentBackward':
          if (latest.current.mode === 'inscript') backspaceInscript()
          else backspace()
          break
        default:
          break // paste, drop, delete forward, word deletion, autocorrect replacements: refused
      }
    }
    el.addEventListener('beforeinput', onBeforeInput)
    return () => el.removeEventListener('beforeinput', onBeforeInput)
    // insert/backspace read everything from `latest`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <textarea
      ref={ref}
      value={display}
      disabled={disabled}
      aria-label={ariaLabel ?? (language === 'hi' ? `Type the Hindi passage here (${layoutLabel(mode)})` : 'Type the passage here')}
      autoComplete="off"
      autoCorrect="off"
      autoCapitalize="off"
      spellCheck={false}
      data-gramm="false"
      lang="en"
      className={cx(
        'block w-full resize-none rounded-lg border border-line-strong bg-white p-4 text-[#111] focus:border-brand focus:ring-2 focus:ring-brand/30 focus:outline-none disabled:opacity-70',
        mode === 'gail' || mode === 'inscript'
          ? cx('font-hindi leading-relaxed', typingTextClass(language, false, fontSize, 'passage'))
          : cx(
              language === 'hi' && devlysFont ? (mode === 'krutidev' ? 'font-krutidev leading-relaxed' : 'font-devlys leading-relaxed') : language === 'hi' ? 'font-mono' : 'leading-relaxed',
              typingTextClass(language, devlysFont, fontSize, 'input'),
            ),
        className,
      )}
      style={language === 'en' ? { fontFamily: 'Calibri, Carlito, "Segoe UI", sans-serif', ...style } : style}
      onKeyDown={(e) => {
        const k = e.key
        if (e.nativeEvent.isComposing || k === 'Process' || k === 'Unidentified' || k === 'Dead') return // see beforeinput
        if (k === 'Shift' || k === 'CapsLock') return
        e.preventDefault()
        if (disabled) return
        if (blockAltCtrl && (e.altKey || e.ctrlKey || e.metaKey)) {
          if (k !== 'Alt' && k !== 'Control' && k !== 'Meta' && k !== 'AltGraph') onRefused?.('Alt and Ctrl keys are disabled in the typing test.')
          return
        }
        if (k === 'Backspace') {
          if (mode === 'inscript') backspaceInscript()
          else backspace()
        } else if (k === 'Enter') insert('\n')
        else if (k === ' ') insert(' ')
        else if ((mode === 'gail' || mode === 'inscript') && layoutKey(e.nativeEvent.code, e.shiftKey, k)) return
        else if (k.length === 1) insert(k)
        else if (k === 'Delete' || k.startsWith('Arrow') || k === 'Home' || k === 'End' || k === 'PageUp' || k === 'PageDown') {
          onRefused?.('Only typing at the end of your text is possible: the cursor cannot be moved.')
        }
      }}
      onChange={() => {
        /* all edits go through onKeyDown/beforeinput; React restores the controlled value */
      }}
      onSelect={keepCaretAtEnd}
      onMouseUp={keepCaretAtEnd}
      onPaste={(e) => {
        e.preventDefault()
        onRefused?.('Pasting is not allowed.')
      }}
      onCut={(e) => e.preventDefault()}
      onCopy={(e) => e.preventDefault()}
      onDrop={(e) => e.preventDefault()}
      onDragOver={(e) => e.preventDefault()}
      onContextMenu={(e) => e.preventDefault()}
    />
  )
}

/** Text up to and including the last space or line break, and the word being typed after it. */
function splitWord(value: string): [string, string] {
  const m = /\s(?=\S*$)/.exec(value)
  return m ? [value.slice(0, m.index + 1), value.slice(m.index + 1)] : ['', value]
}

/** The Unicode word being typed: the one remembered for these keystrokes, or (after a reload) their Unicode reading. */
function currentText(word: { stored: string; text: string }, tail: string) {
  return word.stored === tail ? word.text : decodeTypedWord(tail)
}
