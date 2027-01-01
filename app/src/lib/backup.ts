import { backupSchema, type Data, dueDates, MAX_EXPENSES } from './data'
import { today } from './dates'
import { getSetting, load, replaceAll, setSetting, toBackup } from './store'
import { windowsBackupFolder } from './windows-app'

const WEEK = 7 * 24 * 60 * 60 * 1000
const MAX_FILE = 100 * 1024 * 1024
const KEPT = 30
const DAILY_NAME = /^expense-tracker-\d{4}-\d\d-\d\d(-smaller)?\.json$/

/** iPhones and iPads, including iPads that say they are a Mac. */
export const onAppleTouch =
  /iPhone|iPad/.test(navigator.userAgent) ||
  (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)

/** Gives the user a file. False when they changed their mind. */
export async function saveFile(content: BlobPart, name: string, type: string) {
  const file = new File([content], name, { type })
  // Installed apps on iPhone can't download, but their share sheet has "Save to Files".
  if (onAppleTouch && navigator.canShare?.({ files: [file] }))
    try {
      await navigator.share({ files: [file] })
      return true
    } catch (error) {
      if ((error as Error).name === 'AbortError') return false
      throw new Error('The share sheet could not open. Try again.', {
        cause: error,
      })
    }
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
  return true
}

/** The backup's text, and the moment it was read so later changes still count as not backed up. */
async function currentBackup() {
  const readAt = Date.now()
  const data = await load(today())
  return { readAt, data, text: JSON.stringify(toBackup(data)) }
}

export async function saveBackup() {
  const { readAt, text } = await currentBackup()
  if (
    await saveFile(text, `expense-tracker-${today()}.json`, 'application/json')
  )
    await setSetting('backedUpAt', readAt)
}

/** Checks the whole file before anything is replaced. */
export async function readBackup(file: File): Promise<Data> {
  if (file.size > MAX_FILE) throw new Error('That file is too large.')
  let json: unknown
  try {
    json = JSON.parse(await file.text())
  } catch {
    throw new Error('That file is not a backup from this app.')
  }
  const result = backupSchema.safeParse(json)
  if (result.success) {
    const { data } = result.data
    // Repeats add their missed expenses at once, which a damaged file could turn into millions.
    let total = data.expenses.length
    for (const repeat of data.repeats) {
      total += dueDates(repeat, today()).length
      if (total > MAX_EXPENSES)
        throw new Error('That backup has too many expenses.')
    }
    return data
  }
  const { app, version } = Object(json)
  throw new Error(
    app === 'expense-tracker' && version > 1
      ? 'That backup comes from a newer version of the app. Update the app, then try again.'
      : 'That file is not a backup from this app, or it is damaged. Nothing was changed.'
  )
}

export async function undoRestore() {
  const replaced = await getSetting('replaced')
  if (replaced) await replaceAll(replaced.data)
}

export const canPickFolder = 'showDirectoryPicker' in window

export async function chooseFolder() {
  let folder: FileSystemDirectoryHandle
  try {
    folder = await window.showDirectoryPicker({
      id: 'backups',
      mode: 'readwrite',
      startIn: 'documents',
    })
  } catch (error) {
    if ((error as Error).name === 'AbortError') return
    throw error
  }
  await writeDaily(folder)
  await setSetting('folder', folder)
}

export const stopFolder = () => setSetting('folder', undefined)

/** Must be called from a click, because the browser may ask the user. */
export async function allowFolder() {
  const folder = await getSetting('folder')
  if ((await folder?.requestPermission({ mode: 'readwrite' })) === 'granted')
    await writeDaily(folder!)
}

/** One file a day. Later changes on the same day replace that day's file. */
async function writeDaily(folder: FileSystemDirectoryHandle) {
  const { readAt, data, text } = await currentBackup()
  // An app that has just been reinstalled must not replace today's good backup with nothing.
  if (data.expenses.length + data.repeats.length + data.budgets.length === 0)
    return
  const name = `expense-tracker-${today()}`
  const earlier = await folder
    .getFileHandle(`${name}.json`)
    .then((handle) => handle.getFile())
    .catch((error: Error) => {
      if (error.name !== 'NotFoundError') throw error
    })
  // After reinstalling or restoring the wrong file, today's larger backup is the one to keep.
  const shrunk = earlier && earlier.size > 2 * new Blob([text]).size
  const file = await folder.getFileHandle(
    `${name}${shrunk ? '-smaller' : ''}.json`,
    { create: true }
  )
  // The old content stays until close() has written the new one completely.
  const writer = await file.createWritable()
  await writer.write(text)
  await writer.close()
  await setSetting('backedUpAt', readAt)

  const names: string[] = []
  for await (const name of folder.keys())
    if (DAILY_NAME.test(name)) names.push(name)
  for (const name of names.sort().slice(0, -KEPT))
    await folder.removeEntry(name)
}

/** Writes the daily backup if something changed, then says how the backups are doing. */
export async function backupStatus() {
  const folder =
    (await windowsBackupFolder) ??
    (canPickFolder ? await getSetting('folder') : undefined)
  const unsaved = async () =>
    ((await getSetting('changedAt')) ?? 0) >
    ((await getSetting('backedUpAt')) ?? 0)

  let folderState: 'off' | 'ok' | 'blocked' | 'failed' = 'off'
  if (folder) {
    folderState = 'blocked'
    const permission = await folder.queryPermission({ mode: 'readwrite' })
    if (permission === 'granted')
      try {
        if (await unsaved()) await writeDaily(folder)
        folderState = 'ok'
      } catch {
        // The folder was moved or its drive is unplugged.
        folderState = 'failed'
      }
  }

  const backedUpAt = await getSetting('backedUpAt')
  const since = backedUpAt ?? (await getSetting('startedAt')) ?? 0
  return {
    folder: folder?.name,
    folderState,
    backedUpAt,
    overdue: (await unsaved()) && Date.now() - since > WEEK,
    canUndo: !!(await getSetting('replaced')),
  }
}
