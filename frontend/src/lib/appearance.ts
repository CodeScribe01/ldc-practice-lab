/**
 * Appearance preferences: how bright the light theme is, accent colour, text size, density, navigation style and motion.
 * They are kept on this device only (localStorage), because they depend on the screen in front of the user; the
 * light/dark theme itself stays in lib/theme.ts and the server profile.
 *
 * public/theme-init.js applies the same attributes before the first paint, so keep the two in step.
 */
import { useSyncExternalStore } from 'react'

export type Brightness = 0 | 1 | 2 | 3 | 4
export type Accent = 'indigo' | 'teal' | 'blue' | 'violet' | 'graphite'
export type TextSize = 'small' | 'default' | 'large' | 'larger'
export type Density = 'comfortable' | 'compact'
export type NavStyle = 'sidebar' | 'top'
export type SidebarTone = 'dark' | 'light'
export type Motion = 'system' | 'reduce'

export interface Appearance {
  brightness: Brightness
  accent: Accent
  textSize: TextSize
  density: Density
  nav: NavStyle
  sidebar: SidebarTone
  motion: Motion
}

export const APPEARANCE_KEY = 'ldc.appearance'

export const defaultAppearance: Appearance = {
  brightness: 2,
  accent: 'indigo',
  textSize: 'default',
  density: 'comfortable',
  nav: 'sidebar',
  sidebar: 'dark',
  motion: 'system',
}

export const brightnessLevels: Array<{ value: Brightness; label: string }> = [
  { value: 0, label: 'Dimmest' },
  { value: 1, label: 'Dim' },
  { value: 2, label: 'Soft' },
  { value: 3, label: 'Light' },
  { value: 4, label: 'Bright white' },
]

/** Swatch colours for the settings screen (the real values live in index.css). */
export const accents: Array<{ value: Accent; label: string; swatch: string }> = [
  { value: 'indigo', label: 'Indigo', swatch: '#2f49d1' },
  { value: 'teal', label: 'Teal', swatch: '#0f766e' },
  { value: 'blue', label: 'Blue', swatch: '#1f5fbf' },
  { value: 'violet', label: 'Violet', swatch: '#6d3fc4' },
  { value: 'graphite', label: 'Graphite', swatch: '#2e3440' },
]

export const textSizes: Array<{ value: TextSize; label: string; px: number }> = [
  { value: 'small', label: 'Small', px: 15 },
  { value: 'default', label: 'Default', px: 16 },
  { value: 'large', label: 'Large', px: 17 },
  { value: 'larger', label: 'Larger', px: 18 },
]

const pick = <T,>(v: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(v as T) ? (v as T) : fallback)

/** Reads a stored value, dropping anything unknown (older versions, hand edits) back to the default. */
export function parseAppearance(raw: string | null): Appearance {
  let v: Partial<Record<keyof Appearance, unknown>> = {}
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : null
    if (parsed && typeof parsed === 'object') v = parsed as typeof v
  } catch {
    v = {}
  }
  const d = defaultAppearance
  return {
    brightness: pick(v.brightness, [0, 1, 2, 3, 4] as const, d.brightness),
    accent: pick(v.accent, accents.map((a) => a.value), d.accent),
    textSize: pick(v.textSize, textSizes.map((t) => t.value), d.textSize),
    density: pick(v.density, ['comfortable', 'compact'] as const, d.density),
    nav: pick(v.nav, ['sidebar', 'top'] as const, d.nav),
    sidebar: pick(v.sidebar, ['dark', 'light'] as const, d.sidebar),
    motion: pick(v.motion, ['system', 'reduce'] as const, d.motion),
  }
}

function read(): Appearance {
  try {
    return parseAppearance(localStorage.getItem(APPEARANCE_KEY))
  } catch {
    return defaultAppearance
  }
}

/** Puts the preferences on <html> as data attributes; index.css does the rest. */
export function applyAppearance(a: Appearance, root: HTMLElement = document.documentElement) {
  root.dataset.brightness = String(a.brightness)
  root.dataset.accent = a.accent
  root.dataset.text = a.textSize
  root.dataset.density = a.density
  root.dataset.sidebar = a.sidebar
  root.dataset.motion = a.motion
}

let current: Appearance = typeof localStorage === 'undefined' ? defaultAppearance : read()
const listeners = new Set<() => void>()

export function getAppearance() {
  return current
}

export function setAppearance(patch: Partial<Appearance>) {
  current = { ...current, ...patch }
  try {
    localStorage.setItem(APPEARANCE_KEY, JSON.stringify(current))
  } catch {
    /* private mode or full storage: still applied for this visit */
  }
  applyAppearance(current)
  listeners.forEach((l) => l())
}

export function resetAppearance() {
  try {
    localStorage.removeItem(APPEARANCE_KEY)
  } catch {
    /* ignore */
  }
  current = defaultAppearance
  applyAppearance(current)
  listeners.forEach((l) => l())
}

function subscribe(l: () => void) {
  listeners.add(l)
  // Another tab changed the settings.
  const onStorage = (e: StorageEvent) => {
    if (e.key !== APPEARANCE_KEY && e.key !== null) return
    current = read()
    applyAppearance(current)
    l()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(l)
    window.removeEventListener('storage', onStorage)
  }
}

export function useAppearance(): Appearance {
  return useSyncExternalStore(subscribe, getAppearance, () => defaultAppearance)
}
