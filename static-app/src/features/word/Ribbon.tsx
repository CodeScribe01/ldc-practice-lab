/** The ribbon: FILE, HOME, INSERT, DESIGN, PAGE LAYOUT, REFERENCES, MAILINGS, REVIEW, VIEW + TABLE TOOLS. */
import { useState, type CSSProperties } from 'react'
import type { EditorState } from '@tiptap/pm/state'
import type { Align, WordSettings } from '../efficiency/contract.ts'
import { cx } from '../../ui/primitives.tsx'
import {
  alignAction,
  cellAlignmentAction,
  cellShadingAction,
  cellVAlignAction,
  clearFormattingAction,
  fontColorAction,
  fontFamilyAction,
  fontSizeAction,
  growFontAction,
  highlightAction,
  indentStepAction,
  marginsAction,
  orientationAction,
  pageColorAction,
  pageNumberAction,
  pageSizeAction,
  paragraphAction,
  shadingAction,
  tableBorderColorAction,
  tableBorderScopeAction,
  tableBorderStyleAction,
  toggleAction,
  toggleStrikeAction,
  toggleUnderlineAction,
  underlineAction,
  headerFooterAction,
  type WordAction,
} from './actions.ts'
import { FONT_FAMILIES } from './colors.ts'
import { ColorPalette, Combo, HighlightPalette, MenuHead, MenuItem, MenuSep, RBig, RBtn, RDrop, RGroup, RSplit, SubMenu, UnitSpin } from './controls.tsx'
import type { SelectionFormat } from './format.ts'
import { ColorGlyph, Glyph, Icon } from './icons.tsx'
import { cssFontFamily, underlineCss, type BorderScope, type TableBorderStyle, type VAlign } from './schema.ts'
import { FONT_SIZES, PAGE_SIZES, clampFontSize, cmToPt, formatNumber, ptToCm } from './units.ts'

export type DialogRequest =
  | { kind: 'font' }
  | { kind: 'paragraph' }
  | { kind: 'find'; tab: 'find' | 'replace' }
  | { kind: 'header' }
  | { kind: 'footer' }
  | { kind: 'pageBorders' }
  | { kind: 'pageSetup'; tab: 'margins' | 'paper' }
  | { kind: 'tableProps' }
  | { kind: 'wordCount' }

export interface RibbonApi {
  state: EditorState
  fmt: SelectionFormat
  settings: WordSettings
  disabled: boolean
  run: (a: WordAction) => void
  open: (d: DialogRequest) => void
  toast: (msg: string) => void
  selectTable: (kind: 'cell' | 'row' | 'column' | 'table') => void
  zoom: number
  setZoom: (z: number) => void
  fitZoom: (mode: 'page' | 'width') => void
  gridlines: boolean
  setGridlines: (on: boolean) => void
}

type TabId = 'home' | 'insert' | 'design' | 'layout' | 'references' | 'mailings' | 'review' | 'view' | 'tableDesign' | 'tableLayout'

const MAIN_TABS: Array<{ id: TabId; label: string }> = [
  { id: 'home', label: 'HOME' },
  { id: 'insert', label: 'INSERT' },
  { id: 'design', label: 'DESIGN' },
  { id: 'layout', label: 'PAGE LAYOUT' },
  { id: 'references', label: 'REFERENCES' },
  { id: 'mailings', label: 'MAILINGS' },
  { id: 'review', label: 'REVIEW' },
  { id: 'view', label: 'VIEW' },
]

const NOT_ALLOWED = 'Not allowed in the exam'
const NOT_NEEDED = 'Not needed for the efficiency test'

