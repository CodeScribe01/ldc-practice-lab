/**
 * Word 2013-like editor for the RSSB LDC "Hindi efficiency" test. Produces `{settings, doc}` JSON exactly in the
 * shape read by backend/src/LdcApp.Core/Efficiency/Word/WordDocument.cs.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { redo, redoDepth, undo, undoDepth } from '@tiptap/pm/history'
import { EditorView } from '@tiptap/pm/view'
import type { EditorState } from '@tiptap/pm/state'
import type { SimulatorProps, WordSettings, WordState } from '../efficiency/contract.ts'
import { cx } from '../../ui/primitives.tsx'
import {
  alignAction,
  clearFormattingAction,
  growFontAction,
  indentStepAction,
  paragraphAction,
  toggleAction,
  toggleUnderlineAction,
  underlineAction,
  type WordAction,
} from './actions.ts'
import { countWords, documentText, findNextMatch, looksHindi, replaceAllTr, replaceSelectionMatch, selectRange, selectTablePart } from './commands.ts'
import { FindReplaceDialog, FontDialog, HeaderFooterDialog, PageBordersDialog, PageSetupDialog, ParagraphDialog, TablePropertiesDialog, WordCountDialog, type FindReplaceApi } from './dialogs.tsx'
import { createEditorState, getWordState } from './editorState.ts'
import { getSelectionFormat } from './format.ts'
import { RETURN_FOCUS_EVENT } from './dom.ts'
import { Icon } from './icons.tsx'
import { pageBorderCss } from './pageStyle.ts'
import { installRestrictions } from './restrictions.ts'
import { Ribbon, type DialogRequest, type RibbonApi } from './Ribbon.tsx'
import { cssFontFamily, getSettings } from './schema.ts'
import { pageDimensions, ptToPx } from './units.ts'
import './word.css'

export interface WordSimulatorProps extends SimulatorProps<WordState> {
  /** File name shown in the title bar (default "Document1"). */
  documentName?: string
}

const SAVE_MESSAGE = 'Your document is saved automatically.'

