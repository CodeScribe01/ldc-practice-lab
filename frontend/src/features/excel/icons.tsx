/** Small original SVG icons for the Excel simulator (simple geometric shapes, not Office artwork). */
import type { ReactNode } from 'react'
import type { BorderPreset } from './commands.ts'

const G = '#217346'
const INK = '#444'
const BLUE = '#2b6cb0'

function Svg({ size = 16, children, view = 16 }: { size?: number; children: ReactNode; view?: number }) {
  return (
    <svg width={size} height={size} viewBox={`0 0 ${view} ${view}`} fill="none" aria-hidden="true" focusable="false">
      {children}
    </svg>
  )
}

function Glyph({ text, weight = 700, italic, decoration, size = 16, fontSize = 13 }: { text: string; weight?: number; italic?: boolean; decoration?: ReactNode; size?: number; fontSize?: number }) {
  return (
    <Svg size={size}>
      <text x="8" y="12" textAnchor="middle" fontSize={fontSize} fontWeight={weight} fontStyle={italic ? 'italic' : 'normal'} fontFamily="Georgia, 'Times New Roman', serif" fill={INK}>
        {text}
      </text>
      {decoration}
    </Svg>
  )
}

export const IconBold = () => <Glyph text="B" />
export const IconItalic = () => <Glyph text="I" italic weight={500} />
export const IconUnderline = () => <Glyph text="U" weight={500} decoration={<path d="M4 14.5h8" stroke={INK} />} />
export const IconDoubleUnderline = () => <Glyph text="D" weight={500} fontSize={11} decoration={<path d="M4 13.5h8M4 15.5h8" stroke={INK} />} />
export const IconStrike = () => <Glyph text="abc" weight={500} fontSize={8} decoration={<path d="M2 9h12" stroke="#c00" />} />

export function IconGrow({ down }: { down?: boolean }) {
  return (
    <Svg>
      <text x="6" y="14" textAnchor="middle" fontSize={down ? 10 : 13} fontFamily="Arial" fill={INK}>
        A
      </text>
      <path d={down ? 'M11 4h4l-2 3z' : 'M11 7h4l-2-3z'} fill={BLUE} />
    </Svg>
  )
}

export function IconFontColor({ color }: { color: string }) {
  return (
    <Svg>
      <text x="8" y="11" textAnchor="middle" fontSize="11" fontWeight="700" fontFamily="Arial" fill={INK}>
        A
      </text>
      <rect x="2" y="12.5" width="12" height="3" fill={color} stroke="#999" strokeWidth="0.5" />
    </Svg>
  )
}

export function IconFillColor({ color }: { color: string }) {
  return (
    <Svg>
      <path d="M3 7l4-4 5 5-4 4z" fill="#fff" stroke={INK} />
      <path d="M12.5 8.5c.8 1 1.2 1.6 1.2 2.1a1.2 1.2 0 0 1-2.4 0c0-.5.4-1.1 1.2-2.1z" fill={INK} />
      <rect x="2" y="12.5" width="12" height="3" fill={color === 'none' ? '#fff' : color} stroke="#999" strokeWidth="0.5" />
    </Svg>
  )
}

const borderSides: Record<BorderPreset, { solid: Array<'t' | 'b' | 'l' | 'r' | 'h' | 'v'>; thick?: Array<'t' | 'b' | 'l' | 'r'>; dbl?: boolean }> = {
  bottom: { solid: ['b'] },
  top: { solid: ['t'] },
  left: { solid: ['l'] },
  right: { solid: ['r'] },
  none: { solid: [] },
  all: { solid: ['t', 'b', 'l', 'r', 'h', 'v'] },
  outside: { solid: ['t', 'b', 'l', 'r'] },
  thickBox: { solid: [], thick: ['t', 'b', 'l', 'r'] },
  bottomDouble: { solid: [], dbl: true },
  thickBottom: { solid: [], thick: ['b'] },
  topBottom: { solid: ['t', 'b'] },
  topThickBottom: { solid: ['t'], thick: ['b'] },
  topDoubleBottom: { solid: ['t'], dbl: true },
}

const SIDE_PATH = { t: 'M2 2.5h12', b: 'M2 13.5h12', l: 'M2.5 2v12', r: 'M13.5 2v12', h: 'M2 8h12', v: 'M8 2v12' }