export function Ribbon({ api }: { api: RibbonApi }) {
  const [tab, setTab] = useState<TabId>('home')
  const inTable = api.fmt.inTable
  const active: TabId = !inTable && (tab === 'tableDesign' || tab === 'tableLayout') ? 'home' : tab
  return (
    <>
      <div className="wd-tabs" role="tablist" aria-label="Ribbon tabs">
        <button type="button" className="wd-tab is-file" role="tab" aria-selected="false" onClick={() => api.toast('The FILE menu (Save, Print, Open) is not available in the exam. Your work is saved automatically.')}>
          FILE
        </button>
        {MAIN_TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={active === t.id} className={cx('wd-tab', active === t.id && 'is-active')} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
        {inTable && (
          <div className="wd-ctx">
            <div className="wd-ctx-label">TABLE TOOLS</div>
            <div className="wd-ctx-tabs">
              <button type="button" role="tab" aria-selected={active === 'tableDesign'} className={cx('wd-tab is-context', active === 'tableDesign' && 'is-active')} onClick={() => setTab('tableDesign')}>
                DESIGN
              </button>
              <button type="button" role="tab" aria-selected={active === 'tableLayout'} className={cx('wd-tab is-context', active === 'tableLayout' && 'is-active')} onClick={() => setTab('tableLayout')}>
                LAYOUT
              </button>
            </div>
          </div>
        )}
      </div>
      <div className={cx('wd-ribbon', api.disabled && 'is-disabled')} role="toolbar" aria-label="Ribbon" aria-disabled={api.disabled}>
        {active === 'home' && <HomeTab api={api} />}
        {active === 'insert' && <InsertTab api={api} />}
        {active === 'design' && <DesignTab api={api} />}
        {active === 'layout' && <LayoutTab api={api} />}
        {(active === 'references' || active === 'mailings') && <div className="wd-muted-note">{NOT_NEEDED}</div>}
        {active === 'review' && <ReviewTab api={api} />}
        {active === 'view' && <ViewTab api={api} />}
        {active === 'tableDesign' && <TableDesignTab api={api} />}
        {active === 'tableLayout' && <TableLayoutTab api={api} />}
      </div>
    </>
  )
}

// ------------------------------------------------------------------------------------------ HOME

const UNDERLINE_MENU: Array<{ v: string; label: string }> = [
  { v: 'single', label: 'Underline' },
  { v: 'double', label: 'Double underline' },
  { v: 'thick', label: 'Thick underline' },
  { v: 'dotted', label: 'Dotted underline' },
  { v: 'dash', label: 'Dashed underline' },
  { v: 'wave', label: 'Wavy underline' },
  { v: 'words', label: 'Words only' },
]

const LINE_SPACINGS = [1, 1.15, 1.5, 2, 2.5, 3]

function ULine({ style }: { style: string }) {
  const css = Object.fromEntries(
    underlineCss(style)
      .split(';')
      .map((d) => d.split(':'))
      .map(([k, v]) => [k.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()), v]),
  )
  return <span style={{ ...css, display: 'inline-block', minWidth: 90, color: '#262626' }}>{style === 'words' ? 'Words only' : ' '.repeat(22)}</span>
}