export function WordSimulator({ initialState, onChange, onEvent, readOnly = false, titleBarExtra, height = '70vh', documentName = 'Document1' }: WordSimulatorProps) {
  const [mountedAt] = useState(() => performance.now())
  // initialState is read once, on mount.
  const [editorState, setEditorState] = useState<EditorState>(() => createEditorState(initialState))
  const stateRef = useRef(editorState)
  const viewRef = useRef<EditorView | null>(null)
  const hostRef = useRef<HTMLDivElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const latest = useRef({ onChange, onEvent, readOnly })
  useEffect(() => {
    latest.current = { onChange, onEvent, readOnly }
  })

  const [dialog, setDialog] = useState<DialogRequest | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [zoom, setZoomState] = useState(1)
  const [gridlines, setGridlines] = useState(true)

  const showToast = useCallback((msg: string) => {
    setToast(msg)
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 2200)
  }, [])
  useEffect(() => () => void (toastTimer.current && clearTimeout(toastTimer.current)), [])

  const emit = useCallback(
    (skill: string | null, action: string) => {
      if (!skill) return
      latest.current.onEvent?.({ t: Math.round((performance.now() - mountedAt) / 100) / 10, skill, action })
    },
    [mountedAt],
  )

  // ---------------------------------------------------------------- editor view
  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const view: EditorView = new EditorView(host, {
      state: stateRef.current,
      editable: () => !latest.current.readOnly,
      attributes: {
        spellcheck: 'false',
        autocorrect: 'off',
        autocapitalize: 'off',
        translate: 'no',
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': 'Document',
      },
      dispatchTransaction(tr) {
        const next = view.state.apply(tr)
        view.updateState(next)
        stateRef.current = next
        setEditorState(next)
        if (tr.docChanged) latest.current.onChange(getWordState(next))
      },
    })
    viewRef.current = view
    return () => {
      viewRef.current = null
      view.destroy()
    }
  }, [])

  useEffect(() => {
    viewRef.current?.setProps({ editable: () => !readOnly })
  }, [readOnly])

  const focusEditor = useCallback(() => {
    const v = viewRef.current
    if (v && !latest.current.readOnly) v.focus()
  }, [])

  const run = useCallback(
    (a: WordAction, opts: { focus?: boolean } = {}) => {
      const view = viewRef.current
      if (!view || latest.current.readOnly) return false
      const ok = a.cmd(view.state, view.dispatch, view)
      if (ok) emit(a.skill, a.action)
      // Do not take the focus away from a field the user is typing in (e.g. a spin box committed on blur).
      const active = document.activeElement as HTMLElement | null
      const inField = !!active && !view.dom.contains(active) && !!active.closest('input, select, textarea')
      if (opts.focus !== false && !inField) view.focus()
      return ok
    },
    [emit],
  )

  const doUndo = useCallback(() => {
    const v = viewRef.current
    if (v && !latest.current.readOnly) undo(v.state, v.dispatch)
  }, [])
  const doRedo = useCallback(() => {
    const v = viewRef.current
    if (v && !latest.current.readOnly) redo(v.state, v.dispatch)
  }, [])

  const openDialog = useCallback((d: DialogRequest) => {
    if (latest.current.readOnly) return
    setDialog(d)
  }, [])
  const closeDialog = useCallback(() => {
    setDialog(null)
    requestAnimationFrame(() => focusEditor())
  }, [focusEditor])
  const applyDialog = useCallback(
    (acts: WordAction[]) => {
      for (const a of acts) run(a, { focus: false })
      closeDialog()
    },
    [run, closeDialog],
  )

  // ---------------------------------------------------------------- restrictions + shortcuts
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const remove = installRestrictions(root, showToast)
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !(e.ctrlKey || e.metaKey) || e.altKey) return
      const view = viewRef.current
      if (!view) return
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key
      const target = e.target as HTMLElement | null
      const inField = !!target?.closest('input, textarea, select, .wd-dlg')
      const browserKeys = 'hfedjlrsp'
      if (inField || latest.current.readOnly) {
        // Keep the browser from acting on Word shortcuts (history, reload, print …) without changing the document.
        if (k.length === 1 && browserKeys.includes(k)) e.preventDefault()
        return
      }
      const st = view.state
      let a: WordAction | null = null
      let handled = true
      switch (k) {
        case 'b':
          a = toggleAction(st, 'bold')
          break
        case 'i':
          a = toggleAction(st, 'italic')
          break
        case 'u':
          a = toggleUnderlineAction(st)
          break
        case 'd':
          if (e.shiftKey) a = underlineAction('double')
          else openDialog({ kind: 'font' })
          break
        case 'e':
          a = alignAction('center')
          break
        case 'l':
          a = alignAction('left')
          break
        case 'r':
          a = alignAction('right')
          break
        case 'j':
          a = alignAction('justify')
          break
        case '=':
          a = toggleAction(st, 'subscript')
          break
        case '+':
          a = toggleAction(st, 'superscript')
          break
        case ']':
        case '>':
        case '.':
          if (k !== '.' || e.shiftKey) a = growFontAction(st, true)
          else handled = false
          break
        case '[':
        case '<':
        case ',':
          if (k !== ',' || e.shiftKey) a = growFontAction(st, false)
          else handled = false
          break
        case 'm':
          a = indentStepAction(!e.shiftKey)
          break
        case '1':
          a = paragraphAction('lineSpacing', 1)
          break
        case '2':
          a = paragraphAction('lineSpacing', 2)
          break
        case '5':
          a = paragraphAction('lineSpacing', 1.5)
          break
        case ' ':
          a = clearFormattingAction()
          break
        case 'h':
          openDialog({ kind: 'find', tab: 'replace' })
          break
        case 'f':
          openDialog({ kind: 'find', tab: 'find' })
          break
        case 'z':
          doUndo()
          break
        case 'y':
          doRedo()
          break
        case 's':
          showToast(SAVE_MESSAGE)
          break
        case 'p':
          showToast('Printing is not available in the exam.')
          break
        default:
          handled = false
      }
      if (!handled) return
      e.preventDefault()
      e.stopPropagation()
      if (a) run(a)
    }
    const onReturnFocus = (e: Event) => {
      if (!(e.target as HTMLElement).closest('.wd-dlg')) requestAnimationFrame(() => focusEditor())
    }
    root.addEventListener('keydown', onKey, true)
    root.addEventListener(RETURN_FOCUS_EVENT, onReturnFocus)
    return () => {
      remove()
      root.removeEventListener('keydown', onKey, true)
      root.removeEventListener(RETURN_FOCUS_EVENT, onReturnFocus)
    }
  }, [showToast, openDialog, doUndo, doRedo, run, focusEditor])

  // ---------------------------------------------------------------- derived state
  const settings: WordSettings = getSettings(editorState.doc)
  const fmt = useMemo(() => getSelectionFormat(editorState), [editorState])
  const words = useMemo(() => countWords(editorState.doc), [editorState.doc])
  const hindiDoc = useMemo(() => looksHindi(editorState.doc), [editorState.doc])

  const setZoom = useCallback((z: number) => setZoomState(Math.min(2, Math.max(0.5, Math.round(z * 100) / 100))), [])
  const fitZoom = useCallback(
    (mode: 'page' | 'width') => {
      const body = bodyRef.current
      if (!body) return
      const s = getSettings(stateRef.current.doc)
      const { w, h } = pageDimensions(s.page.size, s.page.orientation)
      const zw = (body.clientWidth - 40) / ptToPx(w)
      const zh = (body.clientHeight - 40) / ptToPx(h)
      setZoom(mode === 'width' ? zw : Math.min(zw, zh))
    },
    [setZoom],
  )

  const ribbonApi: RibbonApi = {
    state: editorState,
    fmt,
    settings,
    disabled: readOnly,
    run: (a) => void run(a),
    open: openDialog,
    toast: showToast,
    selectTable: (kind) => {
      const v = viewRef.current
      if (v) {
        selectTablePart(kind)(v.state, v.dispatch)
        v.focus()
      }
    },
    zoom,
    setZoom,
    fitZoom,
    gridlines,
    setGridlines,
  }

  const findApi: FindReplaceApi = {
    findNext: (find, matchCase) => {
      const v = viewRef.current
      if (!v) return false
      const m = findNextMatch(v.state.doc, find, v.state.selection.to, { matchCase })
      if (!m) return false
      selectRange(m)(v.state, v.dispatch)
      return true
    },
    replace: (find, rep, matchCase) => {
      const v = viewRef.current
      if (!v || latest.current.readOnly) return 'none'
      const tr = replaceSelectionMatch(v.state, find, rep, { matchCase })
      if (tr) {
        v.dispatch(tr)
        emit('word.edit.replace', 'replace')
      }
      const m = findNextMatch(v.state.doc, find, v.state.selection.to, { matchCase })
      if (m) selectRange(m)(v.state, v.dispatch)
      return tr ? 'replaced' : m ? 'found' : 'none'
    },
    replaceAll: (find, rep, matchCase) => {
      const v = viewRef.current
      if (!v || latest.current.readOnly) return 0
      const { tr, count } = replaceAllTr(v.state, find, rep, { matchCase })
      if (tr) {
        v.dispatch(tr)
        emit('word.edit.replace', `replaceAll:${count}`)
      }
      return count
    },
  }

  const sel = editorState.selection
  // Like Word, a short selection pre-fills "Find what".
  const selText = sel.empty ? '' : editorState.doc.textBetween(sel.from, sel.to, '\n')
  const selectedText = selText.length <= 40 && !selText.includes('\n') ? selText : ''
  const canUndo = !readOnly && undoDepth(editorState) > 0
  const canRedo = !readOnly && redoDepth(editorState) > 0

  return (
    <div ref={rootRef} className="wd-root office-surface" style={{ height }} data-testid="word-simulator">
      <div className="wd-titlebar">
        <span className="wd-appicon" aria-hidden="true">
          W
        </span>
        <div className="wd-qat" role="toolbar" aria-label="Quick Access Toolbar">
          <button type="button" title={SAVE_MESSAGE} aria-label="Save" onMouseDown={(e) => e.preventDefault()} onClick={() => showToast(SAVE_MESSAGE)}>
            <Icon name="save" />
          </button>
          <button type="button" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!canUndo} onMouseDown={(e) => e.preventDefault()} onClick={doUndo}>
            <Icon name="undo" />
          </button>
          <button type="button" title="Redo (Ctrl+Y)" aria-label="Redo" disabled={!canRedo} onMouseDown={(e) => e.preventDefault()} onClick={doRedo}>
            <Icon name="redo" />
          </button>
        </div>
        <div className="wd-title">{documentName} - Word</div>
        <div className="wd-title-extra">{titleBarExtra}</div>
      </div>

      <Ribbon api={ribbonApi} />

      <div ref={bodyRef} className="wd-body">
        <div className="wd-zoom">
          <Page settings={settings} zoom={zoom} gridlines={gridlines} onEditHeaderFooter={(which) => openDialog({ kind: which })}>
            <div ref={hostRef} className="wd-host" />
          </Page>
        </div>
      </div>

      <div className="wd-status" role="status" aria-label="Status bar">
        <span>PAGE 1 OF 1</span>
        <span>
          {words} {words === 1 ? 'WORD' : 'WORDS'}
        </span>
        <span>{hindiDoc ? 'HINDI (INDIA)' : 'ENGLISH (INDIA)'}</span>
        {readOnly && <span>READ-ONLY</span>}
        <span className="wd-status-spacer" />
        <button type="button" aria-label="Zoom Out" title="Zoom Out" onClick={() => setZoom(zoom - 0.1)}>
          −
        </button>
        <input type="range" min={50} max={200} step={10} value={Math.round(zoom * 100)} aria-label="Zoom" onChange={(e) => setZoom(Number(e.target.value) / 100)} />
        <button type="button" aria-label="Zoom In" title="Zoom In" onClick={() => setZoom(zoom + 0.1)}>
          +
        </button>
        <span style={{ minWidth: 34, textAlign: 'right' }}>{Math.round(zoom * 100)}%</span>
      </div>

      {toast && (
        <div className="wd-toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}

      {dialog?.kind === 'font' && <FontDialog state={editorState} fmt={fmt} onClose={closeDialog} onApply={applyDialog} />}
      {dialog?.kind === 'paragraph' && <ParagraphDialog fmt={fmt} onClose={closeDialog} onApply={applyDialog} />}
      {dialog?.kind === 'find' && <FindReplaceDialog initialTab={dialog.tab} hindiDefault={hindiDoc} initialFind={selectedText} api={findApi} onClose={closeDialog} />}
      {(dialog?.kind === 'header' || dialog?.kind === 'footer') && <HeaderFooterDialog which={dialog.kind} settings={settings} onClose={closeDialog} onApply={applyDialog} />}
      {dialog?.kind === 'pageBorders' && <PageBordersDialog settings={settings} onClose={closeDialog} onApply={applyDialog} />}
      {dialog?.kind === 'pageSetup' && <PageSetupDialog settings={settings} initialTab={dialog.tab} onClose={closeDialog} onApply={applyDialog} />}
      {dialog?.kind === 'tableProps' && <TablePropertiesDialog fmt={fmt} onClose={closeDialog} onApply={applyDialog} />}
      {dialog?.kind === 'wordCount' && (
        <WordCountDialog
          stats={(() => {
            const text = documentText(editorState.doc)
            let paragraphs = 0
            editorState.doc.descendants((n) => {
              if (n.type.name === 'paragraph' && n.textContent.trim()) paragraphs++
              return true
            })
            return { words, chars: text.replace(/\n/g, '').length, charsNoSpaces: text.replace(/\s/g, '').length, paragraphs }
          })()}
          onClose={closeDialog}
        />
      )}
    </div>
  )
}

