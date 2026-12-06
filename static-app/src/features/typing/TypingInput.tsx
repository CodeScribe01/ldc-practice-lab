import { useEffect, useRef, type CSSProperties } from 'react'
import { cx } from '../../ui/primitives.tsx'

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
   * Official RSSB rule (S1 para क): Backspace works only until Space/Enter is pressed — a word is final once committed.
   * Learning mode passes false to allow free correction.
   */
  backspaceUntilSpace: boolean
  /** Official rule: Alt and Ctrl keys (and their shortcuts) do not work in the typing test. */
  blockAltCtrl: boolean
  /** Hindi: draw the ASCII keystrokes with the DevLys 010 font (false = plain ASCII; a Unicode preview is shown elsewhere). */
  devlysFont: boolean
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
  backspaceUntilSpace,
  blockAltCtrl,
  devlysFont,
  disabled,
  autoFocus,
  onRefused,
  className,
  style,
  ariaLabel,
}: TypingInputProps) {
  const ref = useRef<HTMLTextAreaElement>(null)
  // Latest props for the native listener.
  const latest = useRef({ value, stats, onChange, onRefused, language, backspaceUntilSpace, disabled })
  latest.current = { value, stats, onChange, onRefused, language, backspaceUntilSpace, disabled }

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
    if (l.language === 'hi' && /[^\x20-\x7E\n]/.test(text)) {
      l.onRefused?.('Hindi is typed with English (US) keys in DevLys 010. Switch your keyboard layout to English; do not use a Hindi input method.')
      return
    }
    if (l.value.length + text.length > MAX_LENGTH) return
    l.onChange(l.value + text, { keystrokes: l.stats.keystrokes + text.length, backspaces: l.stats.backspaces })
  }

  const backspace = () => {
    const l = latest.current
    if (l.disabled || !l.value) return
    if (l.backspaceUntilSpace && /\s$/.test(l.value)) {
      l.onRefused?.('Backspace works only inside the word you are typing. A word is final once you press Space or Enter (RSSB rule).')
      return
    }
    l.onChange(l.value.slice(0, -1), { keystrokes: l.stats.keystrokes + 1, backspaces: l.stats.backspaces + 1 })
  }

  // Fallback for keyboards that do not report keys in keydown (mobile soft keyboards): handle the input intent instead.
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onBeforeInput = (e: InputEvent) => {
      if (!e.cancelable) return
      e.preventDefault()
      switch (e.inputType) {
        case 'insertText':
          if (e.data) insert(e.data)
          break
        case 'insertLineBreak':
        case 'insertParagraph':
          insert('\n')
          break
        case 'deleteContentBackward':
          backspace()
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
      value={value}
      disabled={disabled}
      aria-label={ariaLabel ?? (language === 'hi' ? 'Type the Hindi passage here (DevLys 010)' : 'Type the passage here')}
      autoComplete="off"
      autoCorrect="off"
      autoCapitalize="off"
      spellCheck={false}
      data-gramm="false"
      lang="en"
      className={cx(
        'block w-full resize-none rounded-lg border border-line-strong bg-white p-4 text-[#111] focus:border-brand focus:ring-2 focus:ring-brand/30 focus:outline-none disabled:opacity-70',
        language === 'hi' && devlysFont ? 'font-devlys text-2xl leading-relaxed' : language === 'hi' ? 'font-mono text-lg' : 'text-xl leading-relaxed',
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
        if (k === 'Backspace') backspace()
        else if (k === 'Enter') insert('\n')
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
