/** Original, simple line icons for the Word simulator ribbon (16x16 grid; drawn larger for big buttons). */
import type { ReactNode } from 'react'

const BLUE = '#2b579a'
const GREY = '#505050'
const PAGE = '#ffffff'

const ICONS: Record<string, ReactNode> = {
  undo: <path d="M6 3.5 2.5 7 6 10.5M2.8 7H10a3.5 3.5 0 0 1 0 7H7" fill="none" stroke="currentColor" strokeWidth="1.4" />,
  redo: <path d="M10 3.5 13.5 7 10 10.5M13.2 7H6a3.5 3.5 0 0 0 0 7h3" fill="none" stroke="currentColor" strokeWidth="1.4" />,
  save: (
    <g fill="none" stroke="currentColor" strokeWidth="1.2">
      <path d="M2.5 2.5h9l2 2v9h-11z" />
      <path d="M5 2.5v3.5h5V2.5M4.5 13.5v-4h7v4" />
    </g>
  ),
  paste: (
    <g>
      <rect x="2.5" y="2.5" width="9" height="12" rx="1" fill="#c8a165" stroke="#8a6a3a" />
      <rect x="5" y="1.5" width="4" height="2.5" rx="0.5" fill="#777" />
      <rect x="7" y="6.5" width="7" height="8" fill={PAGE} stroke={GREY} />
      <path d="M8.5 9h4M8.5 11h4M8.5 13h3" stroke={GREY} strokeWidth="0.8" />
    </g>
  ),
  cut: (
    <g fill="none" stroke={GREY} strokeWidth="1.2">
      <circle cx="4.5" cy="12" r="2" />
      <circle cx="11.5" cy="12" r="2" />
      <path d="M5.8 10.5 11 2M10.2 10.5 5 2" />
    </g>
  ),
  copy: (
    <g fill={PAGE} stroke={GREY}>
      <path d="M2.5 1.5h6l2 2v8h-8z" />
      <path d="M5.5 4.5h6l2 2v8h-8z" />
    </g>
  ),
  painter: (
    <g>
      <rect x="2" y="2" width="10" height="4" rx="1" fill="#f5c342" stroke="#a37b12" />
      <path d="M12 4h2v4H7.5v2" fill="none" stroke={GREY} />
      <rect x="6.3" y="10" width="2.4" height="5" fill={GREY} />
    </g>
  ),
  clear: (
    <g>
      <text x="1" y="11.5" fontSize="11" fontFamily="Segoe UI, Arial" fontWeight="600" fill={GREY}>
        A
      </text>
      <path d="M8.5 13.5 12 9l3 2.3-3 4.2z" fill="#e48bb0" stroke="#b0517c" strokeWidth="0.8" />
    </g>
  ),
  alignLeft: <path d="M2 3h12M2 6h8M2 9h12M2 12h8" stroke="currentColor" strokeWidth="1.2" />,
  alignCenter: <path d="M2 3h12M4 6h8M2 9h12M4 12h8" stroke="currentColor" strokeWidth="1.2" />,
  alignRight: <path d="M2 3h12M6 6h8M2 9h12M6 12h8" stroke="currentColor" strokeWidth="1.2" />,
  justify: <path d="M2 3h12M2 6h12M2 9h12M2 12h12" stroke="currentColor" strokeWidth="1.2" />,
  indentDec: (
    <g stroke="currentColor" strokeWidth="1.2" fill="none">
      <path d="M2 2.5h12M7 5.5h7M7 8.5h7M2 11.5h12" />
      <path d="M5 5 2.5 7 5 9" stroke={BLUE} />
    </g>
  ),
  indentInc: (
    <g stroke="currentColor" strokeWidth="1.2" fill="none">
      <path d="M2 2.5h12M7 5.5h7M7 8.5h7M2 11.5h12" />
      <path d="M2.5 5 5 7 2.5 9" stroke={BLUE} />
    </g>
  ),
  lineSpacing: (
    <g fill="none" strokeWidth="1.2">
      <path d="M7 3h7M7 6.5h7M7 10h7M7 13.5h7" stroke="currentColor" />
      <path d="M3.5 2v12M1.8 4 3.5 2 5.2 4M1.8 12l1.7 2 1.7-2" stroke={BLUE} />
    </g>
  ),
  bucket: (
    <g>
      <path d="M3 7.5 8 2.5l5 5-5 5z" fill={PAGE} stroke={GREY} />
      <path d="M13.5 9.5c0 1.2-.7 2-1.3 2s-1.2-.8-1.2-2l1.2-2z" fill={GREY} />
    </g>
  ),
  find: (
    <g fill="none" stroke="currentColor" strokeWidth="1.4">
      <circle cx="6.5" cy="6.5" r="4" />
      <path d="M9.5 9.5 14 14" />
    </g>
  ),
  replace: (
    <g>
      <text x="0.5" y="7" fontSize="7" fontFamily="Segoe UI, Arial" fill={GREY}>
        ab
      </text>
      <text x="7.5" y="14.5" fontSize="7" fontFamily="Segoe UI, Arial" fill={BLUE}>
        ac
      </text>
      <path d="M9 3.5h3.5v4M11 6l1.5 1.8L14 6" fill="none" stroke={BLUE} strokeWidth="1" />
    </g>
  ),
  select: <path d="M4 2v11l3-3 2 4.5 1.6-.7-2-4.3h4z" fill={PAGE} stroke="currentColor" strokeWidth="1" />,
  header: (
    <g>
      <rect x="2.5" y="1.5" width="11" height="13" fill={PAGE} stroke={GREY} />
      <rect x="3.5" y="2.5" width="9" height="3" fill={BLUE} opacity="0.75" />
      <path d="M4.5 8h7M4.5 10h7M4.5 12h5" stroke="#b0b0b0" />
    </g>
  ),
  footer: (
    <g>
      <rect x="2.5" y="1.5" width="11" height="13" fill={PAGE} stroke={GREY} />
      <rect x="3.5" y="10.5" width="9" height="3" fill={BLUE} opacity="0.75" />
      <path d="M4.5 4h7M4.5 6h7M4.5 8h5" stroke="#b0b0b0" />
    </g>
  ),
  pageNumber: (
    <g>
      <rect x="2.5" y="1.5" width="11" height="13" fill={PAGE} stroke={GREY} />
      <text x="5" y="11.5" fontSize="8" fontWeight="700" fontFamily="Segoe UI, Arial" fill={BLUE}>
        #
      </text>
    </g>
  ),
  pageColor: (
    <g>
      <rect x="2.5" y="1.5" width="11" height="13" fill="#f6e7b0" stroke={GREY} />
      <path d="M5 8.5 8 5.5l3 3-3 3z" fill={PAGE} stroke={GREY} strokeWidth="0.8" />
    </g>
  ),
  pageBorders: (
    <g fill="none">
      <rect x="2.5" y="1.5" width="11" height="13" fill={PAGE} stroke={GREY} />
      <rect x="4" y="3" width="8" height="10" stroke={BLUE} strokeWidth="1.2" />
    </g>
  ),
  watermark: (
    <g>
      <rect x="2.5" y="1.5" width="11" height="13" fill={PAGE} stroke={GREY} />
      <path d="M4.5 11.5 11.5 4.5" stroke="#b9b9b9" strokeWidth="2" />
    </g>
  ),
  margins: (
    <g fill="none">
      <rect x="2.5" y="1.5" width="11" height="13" fill={PAGE} stroke={GREY} />
      <rect x="4.5" y="3.5" width="7" height="9" stroke={BLUE} strokeDasharray="1.5 1" />
    </g>
  ),
  orientation: (
    <g>
      <rect x="1.5" y="1.5" width="8" height="11" fill={PAGE} stroke={GREY} />
      <rect x="5.5" y="8.5" width="9.5" height="6" fill={PAGE} stroke={BLUE} />
    </g>
  ),
  size: (
    <g fill="none">
      <rect x="3.5" y="1.5" width="10" height="13" fill={PAGE} stroke={GREY} />
      <path d="M1.5 2v12M.5 3.5 1.5 2l1 1.5M.5 12.5l1 1.5 1-1.5" stroke={BLUE} strokeWidth="0.9" />
    </g>
  ),
  columns: (
    <g>
      <rect x="2.5" y="1.5" width="11" height="13" fill={PAGE} stroke={GREY} />
      <path d="M4 4h3.5M4 6h3.5M4 8h3.5M4 10h3.5M8.5 4H12M8.5 6H12M8.5 8H12" stroke="#9a9a9a" />
    </g>
  ),
  table: (
    <g>
      <rect x="1.5" y="2.5" width="13" height="11" fill={PAGE} stroke={GREY} />
      <rect x="1.5" y="2.5" width="13" height="3" fill={BLUE} opacity="0.6" />
      <path d="M1.5 8.5h13M1.5 11h13M6 2.5v11M10.5 2.5v11" stroke={GREY} strokeWidth="0.8" />
    </g>
  ),
  borders: (
    <g fill="none" stroke="currentColor">
      <rect x="2.5" y="2.5" width="11" height="11" strokeWidth="1.2" />
      <path d="M8 2.5v11M2.5 8h11" strokeDasharray="1 1" stroke="#888" />
    </g>
  ),
  bordersAll: <path d="M2.5 2.5h11v11h-11zM8 2.5v11M2.5 8h11" fill="none" stroke="currentColor" strokeWidth="1.1" />,
  bordersOutside: (
    <g fill="none">
      <rect x="2.5" y="2.5" width="11" height="11" stroke="currentColor" strokeWidth="1.2" />
      <path d="M8 2.5v11M2.5 8h11" strokeDasharray="1 1" stroke="#aaa" />
    </g>
  ),
  bordersInside: (
    <g fill="none">
      <rect x="2.5" y="2.5" width="11" height="11" strokeDasharray="1 1" stroke="#aaa" />
      <path d="M8 2.5v11M2.5 8h11" stroke="currentColor" strokeWidth="1.2" />
    </g>
  ),
  bordersNone: <path d="M2.5 2.5h11v11h-11zM8 2.5v11M2.5 8h11" fill="none" stroke="#aaa" strokeDasharray="1 1" />,
  pen: (
    <g>
      <path d="M3 13 4 9.5l7-7 2.5 2.5-7 7z" fill={PAGE} stroke={GREY} />
      <path d="M3 13l1-3.5 2.5 2.5z" fill={GREY} />
    </g>
  ),
  properties: (
    <g>
      <rect x="1.5" y="2.5" width="13" height="11" fill={PAGE} stroke={GREY} />
      <path d="M4 5.5h8M4 8h8M4 10.5h5" stroke={BLUE} />
    </g>
  ),
  gridlines: <path d="M2.5 2.5h11v11h-11zM8 2.5v11M2.5 8h11" fill="none" stroke={BLUE} strokeDasharray="1.2 1" />,
  vTop: (
    <g>
      <rect x="2.5" y="2.5" width="11" height="11" fill={PAGE} stroke={GREY} />
      <path d="M4.5 5h7M4.5 7h7" stroke={BLUE} strokeWidth="1.2" />
    </g>
  ),
  vCenter: (
    <g>
      <rect x="2.5" y="2.5" width="11" height="11" fill={PAGE} stroke={GREY} />
      <path d="M4.5 7h7M4.5 9h7" stroke={BLUE} strokeWidth="1.2" />
    </g>
  ),
  vBottom: (
    <g>
      <rect x="2.5" y="2.5" width="11" height="11" fill={PAGE} stroke={GREY} />
      <path d="M4.5 9h7M4.5 11h7" stroke={BLUE} strokeWidth="1.2" />
    </g>
  ),
  zoom: (
    <g fill="none" stroke="currentColor" strokeWidth="1.3">
      <circle cx="6.5" cy="6.5" r="4.5" />
      <path d="M10 10l4.5 4.5M4.5 6.5h4M6.5 4.5v4" />
    </g>
  ),
  onePage: (
    <g>
      <rect x="4.5" y="1.5" width="7" height="13" fill={PAGE} stroke={GREY} />
    </g>
  ),
  pageWidth: (
    <g>
      <rect x="1.5" y="3.5" width="13" height="10" fill={PAGE} stroke={GREY} />
      <path d="M3 8.5h10M4.5 7 3 8.5 4.5 10M11.5 7 13 8.5 11.5 10" fill="none" stroke={BLUE} />
    </g>
  ),
  printLayout: (
    <g>
      <rect x="3.5" y="1.5" width="9" height="13" fill={PAGE} stroke={GREY} />
      <path d="M5 4h6M5 6h6M5 8h6M5 10h4" stroke="#9a9a9a" />
    </g>
  ),
  spelling: (
    <g>
      <text x="0.5" y="7" fontSize="6.5" fontFamily="Segoe UI, Arial" fontWeight="600" fill={GREY}>
        ABC
      </text>
      <path d="M4 11l2.5 2.5L13 7" fill="none" stroke="#2e8b3a" strokeWidth="1.6" />
    </g>
  ),
  wordCount: (
    <g>
      <text x="0.5" y="7" fontSize="6.5" fontFamily="Segoe UI, Arial" fontWeight="600" fill={GREY}>
        ABC
      </text>
      <text x="2" y="15" fontSize="6.5" fontFamily="Segoe UI, Arial" fontWeight="600" fill={BLUE}>
        123
      </text>
    </g>
  ),
  language: (
    <g>
      <circle cx="8" cy="8" r="6" fill="none" stroke={GREY} />
      <path d="M2 8h12M8 2c-2.5 3-2.5 9 0 12M8 2c2.5 3 2.5 9 0 12" fill="none" stroke={GREY} strokeWidth="0.8" />
    </g>
  ),
  generic: <rect x="2.5" y="2.5" width="11" height="11" rx="1" fill={PAGE} stroke={GREY} />,
  launcher: <path d="M2 2h4M2 2v4M3 3l5 5M8 4.5V8H4.5" fill="none" stroke="currentColor" strokeWidth="0.9" />,
  close: <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.2" />,
}

export function Icon({ name, size = 16, className }: { name: string; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" className={className} style={{ flex: 'none', overflow: 'visible' }}>
      {ICONS[name] ?? ICONS.generic}
    </svg>
  )
}

/** Letter-style ribbon glyph ("B", "I", "U" ...). */
export function Glyph({ children, style }: { children: ReactNode; style?: React.CSSProperties }) {
  return (
    <span className="wd-glyph" style={style} aria-hidden="true">
      {children}
    </span>
  )
}

/** Glyph with a colour bar underneath (font colour, highlight, shading). */
export function ColorGlyph({ children, color }: { children: ReactNode; color: string | null }) {
  return (
    <span className="wd-glyph" aria-hidden="true">
      {children}
      <span className="wd-colorbar" style={{ background: color ?? 'transparent', outline: color ? undefined : '1px solid #bbb', outlineOffset: -1 }} />
    </span>
  )
}

export function Caret() {
  return <span className="wd-caret" aria-hidden="true" />
}
