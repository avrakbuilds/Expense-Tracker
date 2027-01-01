import {
  type DBSchema,
  type IDBPDatabase,
  type IDBPTransaction,
  openDB,
} from 'idb'
import {
  type Backup,
  budgetSchema,
  budgetsInForce,
  budgetKey,
  type Category,
  categorySchema,
  type Data,
  dueDates,
  expenseSchema,
  type Repeat,
  repeatSchema,
  sameName,
  type StoredBudget,
  type StoredExpense,
} from './data'
import { FieldError } from './form-errors'

// Keeps the data in the browser's own database on this device.

type Settings = {
  defaultCurrency: string | null
  /** When the app was first opened, for the first backup reminder. */
  startedAt: number
  changedAt: number
  backedUpAt: number
  folder: FileSystemDirectoryHandle
  /** What the last restore replaced. */
  replaced: Backup
}

interface Tables extends DBSchema {
  categories: { key: string; value: Category }
  expenses: {
    key: string
    value: StoredExpense
    indexes: { categoryId: string }
  }
  budgets: { key: string; value: StoredBudget }
  repeats: { key: string; value: Repeat }
  settings: { key: string; value: Settings[keyof Settings] }
}

const TABLES = ['categories', 'expenses', 'budgets', 'repeats'] as const
const STORES = [...TABLES, 'settings'] as const
type Write = IDBPTransaction<Tables, typeof STORES, 'readwrite'>

const STARTER_CATEGORIES = [
  'Groceries', 'Dining out', 'Transport', 'Housing',
  'Utilities', 'Health', 'Entertainment', 'Shopping',
] // prettier-ignore

let opening: Promise<IDBPDatabase<Tables>> | undefined

function open() {
  const forget = () => {
    opening = undefined
  }
  opening ??= openDB<Tables>('expense-tracker', 1, {
    upgrade(db, _from, _to, tx) {
      for (const name of STORES)
        db.createObjectStore(
          name,
          name === 'settings' ? undefined : { keyPath: 'id' }
        )
      tx.objectStore('expenses').createIndex('categoryId', 'categoryId')
      for (const name of STARTER_CATEGORIES)
        tx.objectStore('categories').add({ id: crypto.randomUUID(), name })
      tx.objectStore('settings').add(Date.now(), 'startedAt')
    },
    // A newer version of the app in another window needs this one to let go.
    blocking: (_from, _to, event) => {
      ;(event.target as IDBDatabase).close()
      forget()
    },
    terminated: forget,
  }).catch((error) => {
    forget()
    throw error
  })
  return opening
}

/** Tells the app's other windows that the data changed. */
const channel = new BroadcastChannel('expense-tracker')
export function onOtherWindowChange(listener: () => void) {
  channel.addEventListener('message', listener)
  return () => channel.removeEventListener('message', listener)
}

/** Runs one change completely or not at all. */
async function change<T>(work: (tx: Write) => Promise<T>) {
  const db = await open()
  // Strict waits until the data is really on the disk.
  const tx = db.transaction(STORES, 'readwrite', { durability: 'strict' })
  try {
    const result = await work(tx)
    await tx.objectStore('settings').put(Date.now(), 'changedAt')
    await tx.done
    channel.postMessage('changed')
    return result
  } catch (error) {
    try {
      tx.abort()
    } catch {
      // It has already ended by itself.
    }
    await tx.done.catch(() => {})
    if (error instanceof DOMException && error.name === 'QuotaExceededError')
      throw new Error(
        'This device is out of space, so nothing was saved. Free some up and try again.',
        { cause: error }
      )
    throw error
  }
}

async function readAll(tx: {
  objectStore: Write['objectStore']
}): Promise<Data> {
  const [categories, expenses, budgets, repeats, defaultCurrency] =
    await Promise.all([
      tx.objectStore('categories').getAll(),
      tx.objectStore('expenses').getAll(),
      tx.objectStore('budgets').getAll(),
      tx.objectStore('repeats').getAll(),
      tx.objectStore('settings').get('defaultCurrency'),
    ])
  return {
    defaultCurrency: (defaultCurrency as string | undefined) ?? null,
    categories,
    expenses,
    budgets,
    repeats,
  }
}