export function IconBorder({ preset }: { preset: BorderPreset }) {
  const spec = borderSides[preset]
  return (
    <Svg>
      <path d="M2.5 2.5h11v11h-11zM2.5 8h11M8 2.5v11" stroke="#aaa" strokeDasharray="1 1" />
      {spec.solid.map((s) => (
        <path key={s} d={SIDE_PATH[s]} stroke={INK} />
      ))}
      {spec.thick?.map((s) => (
        <path key={s} d={SIDE_PATH[s]} stroke={INK} strokeWidth="2.2" />
      ))}
      {spec.dbl && <path d="M2 12.5h12M2 14.8h12" stroke={INK} />}
    </Svg>
  )
}

function Lines({ rows }: { rows: Array<[number, number, number]> }) {
  return (
    <Svg>
      {rows.map(([x1, x2, y], i) => (
        <path key={i} d={`M${x1} ${y}h${x2 - x1}`} stroke={INK} />
      ))}
    </Svg>
  )
}

export const IconAlignLeft = () => <Lines rows={[[2, 14, 3.5], [2, 10, 6.5], [2, 14, 9.5], [2, 10, 12.5]]} />
export const IconAlignCenter = () => <Lines rows={[[2, 14, 3.5], [4, 12, 6.5], [2, 14, 9.5], [4, 12, 12.5]]} />
export const IconAlignRight = () => <Lines rows={[[2, 14, 3.5], [6, 14, 6.5], [2, 14, 9.5], [6, 14, 12.5]]} />

export function IconVAlign({ pos }: { pos: 'top' | 'center' | 'bottom' }) {
  const y = pos === 'top' ? 3 : pos === 'center' ? 6.5 : 10
  return (
    <Svg>
      <path d={`M1.5 ${pos === 'top' ? 1.5 : pos === 'center' ? 8 : 14.5}h13`} stroke="#999" />
      <path d={`M4 ${y + 0.5}h8M4 ${y + 2.5}h8M4 ${y + 4.5}h8`} stroke={INK} />
    </Svg>
  )
}

export function IconIndent({ dir }: { dir: 1 | -1 }) {
  return (
    <Svg>
      <path d="M2 2.5h12M7 6.5h7M7 9.5h7M2 13.5h12" stroke={INK} />
      <path d={dir > 0 ? 'M2 5.5l3 2.5-3 2.5z' : 'M5 5.5L2 8l3 2.5z'} fill={BLUE} />
    </Svg>
  )
}

export function IconWrap() {
  return (
    <Svg>
      <path d="M2 3.5h12M2 7.5h10a2 2 0 0 1 0 4H8" stroke={INK} />
      <path d="M8.5 9.5L6.5 11.5l2 2" stroke={BLUE} />
      <path d="M2 11.5h3" stroke={INK} />
    </Svg>
  )
}

export function IconMerge() {
  return (
    <Svg>
      <rect x="1.5" y="3.5" width="13" height="9" stroke={INK} />
      <path d="M4 8h8M4 8l2-2M4 8l2 2M12 8l-2-2M12 8l-2 2" stroke={BLUE} />
    </Svg>
  )
}

export const IconRupee = () => <Glyph text="₹" weight={500} fontSize={12} />
export const IconPercent = () => <Glyph text="%" weight={500} fontSize={12} />
export const IconComma = () => <Glyph text="," weight={700} fontSize={16} />

export function IconDecimal({ dir }: { dir: 1 | -1 }) {
  return (
    <Svg size={18} view={18}>
      <text x="1" y="7" fontSize="6.5" fontFamily="Arial" fill={INK}>
        {dir > 0 ? '.0' : '.00'}
      </text>
      <text x="6" y="16" fontSize="6.5" fontFamily="Arial" fill={INK}>
        {dir > 0 ? '.00' : '.0'}
      </text>
      <path d={dir > 0 ? 'M3 10l-2 2 2 2' : 'M14 10l2 2-2 2'} stroke={BLUE} />
    </Svg>
  )
}

export function IconPaste({ size = 32 }: { size?: number }) {
  return (
    <Svg size={size} view={32}>
      <rect x="5" y="5" width="18" height="23" rx="2" fill="#d9c49a" stroke="#8a7240" />
      <rect x="10" y="3" width="8" height="5" rx="1" fill="#fff" stroke="#888" />
      <rect x="13" y="12" width="15" height="17" fill="#fff" stroke="#888" />
      <path d="M16 17h9M16 20h9M16 23h6" stroke="#aaa" />
    </Svg>
  )
}

export function IconCut() {
  return (
    <Svg>
      <circle cx="4.5" cy="12" r="2" stroke={INK} />
      <circle cx="11.5" cy="12" r="2" stroke={INK} />
      <path d="M5.5 10.5L11 2M10.5 10.5L5 2" stroke={INK} />
    </Svg>
  )
}

