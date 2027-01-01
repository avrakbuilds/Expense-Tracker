/** What the Windows app (see desktop/) adds to the page. Missing in a browser. */
type WebView = EventTarget & { postMessage: (message: string) => void }
type FolderEvent = Event & { additionalObjects: [FileSystemDirectoryHandle] }

const webview =
  typeof window === 'undefined'
    ? undefined
    : (window as { chrome?: { webview?: WebView } }).chrome?.webview

export const inWindowsApp = !!webview

/** The app's own backup folder, so that nobody has to choose one or allow it again at each start. */
export const windowsBackupFolder =
  webview &&
  new Promise<FileSystemDirectoryHandle>((resolve) => {
    webview.addEventListener(
      'message',
      (event) => resolve((event as FolderEvent).additionalObjects[0]),
      { once: true }
    )
    webview.postMessage('backups')
  })