function HomeTab({ api }: { api: RibbonApi }) {
  const { fmt, state, run } = api
  const [lastHighlight, setLastHighlight] = useState('#FFFF00')
  const [lastColor, setLastColor] = useState('#FF0000')
  const [lastShade, setLastShade] = useState<string | null>(null)
  const sizeText = fmt.fontSize === null ? '' : formatNumber(fmt.fontSize)
  return (
    <>
      <RGroup label="Clipboard">
        <RBig icon="paste" label={<>Paste</>} title={`Paste — ${NOT_ALLOWED}`} disabled />
        <div className="wd-rows">
          <RBtn title={`Cut — ${NOT_ALLOWED}`} disabled label="Cut">
            <Icon name="cut" />
          </RBtn>
          <RBtn title={`Copy — ${NOT_ALLOWED}`} disabled label="Copy">
            <Icon name="copy" />
          </RBtn>
          <RBtn title={`Format Painter — ${NOT_ALLOWED}`} disabled label="Format Painter">
            <Icon name="painter" />
          </RBtn>
        </div>
      </RGroup>

      <RGroup label="Font" onLaunch={() => api.open({ kind: 'font' })} launchTitle="Font (Ctrl+D)">
        <div className="wd-rows">
          <div className="wd-row">
            <Combo
              label="Font"
              width={132}
              value={fmt.fontFamily ?? ''}
              options={FONT_FAMILIES}
              renderOption={(f) => <span style={{ fontFamily: cssFontFamily(f), fontSize: 13 }}>{f}</span>}
              onCommit={(f) => run(fontFamilyAction(f))}
            />
            <Combo
              label="Font Size"
              width={50}
              value={sizeText}
              options={FONT_SIZES.map(String)}
              onCommit={(s) => {
                const n = clampFontSize(Number(s.replace(/pt$/i, '').trim()))
                if (n === null) api.toast('This is not a valid number.')
                else run(fontSizeAction(state, n))
              }}
            />
            <RBtn title="Grow Font (Ctrl+Shift+>)" onClick={() => run(growFontAction(state, true))}>
              <Glyph>
                A<sup style={{ fontSize: 8 }}>▲</sup>
              </Glyph>
            </RBtn>
            <RBtn title="Shrink Font (Ctrl+Shift+<)" onClick={() => run(growFontAction(state, false))}>
              <Glyph style={{ fontSize: 12 }}>
                A<sup style={{ fontSize: 8 }}>▼</sup>
              </Glyph>
            </RBtn>
            <span className="wd-sep" />
            <RBtn title="Clear All Formatting" onClick={() => run(clearFormattingAction())}>
              <Icon name="clear" />
            </RBtn>
          </div>
          <div className="wd-row">
            <RBtn title="Bold (Ctrl+B)" on={fmt.bold} onClick={() => run(toggleAction(state, 'bold'))}>
              <Glyph style={{ fontWeight: 700 }}>B</Glyph>
            </RBtn>
            <RBtn title="Italic (Ctrl+I)" on={fmt.italic} onClick={() => run(toggleAction(state, 'italic'))}>
              <Glyph style={{ fontStyle: 'italic', fontFamily: 'Georgia, serif' }}>I</Glyph>
            </RBtn>
            <RSplit
              title="Underline (Ctrl+U)"
              arrowTitle="Underline style"
              on={!!fmt.underline}
              onClick={() => run(toggleUnderlineAction(state, fmt.underline && fmt.underline !== 'mixed' ? fmt.underline : 'single'))}
              menu={(close) => (
                <div className="wd-menu">
                  {UNDERLINE_MENU.map((u) => (
                    <MenuItem
                      key={u.v}
                      title={u.label}
                      checked={fmt.underline === u.v}
                      onClick={() => {
                        close()
                        run(underlineAction(u.v))
                      }}
                    >
                      <ULine style={u.v} />
                    </MenuItem>
                  ))}
                  <MenuSep />
                  <MenuItem
                    onClick={() => {
                      close()
                      run(underlineAction(null))
                    }}
                  >
                    No underline
                  </MenuItem>
                  <MenuItem
                    onClick={() => {
                      close()
                      api.open({ kind: 'font' })
                    }}
                  >
                    More Underlines…
                  </MenuItem>
                </div>
              )}
            >
              <Glyph style={{ textDecoration: fmt.underline === 'double' ? 'underline double' : 'underline' }}>U</Glyph>
            </RSplit>
            <RBtn title="Strikethrough" on={fmt.strike === 'single'} onClick={() => run(toggleStrikeAction(state))}>
              <Glyph style={{ fontSize: 11, textDecoration: 'line-through' }}>abc</Glyph>
            </RBtn>
            <RBtn title="Subscript (Ctrl+=)" on={fmt.subscript} onClick={() => run(toggleAction(state, 'subscript'))}>
              <Glyph style={{ fontSize: 12 }}>
                x<sub style={{ fontSize: 8 }}>2</sub>
              </Glyph>
            </RBtn>
            <RBtn title="Superscript (Ctrl+Shift++)" on={fmt.superscript} onClick={() => run(toggleAction(state, 'superscript'))}>
              <Glyph style={{ fontSize: 12 }}>
                x<sup style={{ fontSize: 8 }}>2</sup>
              </Glyph>
            </RBtn>
            <span className="wd-sep" />
            <RDrop title="Text Effects and Typography" content={<Glyph style={{ color: '#2b7bd6', textShadow: '0 0 2px #7fb2ee' }}>A</Glyph>}>
              {(close) => (
                <div className="wd-menu">
                  <MenuHead>Text Effects</MenuHead>
                  <MenuItem
                    checked={fmt.shadow}
                    onClick={() => {
                      close()
                      run(toggleAction(state, 'shadow'))
                    }}
                  >
                    <span style={{ textShadow: '0.06em 0.06em 0.08em rgba(0,0,0,0.5)' }}>Shadow</span>
                  </MenuItem>
                  <MenuItem disabled title={NOT_NEEDED}>
                    Outline
                  </MenuItem>
                  <MenuItem disabled title={NOT_NEEDED}>
                    Reflection
                  </MenuItem>
                  <MenuItem disabled title={NOT_NEEDED}>
                    Glow
                  </MenuItem>
                </div>
              )}
            </RDrop>
            <RSplit
              title="Text Highlight Color"
              arrowTitle="Highlight colors"
              onClick={() => run(highlightAction(lastHighlight))}
              menu={(close) => (
                <HighlightPalette
                  value={fmt.highlight}
                  onPick={(c) => {
                    close()
                    if (c) setLastHighlight(c)
                    run(highlightAction(c))
                  }}
                />
              )}
            >
              <ColorGlyph color={lastHighlight}>
                <Icon name="pen" size={14} />
              </ColorGlyph>
            </RSplit>
            <RSplit
              title="Font Color"
              arrowTitle="Font colors"
              onClick={() => run(fontColorAction(lastColor))}
              menu={(close) => (
                <ColorPalette
                  value={fmt.color}
                  none="Automatic"
                  onPick={(c) => {
                    close()
                    if (c) setLastColor(c)
                    run(fontColorAction(c))
                  }}
                />
              )}
            >
              <ColorGlyph color={lastColor}>A</ColorGlyph>
            </RSplit>
          </div>
        </div>
      </RGroup>

      <RGroup label="Paragraph" onLaunch={() => api.open({ kind: 'paragraph' })} launchTitle="Paragraph Settings">
        <div className="wd-rows">
          <div className="wd-row">
            <RBtn title="Decrease Indent" onClick={() => run(indentStepAction(false))}>
              <Icon name="indentDec" />
            </RBtn>
            <RBtn title="Increase Indent" onClick={() => run(indentStepAction(true))}>
              <Icon name="indentInc" />
            </RBtn>
            <span className="wd-sep" />
            <RDrop title="Line and Paragraph Spacing" icon="lineSpacing">
              {(close) => (
                <div className="wd-menu">
                  {LINE_SPACINGS.map((v) => (
                    <MenuItem
                      key={v}
                      checked={Math.abs(fmt.para.lineSpacing - v) < 1e-6}
                      onClick={() => {
                        close()
                        run(paragraphAction('lineSpacing', v))
                      }}
                    >
                      {v.toFixed(v === 1.15 ? 2 : 1)}
                    </MenuItem>
                  ))}
                  <MenuSep />
                  <MenuItem
                    onClick={() => {
                      close()
                      api.open({ kind: 'paragraph' })
                    }}
                  >
                    Line Spacing Options…
                  </MenuItem>
                  <MenuItem
                    onClick={() => {
                      close()
                      run(paragraphAction('spaceBefore', fmt.para.spaceBefore > 0 ? 0 : 12))
                    }}
                  >
                    {fmt.para.spaceBefore > 0 ? 'Remove Space Before Paragraph' : 'Add Space Before Paragraph'}
                  </MenuItem>
                  <MenuItem
                    onClick={() => {
                      close()
                      run(paragraphAction('spaceAfter', fmt.para.spaceAfter > 0 ? 0 : 12))
                    }}
                  >
                    {fmt.para.spaceAfter > 0 ? 'Remove Space After Paragraph' : 'Add Space After Paragraph'}
                  </MenuItem>
                </div>
              )}
            </RDrop>
          </div>
          <div className="wd-row">
            {(
              [
                ['left', 'alignLeft', 'Align Left (Ctrl+L)'],
                ['center', 'alignCenter', 'Center (Ctrl+E)'],
                ['right', 'alignRight', 'Align Right (Ctrl+R)'],
                ['justify', 'justify', 'Justify (Ctrl+J)'],
              ] as Array<[Align, string, string]>
            ).map(([a, icon, title]) => (
              <RBtn key={a} title={title} on={fmt.align === a} onClick={() => run(alignAction(a))}>
                <Icon name={icon} />
              </RBtn>
            ))}
            <span className="wd-sep" />
            <RSplit
              title="Shading"
              arrowTitle="Shading colors"
              onClick={() => run(shadingAction(state, lastShade))}
              menu={(close) => (
                <ColorPalette
                  value={fmt.cellSelection ? fmt.cell?.background : fmt.para.shading}
                  none="No Color"
                  onPick={(c) => {
                    close()
                    setLastShade(c)
                    run(shadingAction(state, c))
                  }}
                />
              )}
            >
              <ColorGlyph color={lastShade}>
                <Icon name="bucket" size={14} />
              </ColorGlyph>
            </RSplit>
          </div>
        </div>
      </RGroup>

      <RGroup label="Editing">
        <div className="wd-rows">
          <RSplit
            title="Find (Ctrl+F)"
            arrowTitle="Find options"
            onClick={() => api.open({ kind: 'find', tab: 'find' })}
            menu={(close) => (
              <div className="wd-menu">
                <MenuItem
                  onClick={() => {
                    close()
                    api.open({ kind: 'find', tab: 'find' })
                  }}
                >
                  Find…
                </MenuItem>
                <MenuItem
                  onClick={() => {
                    close()
                    api.open({ kind: 'find', tab: 'find' })
                  }}
                >
                  Advanced Find…
                </MenuItem>
              </div>
            )}
          >
            <Icon name="find" />
            <span>Find</span>
          </RSplit>
          <RBtn title="Replace (Ctrl+H)" label="Replace" onClick={() => api.open({ kind: 'find', tab: 'replace' })}>
            <Icon name="replace" />
          </RBtn>
          <RDrop title="Select" icon="select" label="Select">
            {() => (
              <div className="wd-menu">
                <MenuItem disabled title={NOT_ALLOWED}>
                  Select All (Ctrl+A) — {NOT_ALLOWED}
                </MenuItem>
                <MenuItem disabled>Select Objects</MenuItem>
                <MenuItem disabled>Select Text with Similar Formatting</MenuItem>
              </div>
            )}
          </RDrop>
        </div>
      </RGroup>
    </>
  )
}

