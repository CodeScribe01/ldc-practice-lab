/** Light/dark theme. The choice is a UI preference: kept in localStorage for the first paint and in the profile on the server. */
export type ThemeChoice = 'system' | 'light' | 'dark'

const KEY = 'ldc.theme'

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
