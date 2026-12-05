/** Ribbon of the Excel simulator (HOME, INSERT, PAGE LAYOUT, FORMULAS, VIEW; DATA/REVIEW are inert). */
import { useState, type ReactNode } from 'react'
import type { CellStyle, SheetState } from '../efficiency/contract.ts'
import type { CellValue } from '../../engines/formula/index.ts'
import { cx } from '../../ui/primitives.tsx'
import { FONT_FAMILIES, FUNCTION_INFO, NUMBER_FORMATS, PAPER_SIZES, type Command, type RibbonTab } from './actions.ts'
import { BORDER_PRESETS, FONT_SIZES, MARGIN_PRESETS, type BorderPreset } from './commands.ts'
import {
  IconAlignCenter,
  IconAlignLeft,
  IconAlignRight,
  IconBold,
  IconBook,
  IconBorder,
  IconBrush,
  IconChart,
  IconColWidth,
  IconComma,
  IconCopy,
  IconCut,
  IconDecimal,
  IconDoubleUnderline,
  IconEraser,
  IconFillColor,
  IconFillDown,
  IconFontColor,
  IconFreeze,
  IconFx,
  IconGridCells,
  IconGrow,
  IconIndent,
  IconItalic,
  IconMerge,
  IconNormalView,
  IconPage,
  IconPaste,
  IconPercent,
  IconPicture,
  IconRename,
  IconRowHeight,
  IconRupee,
  IconShowFormulas,
  IconSigma,
  IconSort,
  IconStar,
  IconSymbol,
  IconTable,
  IconTextBox,
  IconThemes,
  IconUnderline,
  IconVAlign,
  IconWrap,
  IconZoom,
} from './icons.tsx'
import { BigButton, ColorPalette, DropButton, MenuHeading, MenuItem, MenuSeparator, RibbonGroup, SmallButton } from './parts.tsx'
import { fontStack, formatCellValue } from './model.ts'

export interface RibbonProps {
  tab: RibbonTab
  onTab: (t: RibbonTab) => void
  onFile: () => void
  style: CellStyle
  sheet: SheetState
  activeValue: CellValue
  disabled: boolean
  run: (cmd: Command) => void
  fillColor: string
  fontColor: string
  borderPreset: BorderPreset
  showFormulas: boolean
  showFormulaBar: boolean
  showHeadings: boolean
}

const NOT_ALLOWED = 'Not allowed in the exam'
const NOT_NEEDED = 'Not needed in this test'

const TABS: Array<{ id: RibbonTab; label: string }> = [
  { id: 'home', label: 'HOME' },
  { id: 'insert', label: 'INSERT' },
  { id: 'pageLayout', label: 'PAGE LAYOUT' },
  { id: 'formulas', label: 'FORMULAS' },
  { id: 'data', label: 'DATA' },
  { id: 'review', label: 'REVIEW' },
  { id: 'view', label: 'VIEW' },
]