// ------------------------------------------------------------------------------------------ INSERT

function PageThumb({ pos, align }: { pos: 'header' | 'footer'; align: 'left' | 'center' | 'right' }) {
  const style: CSSProperties = { [pos === 'header' ? 'top' : 'bottom']: 3, left: align === 'left' ? 5 : align === 'center' ? 20 : undefined, right: align === 'right' ? 5 : undefined, color: '#2b579a', fontWeight: 700 }
  return (
    <span className="wd-thumb" aria-hidden="true">
      <span style={style}>1</span>
    </span>
  )
}

function PageNumberGallery({ pos, onPick }: { pos: 'header' | 'footer'; onPick: (align: 'left' | 'center' | 'right') => void }) {
  return (
    <div>
      <MenuHead>Simple</MenuHead>
      <div className="wd-gallery">
        {(['left', 'center', 'right'] as const).map((a, i) => (
          <button key={a} type="button" title={`Plain Number ${i + 1} (${a})`} onClick={() => onPick(a)}>
            <PageThumb pos={pos} align={a} />
            Plain Number {i + 1}
          </button>
        ))}
      </div>
    </div>
  )
}

function InsertTab({ api }: { api: RibbonApi }) {
  const { settings, run } = api
  const hfMenu = (which: 'header' | 'footer') => (close: () => void) => (
    <div className="wd-menu">
      <MenuHead>Built-in</MenuHead>
      <MenuItem
        onClick={() => {
          close()
          api.open({ kind: which })
        }}
      >
        Blank — type {which} text
      </MenuItem>
      <MenuSep />
      <MenuItem
        onClick={() => {
          close()
          api.open({ kind: which })
        }}
      >
        Edit {which === 'header' ? 'Header' : 'Footer'}
      </MenuItem>
      <MenuItem
        disabled={!settings[which].text}
        onClick={() => {
          close()
          run(headerFooterAction(which, '', 'left'))
        }}
      >
        Remove {which === 'header' ? 'Header' : 'Footer'}
      </MenuItem>
    </div>
  )
  return (
    <>
      <RGroup label="Pages">
        <RBig icon="generic" label="Cover Page" title={NOT_NEEDED} disabled />
        <RBig icon="onePage" label="Blank Page" title={NOT_NEEDED} disabled />
        <RBig icon="printLayout" label="Page Break" title={NOT_NEEDED} disabled />
      </RGroup>
      <RGroup label="Tables">
        <RBig icon="table" label="Table" title={NOT_NEEDED} disabled />
      </RGroup>
      <RGroup label="Illustrations">
        <RBig icon="generic" label="Pictures" title={NOT_NEEDED} disabled />
        <RBig icon="generic" label="Shapes" title={NOT_NEEDED} disabled />
      </RGroup>
      <RGroup label="Header & Footer">
        <RDrop big icon="header" label="Header" title="Header">
          {hfMenu('header')}
        </RDrop>
        <RDrop big icon="footer" label="Footer" title="Footer">
          {hfMenu('footer')}
        </RDrop>
        <RDrop big icon="pageNumber" label="Page Number" title="Page Number">
          {(close) => (
            <div className="wd-menu">
              <SubMenu label="Top of Page">
                <PageNumberGallery
                  pos="header"
                  onPick={(align) => {
                    close()
                    run(pageNumberAction({ position: 'header', align }))
                  }}
                />
              </SubMenu>
              <SubMenu label="Bottom of Page">
                <PageNumberGallery
                  pos="footer"
                  onPick={(align) => {
                    close()
                    run(pageNumberAction({ position: 'footer', align }))
                  }}
                />
              </SubMenu>
              <MenuItem disabled>Page Margins</MenuItem>
              <MenuItem disabled>Current Position</MenuItem>
              <MenuSep />
              <MenuItem
                disabled={!settings.pageNumber}
                onClick={() => {
                  close()
                  run(pageNumberAction(null))
                }}
              >
                Remove Page Numbers
              </MenuItem>
            </div>
          )}
        </RDrop>
      </RGroup>
      <RGroup label="Text">
        <RBig icon="generic" label="Text Box" title={NOT_NEEDED} disabled />
        <RBig icon="generic" label="WordArt" title={NOT_NEEDED} disabled />
      </RGroup>
      <RGroup label="Symbols">
        <RBig icon="generic" label="Symbol" title={NOT_NEEDED} disabled />
      </RGroup>
    </>
  )
}