/**
 * Reads everything, first adding the repeating expenses that are due by today.
 * shortcut: all expenses are held in memory, read by month if someone reaches about 100,000
 */
export async function load(today: string) {
  const db = await open()
  const repeats = await db.getAll('repeats')
  if (repeats.some((r) => dueDates(r, today).length > 0))
    await change((tx) => addDue(tx, today))
  return readAll(
    db.transaction(STORES) as unknown as Pick<Write, 'objectStore'>
  )
}

/** Adding the expenses and counting them happen together, so two windows can't add one twice. */
async function addDue(tx: Write, today: string) {
  const now = Date.now()
  for (const repeat of await tx.objectStore('repeats').getAll()) {
    const dates = dueDates(repeat, today)
    if (dates.length === 0) continue
    const { categoryId, amount, currency, paymentMethod, note } = repeat
    for (const date of dates)
      tx.objectStore('expenses').add({
        id: crypto.randomUUID(),
        categoryId,
        amount,
        currency,
        paymentMethod,
        note,
        date,
        createdAt: now,
      })
    await tx
      .objectStore('repeats')
      .put({ ...repeat, done: repeat.done + dates.length })
  }
}

async function needCategory(tx: Write, id: string) {
  if (!(await tx.objectStore('categories').getKey(id)))
    throw new FieldError({
      categoryId: 'That category was just deleted. Choose another one.',
    })
}

const gone = (what: string) =>
  new Error(`This ${what} was already deleted in another window.`)

const cleanNote = (note: string | null) => note?.trim() || null

export type ExpenseInput = Omit<StoredExpense, 'id' | 'createdAt'>

/** Adds an expense, or changes the one with the given id. */
export function saveExpense(input: ExpenseInput, id?: string) {
  return change(async (tx) => {
    await needCategory(tx, input.categoryId)
    const store = tx.objectStore('expenses')
    const old = id ? await store.get(id) : undefined
    if (id && !old) throw gone('expense')
    const expense = expenseSchema.parse({
      ...input,
      note: cleanNote(input.note),
      id: id ?? crypto.randomUUID(),
      createdAt: old?.createdAt ?? Date.now(),
    })
    await store.put(expense)
    return expense.id
  })
}

export const deleteExpense = (id: string) =>
  change((tx) => tx.objectStore('expenses').delete(id))

export type RepeatInput = Omit<Repeat, 'id' | 'done'>

/**
 * Adds a repeat, or changes the one with the given id. Expenses it already added stay as they are.
 * `start` is the next date when changing one, and `seen` is its count when the user opened it.
 */
export function saveRepeat(input: RepeatInput, id?: string, seen?: number) {
  return change(async (tx) => {
    await needCategory(tx, input.categoryId)
    const store = tx.objectStore('repeats')
    const old = id ? await store.get(id) : undefined
    if (id && !old) throw gone('repeat')
    // Saving the date shown before would add that day's expense again.
    if (old && seen !== undefined && old.done !== seen)
      throw new Error(
        'This repeat has just added an expense. Close this and open it again.'
      )
    // A new date or interval starts a new count. Anything else keeps the count, and with it the 31st.
    const same =
      old?.every === input.every &&
      dueDates({ ...old, end: null }, input.start)[0] === input.start
    await store.put(
      repeatSchema.parse({
        ...input,
        note: cleanNote(input.note),
        id: id ?? crypto.randomUUID(),
        start: same ? old.start : input.start,
        done: same ? old.done : 0,
      })
    )
  })
}

export const deleteRepeat = (id: string) =>
  change((tx) => tx.objectStore('repeats').delete(id))