// ------------------------------------------------------------------------------------------ Page

function Page({
  settings,
  zoom,
  gridlines,
  children,
  onEditHeaderFooter,
}: {
  settings: WordSettings
  zoom: number
  gridlines: boolean
  children: ReactNode
  onEditHeaderFooter: (which: 'header' | 'footer') => void
}) {
  const { w, h } = pageDimensions(settings.page.size, settings.page.orientation)
  const m = settings.page.margins
  const px = (pt: number) => Math.round(ptToPx(pt) * 100) / 100
  const border = settings.page.border
  const pn = settings.pageNumber
  const hfTop = px(Math.min(36, m.top * 0.5))
  const hfBottom = px(Math.min(36, m.bottom * 0.5))
  const pageStyle: CSSProperties = {
    width: px(w),
    minHeight: px(h),
    padding: `${px(m.top)}px ${px(m.right)}px ${px(m.bottom)}px ${px(m.left)}px`,
    background: settings.page.color ?? '#ffffff',
    zoom,
  }
  const crop = (x: 'left' | 'right', y: 'top' | 'bottom') => {
    const style: CSSProperties = {
      [x]: px(x === 'left' ? m.left : m.right) - 14,
      [y]: px(y === 'top' ? m.top : m.bottom) - 14,
      [`border${x === 'left' ? 'Right' : 'Left'}`]: '1px solid #bfbfbf',
      [`border${y === 'top' ? 'Bottom' : 'Top'}`]: '1px solid #bfbfbf',
    }
    return <span className="wd-crop" style={style} aria-hidden="true" />
  }
  const hfBox = (which: 'header' | 'footer') => {
    const hf = settings[which]
    const showPn = pn && pn.position === which
    return (
      <div
        className="wd-hf"
        data-testid={`page-${which}`}
        aria-label={which === 'header' ? 'Header' : 'Footer'}
        title={`Double-click to edit the ${which}`}
        style={{ left: px(m.left), right: px(m.right), [which === 'header' ? 'top' : 'bottom']: which === 'header' ? hfTop : hfBottom, fontFamily: cssFontFamily(settings.defaults.fontFamily) }}
        onDoubleClick={() => onEditHeaderFooter(which)}
      >
        <span className="wd-hf-tip" style={which === 'header' ? { bottom: '100%' } : { top: '100%' }}>
          {which === 'header' ? 'Header' : 'Footer'}
        </span>
        {which === 'footer' && showPn && <div style={{ textAlign: pn.align }}>1</div>}
        {hf.text && <div style={{ textAlign: hf.align }}>{hf.text}</div>}
        {which === 'header' && showPn && <div style={{ textAlign: pn.align }}>1</div>}
      </div>
    )
  }
  return (
    <div className={cx('wd-page', !gridlines && 'no-gridlines')} style={pageStyle} data-testid="word-page">
      {border && <div className="wd-pborder" data-testid="page-border" style={{ inset: px(24), border: pageBorderCss(border) }} />}
      {crop('left', 'top')}
      {crop('right', 'top')}
      {crop('left', 'bottom')}
      {crop('right', 'bottom')}
      {hfBox('header')}
      <div className="wd-page-content" style={{ fontFamily: cssFontFamily(settings.defaults.fontFamily), fontSize: `${settings.defaults.fontSize}pt` }}>
        {children}
      </div>
      {hfBox('footer')}
    </div>
  )
}
