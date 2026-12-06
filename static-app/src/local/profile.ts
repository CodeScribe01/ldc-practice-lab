/**
 * The candidate's name and preferences, kept in localStorage (small, read synchronously at start-up).
 * There are no accounts: this browser profile is the candidate. The shape matches the full application's `Me`
 * response so the shared pages keep working.
 */
import type { Me, Profile } from '../lib/types.ts'

const KEY = 'ldc.static.profile'

export interface LocalProfile {
  displayName: string
  createdAt: string
  profile: Profile
}

const defaults = (): LocalProfile => ({
  displayName: 'Candidate',
  createdAt: new Date().toISOString(),
  profile: {
    category: null,
    applyRelaxation: false,
    preferredLanguage: 'en',
    theme: 'system',
    dailyGoalMinutes: 30,
    hindiFontConfirmed: false,
  },
})

export function loadProfile(): LocalProfile {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const p = JSON.parse(raw) as Partial<LocalProfile>
      const d = defaults()
      return { displayName: p.displayName || d.displayName, createdAt: p.createdAt ?? d.createdAt, profile: { ...d.profile, ...p.profile } }
    }
  } catch {
    /* unreadable: fall back to defaults */
  }
  const d = defaults()
  saveProfile(d)
  return d
}

export function saveProfile(p: LocalProfile) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p))
  } catch {
    /* storage full or disabled: preferences then last for this visit only */
  }
}

export function toMe(p: LocalProfile): Me {
  return { authenticated: true, id: 'local', email: '', displayName: p.displayName, roles: ['Candidate'], createdAt: p.createdAt, profile: p.profile }
}

const CATEGORIES = ['GEN', 'EWS', 'OBC', 'MBC', 'SC', 'ST']

/** PUT /profile: same validation as the API's profile endpoint. */
export function updateProfile(body: Partial<Profile> & { displayName?: string }): Me {
  const cur = loadProfile()
  const next: LocalProfile = { ...cur, profile: { ...cur.profile } }
  if (typeof body.displayName === 'string' && body.displayName.trim()) next.displayName = body.displayName.trim().slice(0, 80)
  if (body.category !== undefined) next.profile.category = body.category && CATEGORIES.includes(body.category) ? body.category : null
  if (typeof body.applyRelaxation === 'boolean') next.profile.applyRelaxation = body.applyRelaxation
  if (body.preferredLanguage === 'hi' || body.preferredLanguage === 'en') next.profile.preferredLanguage = body.preferredLanguage
  if (body.theme === 'system' || body.theme === 'light' || body.theme === 'dark') next.profile.theme = body.theme
  if (typeof body.dailyGoalMinutes === 'number' && body.dailyGoalMinutes >= 5 && body.dailyGoalMinutes <= 600) next.profile.dailyGoalMinutes = Math.round(body.dailyGoalMinutes)
  if (typeof body.hindiFontConfirmed === 'boolean') next.profile.hindiFontConfirmed = body.hindiFontConfirmed
  saveProfile(next)
  return toMe(next)
}