/** Adds a category, or renames the one with the given id. */
export function saveCategory(name: string, id?: string) {
  return change(async (tx) => {
    const store = tx.objectStore('categories')
    const all = await store.getAll()
    if (id && !all.some((c) => c.id === id)) throw gone('category')
    if (all.some((c) => c.id !== id && sameName(c.name) === sameName(name)))
      throw new FieldError({
        name: 'You already have a category with that name.',
      })
    await store.put(
      categorySchema.parse({ id: id ?? crypto.randomUUID(), name })
    )
  })
}

export function deleteCategory(id: string) {
  return change(async (tx) => {
    if (await tx.objectStore('expenses').index('categoryId').getKey(id))
      throw new Error('This category has expenses. Move or delete them first.')
    if (
      (await tx.objectStore('repeats').getAll()).some(
        (r) => r.categoryId === id
      )
    )
      throw new Error(
        'This category has a repeating expense. Stop it or change its category first.'
      )
    const budgets = tx.objectStore('budgets')
    for (const b of await budgets.getAll())
      if (b.categoryId === id) await budgets.delete(b.id)
    await tx.objectStore('categories').delete(id)
  })
}

export type BudgetInput = Omit<StoredBudget, 'id' | 'amount'> & {
  amount: number
}

export function addBudget(input: BudgetInput) {
  return change(async (tx) => {
    await needCategory(tx, input.categoryId)
    const all = await tx.objectStore('budgets').getAll()
    const current = budgetsInForce(all, input.month).get(budgetKey(input))
    if (current && current.amount !== null)
      throw new Error(
        'That category already has a budget in this currency for this month.'
      )
    await putBudget(tx, all, input)
  })
}

/** Sets the amount from the given month on. Earlier months keep what they had. */
export function changeBudget(input: BudgetInput) {
  return change(async (tx) => {
    await needCategory(tx, input.categoryId)
    await putBudget(tx, await tx.objectStore('budgets').getAll(), input)
  })
}

/** Ends a budget from the given month on, later amounts included. */
export function stopBudget(input: Omit<BudgetInput, 'amount'>) {
  return change(async (tx) => {
    const store = tx.objectStore('budgets')
    const mine = (await store.getAll()).filter(
      (b) => budgetKey(b) === budgetKey(input)
    )
    for (const b of mine) if (b.month >= input.month) await store.delete(b.id)
    const earlier = mine.filter((b) => b.month < input.month)
    if (earlier.length > 0)
      await putBudget(tx, earlier, { ...input, amount: null })
  })
}

async function putBudget(
  tx: Write,
  all: StoredBudget[],
  input: Omit<StoredBudget, 'id'>
) {
  const same = all.find(
    (b) => budgetKey(b) === budgetKey(input) && b.month === input.month
  )
  await tx
    .objectStore('budgets')
    .put(budgetSchema.parse({ ...input, id: same?.id ?? crypto.randomUUID() }))
}

export const setDefaultCurrency = (code: string | null) =>
  change((tx) => tx.objectStore('settings').put(code, 'defaultCurrency'))

/** Replaces everything, keeping what was there so that it can be brought back. */
export function replaceAll(data: Data) {
  return change(async (tx) => {
    const replaced = toBackup(await readAll(tx))
    for (const name of TABLES) {
      const store = tx.objectStore(name)
      await store.clear()
      await Promise.all(data[name].map((row) => store.put(row as never)))
    }
    const settings = tx.objectStore('settings')
    await settings.put(data.defaultCurrency, 'defaultCurrency')
    await settings.put(replaced, 'replaced')
  })
}

export const toBackup = (data: Data): Backup => ({
  app: 'expense-tracker',
  version: 1,
  savedAt: new Date().toISOString(),
  data,
})

export async function getSetting<K extends keyof Settings>(key: K) {
  return (await open()).get('settings', key) as Promise<Settings[K] | undefined>
}

/** For notes about backups, which don't count as a change to the data. */
export async function setSetting<K extends keyof Settings>(
  key: K,
  value: Settings[K] | undefined
) {
  const db = await open()
  if (value === undefined) await db.delete('settings', key)
  else await db.put('settings', value, key)
}