export function IconCopy() {
  return (
    <Svg>
      <rect x="2.5" y="2.5" width="8" height="9" fill="#fff" stroke={INK} />
      <rect x="5.5" y="5.5" width="8" height="9" fill="#fff" stroke={INK} />
    </Svg>
  )
}

export function IconBrush() {
  return (
    <Svg>
      <rect x="2.5" y="2.5" width="10" height="4" fill="#f4d35e" stroke={INK} />
      <path d="M12.5 4.5h1.5v4H8v2" stroke={INK} />
      <rect x="6.5" y="10.5" width="3" height="4" fill={INK} />
    </Svg>
  )
}

export function IconGridCells({ size = 32, accent }: { size?: number; accent?: 'insert' | 'delete' | 'format' }) {
  return (
    <Svg size={size} view={32}>
      <rect x="4.5" y="6.5" width="22" height="18" fill="#fff" stroke="#777" />
      <path d="M4.5 12.5h22M4.5 18.5h22M12 6.5v18M19 6.5v18" stroke="#aaa" />
      {accent === 'insert' && <path d="M24 2v8M20 6h8" stroke={G} strokeWidth="2.5" />}
      {accent === 'delete' && <path d="M20 3l7 7M27 3l-7 7" stroke="#c00" strokeWidth="2.2" />}
      {accent === 'format' && <rect x="12" y="12.5" width="7" height="6" fill="#9bc2e6" stroke={BLUE} />}
    </Svg>
  )
}

export function IconSigma({ size = 16 }: { size?: number }) {
  return (
    <Svg size={size}>
      <path d="M12.5 3.5V2h-9l4.5 6-4.5 6h9v-1.5" stroke={INK} strokeWidth="1.4" />
    </Svg>
  )
}

export function IconEraser() {
  return (
    <Svg>
      <path d="M2.5 10.5l6-6 5 5-4 4h-4z" fill="#f4a6c4" stroke={INK} />
      <path d="M5.5 7.5l5 5M9 13.5h5" stroke={INK} />
    </Svg>
  )
}

export function IconSort({ size = 32 }: { size?: number }) {
  return (
    <Svg size={size} view={32}>
      <text x="5" y="13" fontSize="9" fontFamily="Arial" fill={BLUE}>
        A
      </text>
      <text x="5" y="25" fontSize="9" fontFamily="Arial" fill={INK}>
        Z
      </text>
      <path d="M22 5v20M18 21l4 4 4-4" stroke={INK} strokeWidth="1.5" />
    </Svg>
  )
}

export function IconFillDown() {
  return (
    <Svg>
      <rect x="2.5" y="2.5" width="11" height="11" fill="#fff" stroke="#999" />
      <path d="M8 4v7M5 8l3 3 3-3" stroke={BLUE} strokeWidth="1.3" />
    </Svg>
  )
}

export function IconLauncher() {
  return (
    <svg width="9" height="9" viewBox="0 0 9 9" fill="none" aria-hidden="true">
      <path d="M0.5 3.5V0.5h3M8.5 8.5L3 3M8.5 4.5v4h-4" stroke="#666" />
    </svg>
  )
}

export function IconUndo({ color = INK }: { color?: string }) {
  return (
    <Svg>
      <path d="M5 4L2 7l3 3" stroke={color} strokeWidth="1.4" />
      <path d="M2.5 7h7a4 4 0 0 1 0 8H7" stroke={color} strokeWidth="1.4" />
    </Svg>
  )
}

export function IconRedo({ color = INK }: { color?: string }) {
  return (
    <Svg>
      <path d="M11 4l3 3-3 3" stroke={color} strokeWidth="1.4" />
      <path d="M13.5 7h-7a4 4 0 0 0 0 8H9" stroke={color} strokeWidth="1.4" />
    </Svg>
  )
}

export function IconAppTile() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
      <rect x="1" y="1" width="18" height="18" rx="2" fill={G} />
      <path d="M5 6h10M5 10h10M5 14h10M9 4v12" stroke="#fff" strokeWidth="1.3" opacity="0.9" />
    </svg>
  )
}

// ------------------------------------------------------------------------------------------ page layout / insert / view

