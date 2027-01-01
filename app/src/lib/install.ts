import { useSyncExternalStore } from 'react'
import { onAppleTouch } from './backup'

/** Chrome and Edge send this once, early, when the app can be installed. */
type InstallEvent = Event & { prompt: () => Promise<unknown> }

let offer: InstallEvent | undefined
const listeners = new Set<() => void>()
const setOffer = (next: InstallEvent | undefined) => {
  offer = next
  listeners.forEach((listener) => listener())
}

addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault()
  setOffer(event as InstallEvent)
})
addEventListener('appinstalled', () => setOffer(undefined))

const installed = matchMedia('(display-mode: standalone)').matches

export function useInstall() {
  const event = useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => offer
  )
  return {
    onAppleTouch: onAppleTouch && !installed,
    install:
      event &&
      (() => {
        // The browser allows each offer to be used once.
        void event.prompt()
        setOffer(undefined)
      }),
  }
}
