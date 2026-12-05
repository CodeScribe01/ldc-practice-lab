// Apply the saved theme before first paint (no flash). A separate file, so the Content-Security-Policy needs no inline script.
try {
  var t = localStorage.getItem('ldc.theme') || 'system'
  var dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  if (dark) document.documentElement.classList.add('dark')
} catch (e) {}
