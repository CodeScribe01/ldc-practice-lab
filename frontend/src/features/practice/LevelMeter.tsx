import { cx } from '../../ui/primitives.tsx'
import { levelBg, LEVELS, levelLabel, levelSoft, levelText, type Level } from './levels.ts'

/** Three bars, filled 1 / 2 / 3 for Medium / Hard / Extreme, so the level is not told by colour alone. */
export function LevelMeter({ level, className }: { level: Level; className?: string }) {
  const filled = LEVELS.indexOf(level) + 1
  return (
    <span aria-hidden="true" className={cx('inline-flex items-end gap-0.5', className)}>
      {[0, 1, 2].map((i) => (
        <span key={i} className={cx('w-1 rounded-sm', i < filled ? levelBg[level] : 'bg-line-strong')} style={{ height: 6 + i * 3 }} />
      ))}
    </span>
  )
}

export function LevelBadge({ level }: { level: Level }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold', levelSoft[level], levelText[level])}>
      <LevelMeter level={level} />
      {levelLabel[level]}
    </span>
  )
}

