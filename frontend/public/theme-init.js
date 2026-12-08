// Apply the saved theme and appearance before first paint (no flash). A separate file, so the Content-Security-Policy
// needs no inline script. Keep the appearance part in step with src/lib/appearance.ts.
try {
  var root = document.documentElement
  var t = localStorage.getItem('ldc.theme') || 'system'
  var dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  if (dark) root.classList.add('dark')

  var a = {}
  try {
    a = JSON.parse(localStorage.getItem('ldc.appearance') || '{}') || {}
  } catch {}
  var one = function (v, allowed, d) {
    return allowed.indexOf(v) >= 0 ? v : d
  }
  root.dataset.brightness = String(one(a.brightness, [0, 1, 2, 3, 4], 2))
  root.dataset.accent = one(a.accent, ['indigo', 'teal', 'blue', 'violet', 'graphite'], 'indigo')
  root.dataset.text = one(a.textSize, ['small', 'default', 'large', 'larger'], 'default')
  root.dataset.density = one(a.density, ['comfortable', 'compact'], 'comfortable')
  root.dataset.sidebar = one(a.sidebar, ['dark', 'light'], 'dark')
  root.dataset.motion = one(a.motion, ['system', 'reduce'], 'system')
} catch {}