// ------------------------------------------------------------------------------------------ DESIGN

function DesignTab({ api }: { api: RibbonApi }) {
  const { settings, run } = api
  return (
    <>
      <RGroup label="Document Formatting">
        <RBig icon="generic" label="Themes" title={NOT_NEEDED} disabled />
        <div className="wd-rows">
          <RBtn title={NOT_NEEDED} disabled label="Colors">
            <Icon name="pageColor" />
          </RBtn>
          <RBtn title={NOT_NEEDED} disabled label="Fonts">
            <Glyph>A</Glyph>
          </RBtn>
          <RBtn title={NOT_NEEDED} disabled label="Paragraph Spacing">
            <Icon name="lineSpacing" />
          </RBtn>
        </div>
      </RGroup>
      <RGroup label="Page Background">
        <RBig icon="watermark" label="Watermark" title={NOT_NEEDED} disabled />
        <RDrop big icon="pageColor" label="Page Color" title="Page Color">
          {(close) => (
            <ColorPalette
              value={settings.page.color}
              none="No Color"
              onPick={(c) => {
                close()
                run(pageColorAction(c))
              }}
            />
          )}
        </RDrop>
        <RBig icon="pageBorders" label="Page Borders" title="Borders and Shading (Page Border)" onClick={() => api.open({ kind: 'pageBorders' })} />
      </RGroup>
    </>
  )
}

// ------------------------------------------------------------------------------------------ PAGE LAYOUT

const MARGIN_PRESETS: Array<{ name: string; top: number; bottom: number; left: number; right: number }> = [
  { name: 'Normal', top: 72, bottom: 72, left: 72, right: 72 },
  { name: 'Narrow', top: 36, bottom: 36, left: 36, right: 36 },
  { name: 'Moderate', top: 72, bottom: 72, left: 54, right: 54 },
  { name: 'Wide', top: 72, bottom: 72, left: 144, right: 144 },
]

function cm(pt: number) {
  return `${formatNumber(ptToCm(pt))} cm`
}

