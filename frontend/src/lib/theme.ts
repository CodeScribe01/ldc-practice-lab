/** Light/dark theme. The choice is a UI preference: kept in localStorage for the first paint and in the profile on the server. */
import { useSyncExternalStore } from 'react'

export type ThemeChoice = 'system' | 'light' | 'dark'

const KEY = 'ldc.theme'
const listeners = new Set<() => void>()

export function storedTheme(): ThemeChoice {
  const v = localStorage.getItem(KEY)
  return v === 'light' || v === 'dark' ? v : 'system'
}

export function resolvedDark(choice: ThemeChoice) {
  return choice === 'dark' || (choice === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
}

export function applyTheme(choice: ThemeChoice) {
  if (choice === 'system') localStorage.removeItem(KEY)
  else localStorage.setItem(KEY, choice)
  document.documentElement.classList.toggle('dark', resolvedDark(choice))
  listeners.forEach((l) => l())
}

/** Keeps "system" in step with the OS setting while the app is open. */
export function watchSystemTheme() {
  const mq = matchMedia('(prefers-color-scheme: dark)')
  const onChange = () => {
    if (storedTheme() === 'system') applyTheme('system')
  }
  mq.addEventListener('change', onChange)
  return () => mq.removeEventListener('change', onChange)
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** The current choice and whether dark is showing; every user of the hook updates together. */
export function useThemeChoice() {
  const choice = useSyncExternalStore(subscribe, storedTheme, () => 'system' as ThemeChoice)
  const dark = useSyncExternalStore(
    subscribe,
    () => document.documentElement.classList.contains('dark'),
    () => false,
  )
  return { choice, dark }
}
