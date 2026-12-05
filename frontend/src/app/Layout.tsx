import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { isAdmin, useLogout, useMe, useProfileTheme } from '../lib/auth.tsx'
import { put } from '../lib/api.ts'
import { applyTheme, resolvedDark, storedTheme, watchSystemTheme, type ThemeChoice } from '../lib/theme.ts'
import { cx } from '../ui/primitives.tsx'
import { OnlineStatus } from './OnlineStatus.tsx'

const nav: Array<{ to: string; label: string; end?: boolean }> = [
  { to: '/', label: 'Dashboard', end: true },
  { to: '/typing/hi', label: 'Hindi typing' },
  { to: '/typing/en', label: 'English typing' },
  { to: '/word', label: 'Word' },
  { to: '/excel', label: 'Excel' },
  { to: '/exam', label: 'Full exam' },
  { to: '/papers', label: 'Papers' },
  { to: '/learn', label: 'Learn' },
  { to: '/analytics', label: 'Analytics' },
]

function useTheme() {
  const [choice, setChoice] = useState<ThemeChoice>(storedTheme)
  useEffect(() => watchSystemTheme(), [])
  const set = (c: ThemeChoice) => {
    applyTheme(c)
    setChoice(c)
    put('/profile', { theme: c }).catch(() => undefined)
  }
  return { choice, dark: resolvedDark(choice), set }
}

/** Touch-only devices: the examination is taken on a physical keyboard, so say so up front. */
function useTouchOnly() {
  const [touchOnly] = useState(() => matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches)
  return touchOnly
}

export function Layout() {
  const { data: me } = useMe()
  const logout = useLogout()
  const navigate = useNavigate()
  const location = useLocation()
  const theme = useTheme()
  const touchOnly = useTouchOnly()
  const [menuOpen, setMenuOpen] = useState(false)
  const [keyboardNoticeHidden, setKeyboardNoticeHidden] = useState(() => sessionStorage.getItem('ldc.kbNotice') === '1')
  useProfileTheme()

  useEffect(() => setMenuOpen(false), [location.pathname])

  const user = me?.authenticated ? me : null
  const links = isAdmin(me) ? [...nav, { to: '/admin', label: 'Admin' }] : nav

  return (
    <div className="flex min-h-full flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-surface focus:px-3 focus:py-2">
        Skip to content
      </a>
      <header className="sticky top-0 z-30 border-b border-line bg-surface/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-3 px-4">
          <NavLink to="/" className="flex shrink-0 items-center gap-2 font-semibold text-ink">
            <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" className="h-7 w-7" />
            <span>LDC Practice Lab</span>
          </NavLink>
          <nav aria-label="Main" className="ml-4 hidden flex-1 items-center gap-1 overflow-x-auto xl:flex">
            {links.map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                end={l.end}
                className={({ isActive }) =>
                  cx('rounded-md px-2.5 py-1.5 text-sm font-medium whitespace-nowrap', isActive ? 'bg-brand-soft text-brand' : 'text-ink-2 hover:bg-surface-2 hover:text-ink')
                }
              >
                {l.label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-1">
            <OnlineStatus />
            <button
              type="button"
              onClick={() => theme.set(theme.dark ? 'light' : 'dark')}
              className="rounded-md p-2 text-ink-2 hover:bg-surface-2 hover:text-ink"
              aria-label={theme.dark ? 'Switch to light theme' : 'Switch to dark theme'}
              title={theme.dark ? 'Light theme' : 'Dark theme'}
            >
              {theme.dark ? (
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
                </svg>
              )}
            </button>
            {user && (
              <div className="hidden items-center gap-1 sm:flex">
                <NavLink to="/history" className={({ isActive }) => cx('rounded-md px-2.5 py-1.5 text-sm', isActive ? 'text-brand' : 'text-ink-2 hover:text-ink')}>
                  History
                </NavLink>
                <NavLink to="/profile" className={({ isActive }) => cx('max-w-40 truncate rounded-md px-2.5 py-1.5 text-sm', isActive ? 'text-brand' : 'text-ink-2 hover:text-ink')} title={user.email}>
                  {user.displayName}
                </NavLink>
                <button
                  type="button"
                  className="rounded-md px-2.5 py-1.5 text-sm text-ink-2 hover:bg-surface-2 hover:text-ink"
                  onClick={() => logout.mutate(undefined, { onSettled: () => navigate('/login') })}
                >
                  Sign out
                </button>
              </div>
            )}
            <button
              type="button"
              className="rounded-md p-2 text-ink-2 hover:bg-surface-2 xl:hidden"
              aria-expanded={menuOpen}
              aria-controls="mobile-nav"
              aria-label="Menu"
              onClick={() => setMenuOpen((o) => !o)}
            >
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d={menuOpen ? 'M6 6l12 12M18 6L6 18' : 'M4 6h16M4 12h16M4 18h16'} />
              </svg>
            </button>
          </div>
        </div>
        {menuOpen && (
          <nav id="mobile-nav" aria-label="Main" className="border-t border-line px-4 py-2 xl:hidden">
            <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">
              {[...links, { to: '/history', label: 'History' }, { to: '/profile', label: 'Profile' }].map((l) => (
                <NavLink
                  key={l.to}
                  to={l.to}
                  end={'end' in l ? l.end : undefined}
                  className={({ isActive }) => cx('rounded-md px-3 py-2 text-sm', isActive ? 'bg-brand-soft text-brand' : 'text-ink-2 hover:bg-surface-2')}
                >
                  {l.label}
                </NavLink>
              ))}
              {user && (
                <button type="button" className="rounded-md px-3 py-2 text-left text-sm text-ink-2 hover:bg-surface-2" onClick={() => logout.mutate(undefined, { onSettled: () => navigate('/login') })}>
                  Sign out
                </button>
              )}
            </div>
          </nav>
        )}
      </header>

      {touchOnly && !keyboardNoticeHidden && (
        <div className="border-b border-warn/30 bg-warn-soft px-4 py-2 text-sm text-ink">
          <div className="mx-auto flex max-w-7xl items-start justify-between gap-3">
            <p>
              <strong>A physical keyboard is needed.</strong> The RSSB tests are taken on a computer keyboard (DevLys 010 for Hindi). Lessons and results work on this
              device, but timed typing and Word/Excel tests should be practised on a computer.
            </p>
            <button
              type="button"
              className="shrink-0 text-ink-2 underline"
              onClick={() => {
                sessionStorage.setItem('ldc.kbNotice', '1')
                setKeyboardNoticeHidden(true)
              }}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <main id="main" className="mx-auto w-full max-w-7xl flex-1 px-4 py-6">
        <Outlet />
      </main>

      <footer className="border-t border-line bg-surface py-4 text-xs text-ink-3">
        <div className="mx-auto flex max-w-7xl flex-wrap justify-between gap-2 px-4">
          <p>
            LDC Practice Lab is an independent practice tool. It is <strong>not affiliated with, endorsed by or connected to</strong> the Rajasthan Staff Selection Board (RSSB). Always
            follow the board's official notifications and instructions.
          </p>
          <p>
            <NavLink to="/about" className="underline hover:text-ink">
              Sources &amp; exam rules
            </NavLink>
          </p>
        </div>
      </footer>
    </div>
  )
}

/** Bare layout for sign-in pages and full-screen exam screens. */
export function BareLayout() {
  return (
    <div className="flex min-h-full flex-col">
      <main id="main" className="flex-1">
        <Outlet />
      </main>
    </div>
  )
}
