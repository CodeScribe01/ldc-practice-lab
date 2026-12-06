// Serves a production build the way GitHub Pages serves a project site, to test it locally:
//   - files are served under the base path (default /ldc-practice-lab/);
//   - a folder serves its index.html;
//   - any other path gets 404.html with status 404 (the copy of the app that makes deep links and refreshes work).
//
//   node scripts/serve-pages.mjs [dist-folder] [port] [base-path]
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, normalize, resolve, sep } from 'node:path'

const root = resolve(process.argv[2] ?? 'dist')
const port = Number(process.argv[3] ?? 4199)
const base = (process.argv[4] ?? '/ldc-practice-lab/').replace(/\/?$/, '/')

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
}

async function file(path) {
  try {
    const s = await stat(path)
    if (s.isDirectory()) return file(join(path, 'index.html'))
    return s.isFile() ? path : null
  } catch {
    return null
  }
}

function send(res, status, path) {
  res.writeHead(status, { 'Content-Type': types[extname(path)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' })
  createReadStream(path).pipe(res)
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost')
  let pathname
  try {
    pathname = decodeURIComponent(url.pathname)
  } catch {
    pathname = url.pathname
  }
  if (pathname === base.slice(0, -1)) {
    res.writeHead(301, { Location: base })
    return res.end()
  }
  if (pathname.startsWith(base)) {
    const target = normalize(join(root, pathname.slice(base.length)))
    const found = (target === root || target.startsWith(root + sep)) && (await file(target))
    if (found) return send(res, 200, found)
    const notFound = await file(join(root, '404.html'))
    if (notFound) return send(res, 404, notFound)
  }
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
  res.end('Not found')
}).listen(port, () => console.log(`Serving ${root} at http://localhost:${port}${base}`))