export function IconPage({ size = 32, kind }: { size?: number; kind: 'margins' | 'portrait' | 'landscape' | 'size' | 'header' | 'area' | 'breaks' | 'background' | 'titles' | 'pageLayout' }) {
  const land = kind === 'landscape'
  return (
    <Svg size={size} view={32}>
      {land ? <rect x="3.5" y="8.5" width="25" height="17" fill="#fff" stroke="#777" /> : <rect x="7.5" y="3.5" width="17" height="25" fill="#fff" stroke="#777" />}
      {kind === 'margins' && <rect x="10.5" y="6.5" width="11" height="19" stroke={BLUE} strokeDasharray="2 1.5" />}
      {(kind === 'portrait' || kind === 'landscape') && <path d={land ? 'M7 13h18M7 17h18M7 21h12' : 'M11 9h10M11 13h10M11 17h10M11 21h6'} stroke="#aaa" />}
      {kind === 'size' && <path d="M20 22l6 6M26 22v6h-6" stroke={BLUE} strokeWidth="1.5" />}
      {kind === 'header' && (
        <>
          <rect x="9" y="5" width="14" height="4" fill="#9bc2e6" />
          <rect x="9" y="23" width="14" height="4" fill="#9bc2e6" />
          <path d="M11 13h10M11 16h10M11 19h10" stroke="#aaa" />
        </>
      )}
      {kind === 'area' && <rect x="10.5" y="7.5" width="11" height="11" fill="#c6e0b4" stroke={G} />}
      {kind === 'breaks' && <path d="M5 16h22" stroke={BLUE} strokeWidth="1.5" strokeDasharray="3 2" />}
      {kind === 'background' && <path d="M8 26l6-8 4 5 3-3 4 6z" fill="#a9d18e" />}
      {kind === 'titles' && <path d="M8 8h16v4H8z" fill="#ffe699" />}
      {kind === 'pageLayout' && <path d="M11 9h10M11 13h10M11 17h10" stroke="#aaa" />}
    </Svg>
  )
}

export function IconThemes({ size = 32 }: { size?: number }) {
  return (
    <Svg size={size} view={32}>
      <rect x="4" y="6" width="11" height="9" fill="#5b9bd5" />
      <rect x="17" y="6" width="11" height="9" fill="#ed7d31" />
      <rect x="4" y="17" width="11" height="9" fill="#a5a5a5" />
      <rect x="17" y="17" width="11" height="9" fill="#ffc000" />
    </Svg>
  )
}

export function IconFx({ size = 32 }: { size?: number }) {
  return (
    <Svg size={size} view={32}>
      <text x="16" y="22" textAnchor="middle" fontSize="16" fontStyle="italic" fontFamily="Georgia, serif" fill={INK}>
        fx
      </text>
    </Svg>
  )
}

export function IconBook({ size = 32, color = BLUE, label }: { size?: number; color?: string; label?: string }) {
  return (
    <Svg size={size} view={32}>
      <rect x="7.5" y="4.5" width="17" height="23" rx="1.5" fill="#fff" stroke={color} />
      <path d="M10.5 4.5v23" stroke={color} />
      {label && (
        <text x="18" y="20" textAnchor="middle" fontSize="9" fontFamily="Arial" fontWeight="700" fill={color}>
          {label}
        </text>
      )}
    </Svg>
  )
}

export function IconTable({ size = 32 }: { size?: number }) {
  return (
    <Svg size={size} view={32}>
      <rect x="4.5" y="6.5" width="23" height="19" fill="#fff" stroke="#777" />
      <rect x="4.5" y="6.5" width="23" height="5" fill="#9bc2e6" stroke="#777" />
      <path d="M4.5 16.5h23M4.5 21.5h23M12 6.5v19M20 6.5v19" stroke="#aaa" />
    </Svg>
  )
}

export function IconPicture({ size = 32 }: { size?: number }) {
  return (
    <Svg size={size} view={32}>
      <rect x="4.5" y="6.5" width="23" height="19" fill="#ddebf7" stroke="#777" />
      <path d="M6 24l7-9 5 6 3-3 5 6z" fill="#70ad47" />
      <circle cx="21" cy="12" r="2.5" fill="#ffc000" />
    </Svg>
  )
}

export function IconChart({ size = 32 }: { size?: number }) {
  return (
    <Svg size={size} view={32}>
      <path d="M5 27.5h23M5.5 5v23" stroke="#777" />
      <rect x="8" y="16" width="4" height="11" fill="#5b9bd5" />
      <rect x="14" y="10" width="4" height="17" fill="#ed7d31" />
      <rect x="20" y="13" width="4" height="14" fill="#a5a5a5" />
    </Svg>
  )
}