function LayoutTab({ api }: { api: RibbonApi }) {
  const { settings, run, fmt } = api
  const m = settings.page.margins
  return (
    <>
      <RGroup label="Page Setup" onLaunch={() => api.open({ kind: 'pageSetup', tab: 'margins' })} launchTitle="Page Setup">
        <RDrop big icon="margins" label="Margins" title="Margins">
          {(close) => (
            <div className="wd-menu">
              {MARGIN_PRESETS.map((p) => {
                const on = Math.abs(p.top - m.top) < 0.6 && Math.abs(p.bottom - m.bottom) < 0.6 && Math.abs(p.left - m.left) < 0.6 && Math.abs(p.right - m.right) < 0.6
                return (
                  <MenuItem
                    key={p.name}
                    checked={on}
                    icon={<Icon name="margins" />}
                    onClick={() => {
                      close()
                      run(marginsAction(p, p.name.toLowerCase()))
                    }}
                  >
                    <span>
                      <b>{p.name}</b>
                      <br />
                      <span style={{ fontSize: 11, color: '#555' }}>
                        Top: {cm(p.top)} Bottom: {cm(p.bottom)}
                        <br />
                        Left: {cm(p.left)} Right: {cm(p.right)}
                      </span>
                    </span>
                  </MenuItem>
                )
              })}
              <MenuSep />
              <MenuItem
                onClick={() => {
                  close()
                  api.open({ kind: 'pageSetup', tab: 'margins' })
                }}
              >
                Custom Margins…
              </MenuItem>
            </div>
          )}
        </RDrop>
        <RDrop big icon="orientation" label="Orientation" title="Orientation">
          {(close) => (
            <div className="wd-menu">
              {(['portrait', 'landscape'] as const).map((o) => (
                <MenuItem
                  key={o}
                  checked={settings.page.orientation === o}
                  onClick={() => {
                    close()
                    if (settings.page.orientation !== o) run(orientationAction(o))
                  }}
                >
                  {o === 'portrait' ? 'Portrait' : 'Landscape'}
                </MenuItem>
              ))}
            </div>
          )}
        </RDrop>
        <RDrop big icon="size" label="Size" title="Size">
          {(close) => (
            <div className="wd-menu">
              {Object.entries(PAGE_SIZES).map(([k, s]) => (
                <MenuItem
                  key={k}
                  checked={settings.page.size === k}
                  onClick={() => {
                    close()
                    if (settings.page.size !== k) run(pageSizeAction(k))
                  }}
                >
                  <span>
                    <b>{k}</b>
                    <br />
                    <span style={{ fontSize: 11, color: '#555' }}>{s.label}</span>
                  </span>
                </MenuItem>
              ))}
              <MenuSep />
              <MenuItem
                onClick={() => {
                  close()
                  api.open({ kind: 'pageSetup', tab: 'paper' })
                }}
              >
                More Paper Sizes…
              </MenuItem>
            </div>
          )}
        </RDrop>
        <RBig icon="columns" label="Columns" title={NOT_NEEDED} disabled />
      </RGroup>
      <RGroup label="Paragraph" onLaunch={() => api.open({ kind: 'paragraph' })} launchTitle="Paragraph Settings">
        <div className="wd-rows" style={{ marginTop: 2 }}>
          <div style={{ color: '#444', fontWeight: 600, fontSize: 11 }}>Indent</div>
          <div className="wd-row">
            <span className="wd-field-label">Left:</span>
            <UnitSpin label="Indent Left" unit="cm" step={0.1} min={-10} max={50} value={ptToCm(fmt.para.indentLeft)} onCommit={(n) => run(paragraphAction('indentLeft', cmToPt(n)))} />
          </div>
          <div className="wd-row">
            <span className="wd-field-label">Right:</span>
            <UnitSpin label="Indent Right" unit="cm" step={0.1} min={-10} max={50} value={ptToCm(fmt.para.indentRight)} onCommit={(n) => run(paragraphAction('indentRight', cmToPt(n)))} />
          </div>
        </div>
        <span className="wd-sep" style={{ height: 60, marginTop: 4 }} />
        <div className="wd-rows" style={{ marginTop: 2 }}>
          <div style={{ color: '#444', fontWeight: 600, fontSize: 11 }}>Spacing</div>
          <div className="wd-row">
            <span className="wd-field-label">Before:</span>
            <UnitSpin label="Spacing Before" unit="pt" step={6} min={0} max={1584} value={fmt.para.spaceBefore} onCommit={(n) => run(paragraphAction('spaceBefore', n))} />
          </div>
          <div className="wd-row">
            <span className="wd-field-label">After:</span>
            <UnitSpin label="Spacing After" unit="pt" step={6} min={0} max={1584} value={fmt.para.spaceAfter} onCommit={(n) => run(paragraphAction('spaceAfter', n))} />
          </div>
        </div>
      </RGroup>
      <RGroup label="Arrange">
        <RBig icon="generic" label="Position" title={NOT_NEEDED} disabled />
        <RBig icon="generic" label="Wrap Text" title={NOT_NEEDED} disabled />
      </RGroup>
    </>
  )
}

// ------------------------------------------------------------------------------------------ REVIEW / VIEW

function ReviewTab({ api }: { api: RibbonApi }) {
  return (
    <>
      <RGroup label="Proofing">
        <RBig icon="spelling" label="Spelling & Grammar" title={NOT_NEEDED} disabled />
        <RBig icon="wordCount" label="Word Count" title="Word Count" onClick={() => api.open({ kind: 'wordCount' })} />
      </RGroup>
      <RGroup label="Language">
        <RBig icon="language" label="Language" title={NOT_NEEDED} disabled />
      </RGroup>
      <RGroup label="Tracking">
        <RBig icon="generic" label="Track Changes" title={NOT_NEEDED} disabled />
      </RGroup>
    </>
  )
}

