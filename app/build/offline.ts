import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { type Plugin } from 'vite'

// Inline styles are needed by the chart and popover libraries. Scripts and connections are limited to
// the app's own files, so nothing can send the data anywhere.
const POLICY =
  "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; " +
  "base-uri 'none'; form-action 'none'"

/** Adds the Content Security Policy and a service worker that stores the built files for offline use. */
export function offline(): Plugin {
  return {
    name: 'offline',
    apply: 'build',
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: POLICY },
        injectTo: 'head-prepend',
      },
    ],
    generateBundle: {
      // After Vite has added index.html.
      order: 'post',
      handler(_options, bundle) {
        const hash = createHash('sha256')
        const files = ['/']
        for (const file of Object.values(bundle)) {
          hash.update(file.type === 'chunk' ? file.code : file.source)
          if (file.fileName !== 'index.html') files.push(`/${file.fileName}`)
        }
        for (const name of readdirSync('public')) {
          hash.update(readFileSync(`public/${name}`))
          files.push(`/${name}`)
        }
        this.emitFile({
          type: 'asset',
          fileName: 'sw.js',
          source: worker(hash.digest('hex').slice(0, 12), files),
        })
        // For hosts that read this file. A page can't forbid being framed by itself.
        this.emitFile({
          type: 'asset',
          fileName: '_headers',
          source: [
            '/*',
            `  Content-Security-Policy: ${POLICY}; frame-ancestors 'none'`,
            '  X-Content-Type-Options: nosniff',
            '  Referrer-Policy: no-referrer',
            '  Strict-Transport-Security: max-age=31536000',
            '',
          ].join('\n'),
        })
      },
    },
  }
}

const worker = (
  version: string,
  files: string[]
) => `const NAME = 'app-${version}'
const FILES = ${JSON.stringify(files)}

// A failed download rejects the whole install, so a half-stored version is never used.
addEventListener('install', (event) =>
  event.waitUntil(
    caches
      .open(NAME)
      .then((cache) =>
        cache.addAll(FILES.map((url) => new Request(url, { cache: 'reload' })))
      )
  )
)

addEventListener('activate', (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name.startsWith('app-') && name !== NAME)
            .map((name) => caches.delete(name))
        )
      )
      .then(() => clients.claim())
  )
)

addEventListener('message', (event) => {
  if (event.data === 'update') skipWaiting()
})

addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin)
    return
  event.respondWith(
    caches
      .open(NAME)
      .then((cache) => cache.match(request.mode === 'navigate' ? '/' : request, {
          // Some servers mark files as different for each origin, which would hide the stored ones.
          ignoreVary: true,
        }))
      .then((found) => found ?? fetch(request))
  )
})
`
