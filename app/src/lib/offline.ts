import { toast } from 'sonner'
import { inWindowsApp } from './windows-app'

/** Keeps a copy of the app's own files, so that it opens without internet. */
export function startOffline() {
  // The Windows app brings its files along, so a stored copy would only delay updates.
  if (!import.meta.env.PROD || inWindowsApp || !('serviceWorker' in navigator))
    return

  let updating = false
  // On the first visit the worker takes over a page that already has the latest version.
  let hadWorker = !!navigator.serviceWorker.controller
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (updating) return location.reload()
    if (hadWorker)
      toast('The app was updated in another window', {
        id: 'update',
        duration: Infinity,
        action: { label: 'Reload', onClick: () => location.reload() },
      })
    hadWorker = true
  })

  void navigator.serviceWorker.register('/sw.js').then((registration) => {
    const offerUpdate = () => {
      // Without a controller this is the first visit, which already has the latest version.
      if (!registration.waiting || !navigator.serviceWorker.controller) return
      toast('A new version is ready', {
        id: 'update',
        duration: Infinity,
        action: {
          label: 'Update',
          onClick: () => {
            updating = true
            registration.waiting?.postMessage('update')
          },
        },
      })
    }
    offerUpdate()
    registration.addEventListener('updatefound', () => {
      const worker = registration.installing
      worker?.addEventListener('statechange', offerUpdate)
    })
    // An installed app can stay open for days.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible')
        registration.update().catch(() => {})
    })
  })
}