export function IconTextBox({ size = 32 }: { size?: number }) {
  return (
    <Svg size={size} view={32}>
      <rect x="5.5" y="7.5" width="21" height="17" fill="#fff" stroke="#777" strokeDasharray="2 1.5" />
      <text x="16" y="21" textAnchor="middle" fontSize="12" fontFamily="Arial" fill={INK}>
        A
      </text>
    </Svg>
  )
}

export function IconSymbol({ size = 32 }: { size?: number }) {
  return (
    <Svg size={size} view={32}>
      <text x="16" y="23" textAnchor="middle" fontSize="18" fontFamily="Georgia, serif" fill={INK}>
        Ω
      </text>
    </Svg>
  )
}

export function IconZoom({ size = 32, label }: { size?: number; label?: string }) {
  return (
    <Svg size={size} view={32}>
      <circle cx="14" cy="13" r="8" fill="#fff" stroke={INK} strokeWidth="1.5" />
      <path d="M20 19l7 7" stroke={INK} strokeWidth="2.5" />
      {label && (
        <text x="14" y="16" textAnchor="middle" fontSize="7" fontFamily="Arial" fill={BLUE}>
          {label}
        </text>
      )}
    </Svg>
  )
}

export function IconNormalView({ size = 32 }: { size?: number }) {
  return (
    <Svg size={size} view={32}>
      <rect x="4.5" y="6.5" width="23" height="19" fill="#fff" stroke="#777" />
      <path d="M4.5 12.5h23M4.5 18.5h23M12 6.5v19M20 6.5v19" stroke="#bbb" />
    </Svg>
  )
}

export function IconFreeze({ size = 32 }: { size?: number }) {
  return (
    <Svg size={size} view={32}>
      <rect x="4.5" y="6.5" width="23" height="19" fill="#fff" stroke="#777" />
      <path d="M4.5 12.5h23M11.5 6.5v19" stroke={BLUE} strokeWidth="2" />
    </Svg>
  )
}

export function IconStar({ size = 32 }: { size?: number }) {
  return (
    <Svg size={size} view={32}>
      <path d="M16 5l3.3 7 7.7.9-5.7 5.2 1.6 7.6L16 21.8l-6.9 3.9 1.6-7.6L5 12.9l7.7-.9z" fill="#ffd966" stroke="#bf9000" />
    </Svg>
  )
}

export function IconShowFormulas({ size = 16 }: { size?: number }) {
  return (
    <Svg size={size}>
      <rect x="1.5" y="2.5" width="13" height="11" fill="#fff" stroke="#777" />
      <text x="8" y="11.5" textAnchor="middle" fontSize="8" fontStyle="italic" fontFamily="Georgia, serif" fill={INK}>
        fx
      </text>
    </Svg>
  )
}

export function IconRename() {
  return (
    <Svg>
      <rect x="1.5" y="5.5" width="13" height="6" fill="#fff" stroke="#777" />
      <path d="M4 7.5v2M10.5 3.5v9" stroke={INK} />
    </Svg>
  )
}

export function IconColWidth() {
  return (
    <Svg>
      <rect x="4.5" y="2.5" width="7" height="11" fill="#fff" stroke="#777" />
      <path d="M1 8h4M11 8h4M2.5 6.5L1 8l1.5 1.5M13.5 6.5L15 8l-1.5 1.5" stroke={BLUE} />
    </Svg>
  )
}

export function IconRowHeight() {
  return (
    <Svg>
      <rect x="2.5" y="4.5" width="11" height="7" fill="#fff" stroke="#777" />
      <path d="M8 1v4M8 11v4M6.5 2.5L8 1l1.5 1.5M6.5 13.5L8 15l1.5-1.5" stroke={BLUE} />
    </Svg>
  )
}

export function IconCaret({ dir = 'down' }: { dir?: 'down' | 'left' | 'right' }) {
  const d = dir === 'down' ? 'M1 2.5h6L4 6z' : dir === 'left' ? 'M6 1v6L2 4z' : 'M2 1v6l4-3z'
  return (
    <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true">
      <path d={d} fill="#555" />
    </svg>
  )
}

export function IconCheck({ color = INK }: { color?: string }) {
  return (
    <Svg size={14} view={16}>
      <path d="M2.5 8.5l3.5 3.5 7.5-8" stroke={color} strokeWidth="1.8" />
    </Svg>
  )
}

export function IconCross({ color = INK }: { color?: string }) {
  return (
    <Svg size={14} view={16}>
      <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" stroke={color} strokeWidth="1.8" />
    </Svg>
  )
}
