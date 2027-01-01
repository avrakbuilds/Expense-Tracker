import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

let store: typeof import('./store')
let backup: typeof import('./backup')
const files = new Map<string, string>()
let permission = 'granted'

/** A folder in memory. It is fetched through a stub, because the database here can't store functions. */
const folder = {
  name: 'Backups',
  queryPermission: async () => permission,
  requestPermission: async () => (permission = 'granted'),
  keys: async function* () {
    yield* [...files.keys()]
  },
  removeEntry: async (name: string) => void files.delete(name),
  getFileHandle: async (name: string, options?: { create: boolean }) => {
    if (!options?.create && !files.has(name))
      throw new DOMException('No such file', 'NotFoundError')
    return {
      getFile: async () => new File([files.get(name)!], name),
      createWritable: async () => ({
        write: async (text: string) => void files.set(name, text),
        close: async () => {},
      }),
    }
  },
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2027, 2, 15, 12) })
  vi.stubGlobal('window', { showDirectoryPicker: async () => folder })
  globalThis.indexedDB = new IDBFactory()
  files.clear()
  permission = 'granted'
  vi.resetModules()
  store = await import('./store')
  const { getSetting, setSetting } = store
  let chosen: unknown
  vi.doMock('./store', () => ({
    ...store,
    getSetting: (key: 'folder') => (key === 'folder' ? chosen : getSetting(key)), // prettier-ignore
    setSetting: async (key: 'folder', value: undefined) =>
      key === 'folder' ? (chosen = value) : setSetting(key, value),
  }))
  backup = await import('./backup')
})
afterEach(() => {
  vi.doUnmock('./store')
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function spend(amount = 100) {
  const [category] = (await store.load('2027-03-15')).categories
  await store.saveExpense({
    amount,
    currency: 'USD',
    date: '2027-03-01',
    categoryId: category.id,
    paymentMethod: 'Cash',
    note: null,
  })
}
const later = (days: number) => vi.setSystemTime(Date.now() + days * 86_400_000)

it('reminds after a week, and only when something changed', async () => {
  later(8)
  expect((await backup.backupStatus()).overdue).toBe(false)
  await spend()
  expect((await backup.backupStatus()).overdue).toBe(false)
  later(8)
  expect((await backup.backupStatus()).overdue).toBe(true)
})

it('saves to the folder once a day when something changed, and keeps 30', async () => {
  files.set('my notes.txt', 'mine')
  await backup.chooseFolder()
  expect([...files.keys()]).toEqual(['my notes.txt'])

  for (let day = 1; day <= 32; day++) {
    later(1)
    await spend(day)
    expect((await backup.backupStatus()).folderState).toBe('ok')
  }
  const names = [...files.keys()]
  expect(names).toHaveLength(31)
  expect(names).toContain('my notes.txt')
  expect(names).not.toContain('expense-tracker-2027-03-17.json')

  later(1)
  await backup.backupStatus()
  expect(files.size).toBe(31)

  const saved = new File([files.get(names.at(-1)!)!], 'backup.json')
  expect((await backup.readBackup(saved)).expenses).toHaveLength(32)
})

it('keeps the larger backup when the app suddenly has much less', async () => {
  const good = 'x'.repeat(50_000)
  files.set('expense-tracker-2027-03-15.json', good)
  await spend()
  await backup.chooseFolder()
  expect(files.get('expense-tracker-2027-03-15.json')).toBe(good)
  expect(files.has('expense-tracker-2027-03-15-smaller.json')).toBe(true)
})

it('says when the folder needs permission again', async () => {
  await spend()
  await backup.chooseFolder()
  later(1)
  await spend()
  permission = 'prompt'
  expect((await backup.backupStatus()).folderState).toBe('blocked')
  expect(files.size).toBe(1)
  await backup.allowFolder()
  expect(files.size).toBe(2)
  expect((await backup.backupStatus()).folderState).toBe('ok')
})

it('says when the folder can not be used any more', async () => {
  await backup.chooseFolder()
  await spend()
  vi.spyOn(folder, 'getFileHandle').mockRejectedValueOnce(new Error('gone'))
  expect((await backup.backupStatus()).folderState).toBe('failed')
  expect((await backup.backupStatus()).folderState).toBe('ok')
})

it('refuses repeats that would break the app', async () => {
  await spend()
  const { categories, ...data } = await store.load('2027-03-15')
  const read = (repeats: object[]) => {
    const file = store.toBackup({ ...data, categories, repeats: [] })
    const text = JSON.stringify({ ...file, data: { ...file.data, repeats } })
    return backup.readBackup(new File([text], 'x.json'))
  }
  const repeat = { id: 'r', categoryId: categories[0].id, amount: 1, currency: 'USD', paymentMethod: 'Cash', note: null, every: 'week', start: '1970-01-01', end: null, done: 0 } // prettier-ignore
  expect((await read([repeat])).repeats).toHaveLength(1)
  await expect(read([{ ...repeat, done: 1e9 }])).rejects.toThrow('damaged')
  const many = Array.from({ length: 100 }, (_, i) => ({
    ...repeat,
    id: `${i}`,
  }))
  await expect(read(many)).rejects.toThrow('too many')
})

it('explains why a file can not be restored', async () => {
  const read = (text: string) => backup.readBackup(new File([text], 'x.json'))
  await expect(read('hello')).rejects.toThrow('not a backup')
  await expect(read('null')).rejects.toThrow('not a backup')
  await expect(read('{"app":"expense-tracker","version":2}')).rejects.toThrow(
    'newer version'
  )
})