function Col({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-0.5">{children}</div>
}

function Row({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('flex items-center gap-0.5', className)}>{children}</div>
}

function Sep() {
  return <span className="mx-0.5 h-4 w-px bg-[#dadada]" />
}

function RibbonCheck({ label, checked, onChange, disabled, title }: { label: string; checked: boolean; onChange?: (v: boolean) => void; disabled?: boolean; title?: string }) {
  return (
    <label title={title} className={cx('flex h-[22px] items-center gap-1.5 px-1 text-[12px] whitespace-nowrap', disabled ? 'text-[#a0a0a0]' : 'text-[#262626] hover:bg-[#e3f1e8]')}>
      <input type="checkbox" checked={checked} disabled={disabled} onMouseDown={(e) => e.preventDefault()} onChange={(e) => onChange?.(e.target.checked)} className="accent-[#217346]" />
      {label}
    </label>
  )
}

function FontSizeBox({ value, disabled, run }: { value: number; disabled: boolean; run: (cmd: Command) => void }) {
  const [text, setText] = useState<string | null>(null)
  const apply = () => {
    const n = Number(text)
    if (text !== null && Number.isFinite(n) && n >= 1 && n <= 409) run({ type: 'fontSize', value: Math.round(n * 2) / 2 })
    setText(null)
  }
  return (
    <span className="inline-flex h-[22px] items-center border border-[#c6c6c6] bg-white">
      <input
        aria-label="Font Size"
        title="Font Size"
        disabled={disabled}
        className="h-full w-9 px-1 text-[12px] outline-none"
        value={text ?? String(value)}
        onChange={(e) => setText(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={() => setText(null)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            apply()
          } else if (e.key === 'Escape') setText(null)
        }}
      />
      <DropButton
        title="Font Size list"
        ariaLabel="Font Size list"
        disabled={disabled}
        className="!h-[20px] !px-0"
        menuClassName="!min-w-[56px] max-h-[260px] overflow-auto"
        menu={(close) =>
          FONT_SIZES.map((n) => (
            <MenuItem
              key={n}
              label={String(n)}
              checked={n === value}
              onClick={() => {
                close()
                run({ type: 'fontSize', value: n })
              }}
            />
          ))
        }
      />
    </span>
  )
}

function numFmtLabel(numFmt: string | undefined): string {
  const f = numFmt ?? 'General'
  if (f === 'General') return 'General'
  if (f === '@') return 'Text'
  if (f.endsWith('%')) return 'Percentage'
  if (f.startsWith('₹') || f.startsWith('$')) return 'Currency'
  if (/^(#,##0|0)(\.0+)?$/.test(f)) return 'Number'
  return 'Custom'
}

export function Ribbon(props: RibbonProps) {
  const { tab, style, disabled, run } = props
  const s = style
  const hAlign = s.hAlign ?? 'general'
  const vAlign = s.vAlign ?? 'bottom'
  const page = props.sheet.page

  const home = (
    <>
      <RibbonGroup label="Clipboard">
        <BigButton icon={<IconPaste />} label="Paste" caret disabled title={`Paste — ${NOT_ALLOWED}`} />
        <Col>
          <SmallButton icon={<IconCut />} label="Cut" disabled title={`Cut — ${NOT_ALLOWED}`} />
          <SmallButton icon={<IconCopy />} label="Copy" disabled title={`Copy — ${NOT_ALLOWED}`} />
          <SmallButton icon={<IconBrush />} label="Format Painter" disabled title={`Format Painter — ${NOT_NEEDED}`} />
        </Col>
      </RibbonGroup>

      <RibbonGroup label="Font" onLauncher={() => run({ type: 'dialog', dialog: { kind: 'formatCells', tab: 'font' } })} launcherTitle="Format Cells: Font" disabled={disabled}>
        <Col>
          <Row>
            <DropButton
              title="Font"
              ariaLabel="Font"
              disabled={disabled}
              label={<span className="inline-block w-[104px] truncate text-left">{s.fontFamily ?? 'Calibri'}</span>}
              className="border !border-[#c6c6c6] bg-white"
              menu={(close) =>
                FONT_FAMILIES.map((f) => (
                  <MenuItem
                    key={f}
                    label={<span style={{ fontFamily: fontStack(f), fontSize: 14 }}>{f}</span>}
                    checked={(s.fontFamily ?? 'Calibri') === f}
                    onClick={() => {
                      close()
                      run({ type: 'fontFamily', value: f })
                    }}
                  />
                ))
              }
            />
            <FontSizeBox value={s.fontSize ?? 11} disabled={disabled} run={run} />
            <SmallButton icon={<IconGrow />} title="Increase Font Size" ariaLabel="Increase Font Size" disabled={disabled} onClick={() => run({ type: 'growFont', dir: 1 })} />
            <SmallButton icon={<IconGrow down />} title="Decrease Font Size" ariaLabel="Decrease Font Size" disabled={disabled} onClick={() => run({ type: 'growFont', dir: -1 })} />
          </Row>
          <Row>
            <SmallButton icon={<IconBold />} title="Bold (Ctrl+B)" ariaLabel="Bold" active={Boolean(s.bold)} disabled={disabled} onClick={() => run({ type: 'toggle', prop: 'bold' })} />
            <SmallButton icon={<IconItalic />} title="Italic (Ctrl+I)" ariaLabel="Italic" active={Boolean(s.italic)} disabled={disabled} onClick={() => run({ type: 'toggle', prop: 'italic' })} />
            <DropButton
              title="Underline (Ctrl+U)"
              ariaLabel="Underline"
              disabled={disabled}
              icon={s.underline === 'double' ? <IconDoubleUnderline /> : <IconUnderline />}
              onMain={() => run({ type: 'underline', kind: s.underline === 'double' ? 'double' : 'single' })}
              menu={(close) => (
                <>
                  <MenuItem icon={<IconUnderline />} label="Underline" checked={s.underline === 'single'} onClick={() => (close(), run({ type: 'underline', kind: 'single' }))} />
                  <MenuItem icon={<IconDoubleUnderline />} label="Double Underline" checked={s.underline === 'double'} onClick={() => (close(), run({ type: 'underline', kind: 'double' }))} />
                </>
              )}
            />
            <Sep />
            <DropButton
              title={BORDER_PRESETS[props.borderPreset].label}
              ariaLabel="Borders"
              disabled={disabled}
              icon={<IconBorder preset={props.borderPreset} />}
              onMain={() => run({ type: 'border', preset: props.borderPreset })}
              menuClassName="min-w-[230px]"
              menu={(close) => (
                <>
                  <MenuHeading>Borders</MenuHeading>
                  {(Object.keys(BORDER_PRESETS) as BorderPreset[]).map((p, i) => (
                    <div key={p}>
                      {(i === 4 || i === 8) && <MenuSeparator />}
                      <MenuItem icon={<IconBorder preset={p} />} label={BORDER_PRESETS[p].label} onClick={() => (close(), run({ type: 'border', preset: p }))} />
                    </div>
                  ))}
                  <MenuSeparator />
                  <MenuItem label="More Borders…" onClick={() => (close(), run({ type: 'dialog', dialog: { kind: 'formatCells', tab: 'border' } }))} />
                </>
              )}
            />
            <Sep />
            <DropButton
              title="Fill Color"
              ariaLabel="Fill Color"
              disabled={disabled}
              icon={<IconFillColor color={props.fillColor} />}
              onMain={() => run({ type: 'fill', value: props.fillColor })}
              menu={(close) => <ColorPalette autoLabel="No Fill" onPick={(hex) => (close(), run({ type: 'fill', value: hex }))} />}
            />
            <DropButton
              title="Font Color"
              ariaLabel="Font Color"
              disabled={disabled}
              icon={<IconFontColor color={props.fontColor} />}
              onMain={() => run({ type: 'fontColor', value: props.fontColor })}
              menu={(close) => <ColorPalette autoLabel="Automatic" onPick={(hex) => (close(), run({ type: 'fontColor', value: hex }))} />}
            />
          </Row>
        </Col>
      </RibbonGroup>

      <RibbonGroup label="Alignment" onLauncher={() => run({ type: 'dialog', dialog: { kind: 'formatCells', tab: 'alignment' } })} launcherTitle="Format Cells: Alignment" disabled={disabled}>
        <Col>
          <Row>
            <SmallButton icon={<IconVAlign pos="top" />} title="Top Align" ariaLabel="Top Align" active={vAlign === 'top'} disabled={disabled} onClick={() => run({ type: 'vAlign', value: 'top' })} />
            <SmallButton icon={<IconVAlign pos="center" />} title="Middle Align" ariaLabel="Middle Align" active={vAlign === 'center'} disabled={disabled} onClick={() => run({ type: 'vAlign', value: 'center' })} />
            <SmallButton icon={<IconVAlign pos="bottom" />} title="Bottom Align" ariaLabel="Bottom Align" active={vAlign === 'bottom'} disabled={disabled} onClick={() => run({ type: 'vAlign', value: 'bottom' })} />
            <Sep />
            <SmallButton icon={<IconWrap />} label="Wrap Text" title="Wrap Text" active={Boolean(s.wrap)} disabled={disabled} onClick={() => run({ type: 'wrap' })} />
          </Row>
          <Row>
            <SmallButton icon={<IconAlignLeft />} title="Align Left" ariaLabel="Align Left" active={hAlign === 'left'} disabled={disabled} onClick={() => run({ type: 'hAlign', value: 'left' })} />
            <SmallButton icon={<IconAlignCenter />} title="Center" ariaLabel="Center" active={hAlign === 'center'} disabled={disabled} onClick={() => run({ type: 'hAlign', value: 'center' })} />
            <SmallButton icon={<IconAlignRight />} title="Align Right" ariaLabel="Align Right" active={hAlign === 'right'} disabled={disabled} onClick={() => run({ type: 'hAlign', value: 'right' })} />
            <Sep />
            <SmallButton icon={<IconIndent dir={-1} />} title="Decrease Indent" ariaLabel="Decrease Indent" disabled={disabled} onClick={() => run({ type: 'indent', dir: -1 })} />
            <SmallButton icon={<IconIndent dir={1} />} title="Increase Indent" ariaLabel="Increase Indent" disabled={disabled} onClick={() => run({ type: 'indent', dir: 1 })} />
            <Sep />
            <SmallButton icon={<IconMerge />} label="Merge & Center" caret disabled title={`Merge & Center — ${NOT_NEEDED}`} />
          </Row>
        </Col>
      </RibbonGroup>

      <RibbonGroup label="Number" onLauncher={() => run({ type: 'dialog', dialog: { kind: 'formatCells', tab: 'number' } })} launcherTitle="Format Cells: Number" disabled={disabled}>
        <Col>
          <Row>
            <DropButton
              title="Number Format"
              ariaLabel="Number Format"
              disabled={disabled}
              label={<span className="inline-block w-[96px] truncate text-left">{numFmtLabel(s.numFmt)}</span>}
              className="border !border-[#c6c6c6] bg-white"
              menuClassName="min-w-[230px]"
              menu={(close) => (
                <>
                  {NUMBER_FORMATS.map((f) => (
                    <MenuItem
                      key={f.value}
                      label={
                        <span className="flex flex-col leading-tight">
                          <span>{f.label}</span>
                          <span className="text-[11px] text-[#777]">{props.activeValue === null ? f.hint : formatCellValue(props.activeValue, f.value)}</span>
                        </span>
                      }
                      checked={(s.numFmt ?? 'General') === f.value}
                      onClick={() => (close(), run({ type: 'numFmt', value: f.value }))}
                    />
                  ))}
                  <MenuSeparator />
                  <MenuItem label="More Number Formats…" onClick={() => (close(), run({ type: 'dialog', dialog: { kind: 'formatCells', tab: 'number' } }))} />
                </>
              )}
            />
          </Row>
          <Row>
            <SmallButton icon={<IconRupee />} title="Currency Format (₹)" ariaLabel="Currency Format" disabled={disabled} onClick={() => run({ type: 'numFmt', value: '₹#,##0.00' })} />
            <SmallButton icon={<IconPercent />} title="Percent Style" ariaLabel="Percent Style" disabled={disabled} onClick={() => run({ type: 'numFmt', value: '0%' })} />
            <SmallButton icon={<IconComma />} title="Comma Style" ariaLabel="Comma Style" disabled={disabled} onClick={() => run({ type: 'numFmt', value: '#,##0.00' })} />
            <Sep />
            <SmallButton icon={<IconDecimal dir={1} />} title="Increase Decimal" ariaLabel="Increase Decimal" disabled={disabled} onClick={() => run({ type: 'decimals', dir: 1 })} />
            <SmallButton icon={<IconDecimal dir={-1} />} title="Decrease Decimal" ariaLabel="Decrease Decimal" disabled={disabled} onClick={() => run({ type: 'decimals', dir: -1 })} />
          </Row>
        </Col>
      </RibbonGroup>

      <RibbonGroup label="Cells">
        <BigButton icon={<IconGridCells accent="insert" />} label="Insert" caret disabled title={`Insert — ${NOT_NEEDED}`} />
        <BigButton icon={<IconGridCells accent="delete" />} label="Delete" caret disabled title={`Delete — ${NOT_NEEDED}`} />
        <DropButton
          big
          title="Format: row height, column width, rename sheet"
          ariaLabel="Format"
          disabled={disabled}
          icon={<IconGridCells accent="format" />}
          label="Format"
          menuClassName="min-w-[220px]"
          menu={(close) => (
            <>
              <MenuHeading>Cell Size</MenuHeading>
              <MenuItem icon={<IconRowHeight />} label="Row Height…" onClick={() => (close(), run({ type: 'dialog', dialog: { kind: 'rowHeight' } }))} />
              <MenuItem label="AutoFit Row Height" onClick={() => (close(), run({ type: 'autoFitRows' }))} />
              <MenuItem icon={<IconColWidth />} label="Column Width…" onClick={() => (close(), run({ type: 'dialog', dialog: { kind: 'colWidth' } }))} />
              <MenuItem label="AutoFit Column Width" onClick={() => (close(), run({ type: 'autoFitCols' }))} />
              <MenuHeading>Organize Sheets</MenuHeading>
              <MenuItem icon={<IconRename />} label="Rename Sheet" onClick={() => (close(), run({ type: 'renameSheet' }))} />
              <MenuHeading>Protection</MenuHeading>
              <MenuItem label="Format Cells…" hint="Ctrl+1" onClick={() => (close(), run({ type: 'dialog', dialog: { kind: 'formatCells', tab: 'number' } }))} />
            </>
          )}
        />
      </RibbonGroup>

      <RibbonGroup label="Editing">
        <Col>
          <DropButton
            title="AutoSum (Alt+=)"
            ariaLabel="AutoSum"
            disabled={disabled}
            icon={<IconSigma />}
            label="AutoSum"
            onMain={() => run({ type: 'autoSum', fn: 'SUM' })}
            menu={(close) => (
              <>
                <MenuItem label="Sum" onClick={() => (close(), run({ type: 'autoSum', fn: 'SUM' }))} />
                <MenuItem label="Average" onClick={() => (close(), run({ type: 'autoSum', fn: 'AVERAGE' }))} />
                <MenuItem label="Count Numbers" onClick={() => (close(), run({ type: 'autoSum', fn: 'COUNT' }))} />
                <MenuItem label="Max" onClick={() => (close(), run({ type: 'autoSum', fn: 'MAX' }))} />
                <MenuItem label="Min" onClick={() => (close(), run({ type: 'autoSum', fn: 'MIN' }))} />
                <MenuSeparator />
                <MenuItem label="More Functions…" onClick={() => (close(), run({ type: 'dialog', dialog: { kind: 'insertFunction' } }))} />
              </>
            )}
          />
          <DropButton
            title="Fill"
            ariaLabel="Fill"
            disabled={disabled}
            icon={<IconFillDown />}
            label="Fill"
            menu={(close) => (
              <>
                <MenuItem label="Down" hint="Ctrl+D" onClick={() => (close(), run({ type: 'fillDir', dir: 'down' }))} />
                <MenuItem label="Right" hint="Ctrl+R" onClick={() => (close(), run({ type: 'fillDir', dir: 'right' }))} />
              </>
            )}
          />
          <DropButton
            title="Clear"
            ariaLabel="Clear"
            disabled={disabled}
            icon={<IconEraser />}
            label="Clear"
            menu={(close) => (
              <>
                <MenuItem label="Clear All" onClick={() => (close(), run({ type: 'clear', what: 'all' }))} />
                <MenuItem label="Clear Formats" onClick={() => (close(), run({ type: 'clear', what: 'formats' }))} />
                <MenuItem label="Clear Contents" hint="Delete" onClick={() => (close(), run({ type: 'clear', what: 'contents' }))} />
              </>
            )}
          />
        </Col>
        <BigButton icon={<IconSort />} label="Sort & Filter" caret disabled title={`Sort & Filter — ${NOT_NEEDED}`} />
      </RibbonGroup>
    </>
  )

  const insert = (
    <>
      <RibbonGroup label="Tables">
        <BigButton icon={<IconTable />} label="Table" disabled title={NOT_NEEDED} />
      </RibbonGroup>
      <RibbonGroup label="Illustrations">
        <BigButton icon={<IconPicture />} label="Pictures" disabled title={NOT_NEEDED} />
      </RibbonGroup>
      <RibbonGroup label="Charts">
        <BigButton icon={<IconChart />} label="Charts" caret disabled title={NOT_NEEDED} />
      </RibbonGroup>
      <RibbonGroup label="Text">
        <BigButton icon={<IconTextBox />} label="Text Box" disabled title={NOT_NEEDED} />
        <BigButton icon={<IconPage kind="header" />} label={<>Header &amp; Footer</>} title="Header & Footer" disabled={disabled} onClick={() => run({ type: 'dialog', dialog: { kind: 'pageSetup', tab: 'headerFooter' } })} className="w-[64px]" />
      </RibbonGroup>
      <RibbonGroup label="Symbols">
        <BigButton icon={<IconSymbol />} label="Symbol" disabled title={NOT_NEEDED} />
      </RibbonGroup>
    </>
  )

  const pageLayout = (
    <>
      <RibbonGroup label="Themes">
        <BigButton icon={<IconThemes />} label="Themes" caret disabled title={NOT_NEEDED} />
      </RibbonGroup>
      <RibbonGroup label="Page Setup" onLauncher={() => run({ type: 'dialog', dialog: { kind: 'pageSetup', tab: 'page' } })} launcherTitle="Page Setup" disabled={disabled}>
        <DropButton
          big
          title="Margins"
          ariaLabel="Margins"
          disabled={disabled}
          icon={<IconPage kind="margins" />}
          label="Margins"
          menuClassName="min-w-[260px]"
          menu={(close) => (
            <>
              {(Object.keys(MARGIN_PRESETS) as Array<keyof typeof MARGIN_PRESETS>).map((k) => {
                const m = MARGIN_PRESETS[k].margins
                const cur = page.margins
                const on = m.top === cur.top && m.bottom === cur.bottom && m.left === cur.left && m.right === cur.right
                return (
                  <MenuItem
                    key={k}
                    checked={on}
                    label={
                      <span className="flex flex-col leading-tight">
                        <b className="font-semibold">{MARGIN_PRESETS[k].label}</b>
                        <span className="text-[11px] text-[#555]">
                          Top: {m.top}" Bottom: {m.bottom}" Left: {m.left}" Right: {m.right}"
                        </span>
                      </span>
                    }
                    onClick={() => (close(), run({ type: 'margins', preset: k }))}
                  />
                )
              })}
              <MenuSeparator />
              <MenuItem label="Custom Margins…" onClick={() => (close(), run({ type: 'dialog', dialog: { kind: 'pageSetup', tab: 'margins' } }))} />
            </>
          )}
        />
        <DropButton
          big
          title="Orientation"
          ariaLabel="Orientation"
          disabled={disabled}
          icon={<IconPage kind={page.orientation === 'landscape' ? 'landscape' : 'portrait'} />}
          label="Orientation"
          menu={(close) => (
            <>
              <MenuItem icon={<IconPage kind="portrait" size={20} />} label="Portrait" checked={page.orientation === 'portrait'} onClick={() => (close(), run({ type: 'orientation', value: 'portrait' }))} />
              <MenuItem icon={<IconPage kind="landscape" size={20} />} label="Landscape" checked={page.orientation === 'landscape'} onClick={() => (close(), run({ type: 'orientation', value: 'landscape' }))} />
            </>
          )}
        />
        <DropButton
          big
          title="Size"
          ariaLabel="Size"
          disabled={disabled}
          icon={<IconPage kind="size" />}
          label="Size"
          menu={(close) => (
            <>
              {PAPER_SIZES.map((p) => (
                <MenuItem key={p.value} label={p.label} hint={p.detail} checked={page.size === p.value} onClick={() => (close(), run({ type: 'paperSize', value: p.value }))} />
              ))}
              <MenuSeparator />
              <MenuItem label="More Paper Sizes…" onClick={() => (close(), run({ type: 'dialog', dialog: { kind: 'pageSetup', tab: 'page' } }))} />
            </>
          )}
        />
        <BigButton icon={<IconPage kind="area" />} label="Print Area" caret disabled title={NOT_NEEDED} />
        <BigButton icon={<IconPage kind="breaks" />} label="Breaks" caret disabled title={NOT_NEEDED} />
        <BigButton icon={<IconPage kind="background" />} label="Background" disabled title={NOT_NEEDED} />
        <BigButton icon={<IconPage kind="titles" />} label="Print Titles" disabled={disabled} title="Page Setup" onClick={() => run({ type: 'dialog', dialog: { kind: 'pageSetup', tab: 'page' } })} />
      </RibbonGroup>
      <RibbonGroup label="Sheet Options">
        <div className="grid grid-cols-2 gap-x-2">
          <span className="px-1 text-[12px] font-semibold text-[#444]">Gridlines</span>
          <span className="px-1 text-[12px] font-semibold text-[#444]">Headings</span>
          <RibbonCheck label="View" title="Gridlines: View" checked={props.sheet.showGridlines} disabled={disabled} onChange={(v) => run({ type: 'gridlines', value: v })} />
          <RibbonCheck label="View" title="Headings: View" checked={props.showHeadings} onChange={() => run({ type: 'headings' })} />
          <RibbonCheck label="Print" title={NOT_NEEDED} checked={false} disabled />
          <RibbonCheck label="Print" title={NOT_NEEDED} checked={false} disabled />
        </div>
      </RibbonGroup>
    </>
  )

  const fnMenu = (names: string[]) => (close: () => void) =>
    names.map((n) => <MenuItem key={n} label={n} title={FUNCTION_INFO.find((f) => f.name === n)?.text} onClick={() => (close(), run({ type: 'insertFunction', name: n }))} />)
  const byCategory = (c: string) => FUNCTION_INFO.filter((f) => f.category === c).map((f) => f.name)

  const formulas = (
    <>
      <RibbonGroup label="Function Library">
        <BigButton icon={<IconFx />} label={<>Insert Function</>} className="w-[58px]" title="Insert Function" disabled={disabled} onClick={() => run({ type: 'dialog', dialog: { kind: 'insertFunction' } })} />
        <DropButton
          big
          title="AutoSum"
          ariaLabel="AutoSum menu"
          disabled={disabled}
          icon={<IconSigma size={28} />}
          label="AutoSum"
          menu={(close) => (
            <>
              <MenuItem label="Sum" onClick={() => (close(), run({ type: 'autoSum', fn: 'SUM' }))} />
              <MenuItem label="Average" onClick={() => (close(), run({ type: 'autoSum', fn: 'AVERAGE' }))} />
              <MenuItem label="Count Numbers" onClick={() => (close(), run({ type: 'autoSum', fn: 'COUNT' }))} />
              <MenuItem label="Max" onClick={() => (close(), run({ type: 'autoSum', fn: 'MAX' }))} />
              <MenuItem label="Min" onClick={() => (close(), run({ type: 'autoSum', fn: 'MIN' }))} />
              <MenuSeparator />
              <MenuItem label="More Functions…" onClick={() => (close(), run({ type: 'dialog', dialog: { kind: 'insertFunction' } }))} />
            </>
          )}
        />
        <DropButton big title="Recently Used" ariaLabel="Recently Used" disabled={disabled} icon={<IconStar />} label="Recently Used" className="w-[58px]" menu={fnMenu(['SUM', 'AVERAGE', 'MAX', 'MIN', 'ROUND', 'UPPER', 'LOWER', 'PROPER'])} />
        <BigButton icon={<IconBook label="$" />} label="Financial" caret disabled title={NOT_NEEDED} />
        <DropButton big title="Logical" ariaLabel="Logical" disabled={disabled} icon={<IconBook label="?" color="#7030a0" />} label="Logical" menu={fnMenu(byCategory('Logical'))} />
        <DropButton big title="Text" ariaLabel="Text functions" disabled={disabled} icon={<IconBook label="A" color="#c55a11" />} label="Text" menu={fnMenu(byCategory('Text'))} />
        <BigButton icon={<IconBook label="31" color="#2e75b6" />} label="Date & Time" caret disabled title={NOT_NEEDED} />
        <DropButton big title="Math & Trig" ariaLabel="Math & Trig" disabled={disabled} icon={<IconBook label="θ" color="#217346" />} label="Math & Trig" className="w-[52px]" menu={fnMenu(byCategory('Math & Trig'))} />
        <DropButton big title="More Functions" ariaLabel="More Functions" disabled={disabled} icon={<IconBook label="…" color="#555" />} label="More Functions" className="w-[58px]" menu={(close) => (
          <>
            <MenuHeading>Statistical</MenuHeading>
            {fnMenu(byCategory('Statistical'))(close)}
          </>
        )} />
      </RibbonGroup>
      <RibbonGroup label="Formula Auditing">
        <SmallButton icon={<IconShowFormulas />} label="Show Formulas" title="Show Formulas (Ctrl+`)" active={props.showFormulas} onClick={() => run({ type: 'showFormulas' })} />
      </RibbonGroup>
      <RibbonGroup label="Calculation">
        <BigButton icon={<IconBook label="=" color="#555" />} label="Calculation Options" caret disabled title="Calculation is automatic" className="w-[66px]" />
      </RibbonGroup>
    </>
  )

  const view = (
    <>
      <RibbonGroup label="Workbook Views">
        <BigButton icon={<IconNormalView />} label="Normal" active title="Normal view" />
        <BigButton icon={<IconPage kind="breaks" />} label="Page Break Preview" disabled title={NOT_NEEDED} className="w-[64px]" />
        <BigButton icon={<IconPage kind="pageLayout" />} label="Page Layout" disabled title={NOT_NEEDED} />
      </RibbonGroup>
      <RibbonGroup label="Show">
        <Col>
          <RibbonCheck label="Ruler" checked={false} disabled title={NOT_NEEDED} />
          <RibbonCheck label="Gridlines" checked={props.sheet.showGridlines} disabled={disabled} onChange={(v) => run({ type: 'gridlines', value: v })} />
        </Col>
        <Col>
          <RibbonCheck label="Formula Bar" checked={props.showFormulaBar} onChange={() => run({ type: 'formulaBar' })} />
          <RibbonCheck label="Headings" checked={props.showHeadings} onChange={() => run({ type: 'headings' })} />
        </Col>
      </RibbonGroup>
      <RibbonGroup label="Zoom">
        <BigButton icon={<IconZoom />} label="Zoom" title="Zoom…" disabled={disabled} onClick={() => run({ type: 'dialog', dialog: { kind: 'zoom' } })} />
        <BigButton icon={<IconZoom label="100" />} label="100%" title="Zoom to 100%" disabled={disabled} onClick={() => run({ type: 'zoom', value: 100 })} />
        <BigButton icon={<IconZoom label="▭" />} label="Zoom to Selection" disabled title={NOT_NEEDED} className="w-[60px]" />
      </RibbonGroup>
      <RibbonGroup label="Window">
        <BigButton icon={<IconFreeze />} label="Freeze Panes" caret disabled title={NOT_NEEDED} />
      </RibbonGroup>
    </>
  )

  const inert = (
    <div className="flex items-center px-4 text-[12px] text-[#666]">Commands on this tab are not used in the efficiency test.</div>
  )

  return (
    <div className="shrink-0 border-b border-[#d4d4d4] bg-white">
      <div role="tablist" aria-label="Ribbon tabs" className="flex h-[26px] items-end bg-white pl-0">
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={props.onFile} className="mr-1 h-[26px] bg-[#217346] px-4 text-[12px] text-white hover:bg-[#2a8754]">
          FILE
        </button>
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => props.onTab(t.id)}
            className={cx(
              'h-[24px] px-3 text-[12px]',
              tab === t.id ? 'border border-b-0 border-[#d4d4d4] bg-white text-[#217346]' : 'border border-transparent text-[#444] hover:text-[#217346]',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="flex h-[92px] overflow-x-auto overflow-y-hidden border-t border-[#d4d4d4] bg-white">
        {tab === 'home' && home}
        {tab === 'insert' && insert}
        {tab === 'pageLayout' && pageLayout}
        {tab === 'formulas' && formulas}
        {tab === 'view' && view}
        {(tab === 'data' || tab === 'review') && inert}
      </div>
    </div>
  )
}