function ViewTab({ api }: { api: RibbonApi }) {
  return (
    <>
      <RGroup label="Views">
        <RBig icon="generic" label="Read Mode" title={NOT_NEEDED} disabled />
        <RBig icon="printLayout" label="Print Layout" title="Print Layout" on />
        <RBig icon="generic" label="Web Layout" title={NOT_NEEDED} disabled />
      </RGroup>
      <RGroup label="Show">
        <div className="wd-rows" style={{ marginTop: 4 }}>
          <label className="wd-check">
            <input type="checkbox" disabled /> Ruler
          </label>
          <label className="wd-check">
            <input type="checkbox" checked={api.gridlines} onChange={(e) => api.setGridlines(e.target.checked)} /> Gridlines
          </label>
        </div>
      </RGroup>
      <RGroup label="Zoom">
        <RDrop big icon="zoom" label="Zoom" title="Zoom">
          {(close) => (
            <div className="wd-menu">
              {[200, 150, 100, 75, 50].map((z) => (
                <MenuItem
                  key={z}
                  checked={Math.round(api.zoom * 100) === z}
                  onClick={() => {
                    close()
                    api.setZoom(z / 100)
                  }}
                >
                  {z}%
                </MenuItem>
              ))}
            </div>
          )}
        </RDrop>
        <RBig icon="find" label="100%" title="Zoom to 100%" onClick={() => api.setZoom(1)} />
        <RBig icon="onePage" label="One Page" title="One Page" onClick={() => api.fitZoom('page')} />
        <RBig icon="pageWidth" label="Page Width" title="Page Width" onClick={() => api.fitZoom('width')} />
      </RGroup>
    </>
  )
}

// ------------------------------------------------------------------------------------------ TABLE TOOLS

const TABLE_LINE_STYLES: Array<{ v: TableBorderStyle; label: string; css: string }> = [
  { v: 'single', label: 'Single line', css: '1px solid #262626' },
  { v: 'double', label: 'Double line', css: '3px double #262626' },
  { v: 'dotted', label: 'Dotted line', css: '2px dotted #262626' },
  { v: 'dashed', label: 'Dashed line', css: '1px dashed #262626' },
  { v: 'thick', label: 'Thick line', css: '3px solid #262626' },
  { v: 'none', label: 'No Border', css: '1px dashed transparent' },
]

const BORDER_SCOPES: Array<{ v: BorderScope; label: string; icon: string }> = [
  { v: 'all', label: 'All Borders', icon: 'bordersAll' },
  { v: 'outside', label: 'Outside Borders', icon: 'bordersOutside' },
  { v: 'inside', label: 'Inside Borders', icon: 'bordersInside' },
  { v: 'none', label: 'No Border', icon: 'bordersNone' },
]

function TableDesignTab({ api }: { api: RibbonApi }) {
  const { fmt, run } = api
  const t = fmt.table
  return (
    <>
      <RGroup label="Table Style Options">
        <div className="wd-rows" style={{ marginTop: 4 }}>
          {['Header Row', 'Total Row', 'Banded Rows'].map((l) => (
            <label key={l} className="wd-check" title={NOT_NEEDED}>
              <input type="checkbox" disabled /> {l}
            </label>
          ))}
        </div>
      </RGroup>
      <RGroup label="Table Styles">
        <RDrop big icon="bucket" label="Shading" title="Shading (selected cells)">
          {(close) => (
            <ColorPalette
              value={fmt.cell?.background}
              none="No Color"
              onPick={(c) => {
                close()
                run(cellShadingAction(c))
              }}
            />
          )}
        </RDrop>
      </RGroup>
      <RGroup label="Borders">
        <div className="wd-rows" style={{ marginTop: 2 }}>
          <RDrop
            title="Line Style"
            content={
              <span style={{ display: 'inline-flex', alignItems: 'center', width: 96 }}>
                <span style={{ flex: 1, borderTop: TABLE_LINE_STYLES.find((s) => s.v === t?.borderStyle)?.css ?? '1px solid #262626' }} />
              </span>
            }
          >
            {(close) => (
              <div className="wd-menu">
                {TABLE_LINE_STYLES.map((s) => (
                  <MenuItem
                    key={s.v}
                    title={s.label}
                    checked={t?.borderStyle === s.v}
                    onClick={() => {
                      close()
                      run(tableBorderStyleAction(s.v))
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ display: 'inline-block', width: 90, borderTop: s.css }} />
                      <span style={{ fontSize: 11, color: '#555' }}>{s.label}</span>
                    </span>
                  </MenuItem>
                ))}
              </div>
            )}
          </RDrop>
          <RBtn title={NOT_NEEDED} disabled label="½ pt">
            <span style={{ display: 'inline-block', width: 40, borderTop: '1px solid #262626' }} />
          </RBtn>
          <RDrop title="Pen Color" label="Pen Color" content={<ColorGlyph color={t?.borderColor ?? '#000000'}>
                <Icon name="pen" size={14} />
              </ColorGlyph>}>
            {(close) => (
              <ColorPalette
                value={t?.borderColor}
                none="Automatic"
                onPick={(c) => {
                  close()
                  run(tableBorderColorAction(c ?? '#000000'))
                }}
              />
            )}
          </RDrop>
        </div>
        <RDrop big icon="borders" label="Borders" title="Borders">
          {(close) => (
            <div className="wd-menu">
              {BORDER_SCOPES.map((s) => (
                <MenuItem
                  key={s.v}
                  icon={<Icon name={s.icon} />}
                  checked={t?.borderScope === s.v && t?.borderStyle !== 'none'}
                  onClick={() => {
                    close()
                    run(tableBorderScopeAction(s.v))
                  }}
                >
                  {s.label}
                </MenuItem>
              ))}
              <MenuSep />
              <MenuItem
                onClick={() => {
                  close()
                  api.open({ kind: 'tableProps' })
                }}
              >
                Table Properties…
              </MenuItem>
            </div>
          )}
        </RDrop>
      </RGroup>
    </>
  )
}

const CELL_ALIGN: Array<[VAlign, 'left' | 'center' | 'right', string]> = [
  ['top', 'left', 'Align Top Left'],
  ['top', 'center', 'Align Top Center'],
  ['top', 'right', 'Align Top Right'],
  ['center', 'left', 'Align Center Left'],
  ['center', 'center', 'Align Center'],
  ['center', 'right', 'Align Center Right'],
  ['bottom', 'left', 'Align Bottom Left'],
  ['bottom', 'center', 'Align Bottom Center'],
  ['bottom', 'right', 'Align Bottom Right'],
]

function CellAlignIcon({ v, h }: { v: VAlign; h: 'left' | 'center' | 'right' }) {
  const y = v === 'top' ? 3 : v === 'center' ? 6.5 : 10
  const x1 = h === 'left' ? 3 : h === 'center' ? 5 : 7
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <rect x="1.5" y="1.5" width="13" height="13" fill="#fff" stroke="#9a9a9a" />
      <path d={`M${x1} ${y}h6M${x1} ${y + 2.5}h6`} stroke="#2b579a" strokeWidth="1.2" />
    </svg>
  )
}

function TableLayoutTab({ api }: { api: RibbonApi }) {
  const { fmt, run } = api
  return (
    <>
      <RGroup label="Table">
        <div className="wd-rows">
          <RDrop title="Select" icon="select" label="Select">
            {(close) => (
              <div className="wd-menu">
                {(
                  [
                    ['cell', 'Select Cell'],
                    ['column', 'Select Column'],
                    ['row', 'Select Row'],
                    ['table', 'Select Table'],
                  ] as const
                ).map(([k, l]) => (
                  <MenuItem
                    key={k}
                    onClick={() => {
                      close()
                      api.selectTable(k)
                    }}
                  >
                    {l}
                  </MenuItem>
                ))}
              </div>
            )}
          </RDrop>
          <RBtn title="View Gridlines" on={api.gridlines} label="View Gridlines" onClick={() => api.setGridlines(!api.gridlines)}>
            <Icon name="gridlines" />
          </RBtn>
          <RBtn title="Table Properties" label="Properties" onClick={() => api.open({ kind: 'tableProps' })}>
            <Icon name="properties" />
          </RBtn>
        </div>
      </RGroup>
      <RGroup label="Rows & Columns">
        <RBig icon="generic" label="Delete" title={`${NOT_NEEDED} (the table structure must not change)`} disabled />
        <RBig icon="table" label="Insert Above" title={`${NOT_NEEDED} (the table structure must not change)`} disabled />
        <RBig icon="table" label="Insert Below" title={`${NOT_NEEDED} (the table structure must not change)`} disabled />
      </RGroup>
      <RGroup label="Merge">
        <RBig icon="generic" label="Merge Cells" title={NOT_NEEDED} disabled />
      </RGroup>
      <RGroup label="Alignment">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 24px)', gap: 1, marginTop: 2 }}>
          {CELL_ALIGN.map(([v, h, title]) => (
            <RBtn key={title} title={title} on={fmt.cell?.vAlign === v && fmt.align === h} onClick={() => run(cellAlignmentAction(v, h))}>
              <CellAlignIcon v={v} h={h} />
            </RBtn>
          ))}
        </div>
        <div className="wd-rows" style={{ marginLeft: 4 }}>
          <span style={{ fontSize: 11, color: '#444' }}>Cell vertical:</span>
          {(['top', 'center', 'bottom'] as const).map((v) => (
            <RBtn
              key={v}
              title={`Cell vertical alignment: ${v}`}
              on={fmt.cell?.vAlign === v}
              label={v === 'top' ? 'Top' : v === 'center' ? 'Center' : 'Bottom'}
              onClick={() => run(cellVAlignAction(v))}
            >
              <Icon name={v === 'top' ? 'vTop' : v === 'center' ? 'vCenter' : 'vBottom'} />
            </RBtn>
          ))}
        </div>
      </RGroup>
    </>
  )
}
