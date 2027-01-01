import { z } from 'zod'
import { addMonths, isMonth } from './dates'
import { CURRENCIES } from './money'

// Everything the app knows, and the rules for reading it. Nothing here touches storage.
// Stored amounts are whole hundredths, so adding them up is exact. What the screens get is in units.

export const PAYMENT_METHODS = [
  { value: 'Card', label: 'Card' },
  { value: 'Cash', label: 'Cash' },
  { value: 'BankTransfer', label: 'Bank transfer' },
  { value: 'Upi', label: 'UPI' },
  { value: 'Wallet', label: 'Wallet' },
  { value: 'Other', label: 'Other' },
] as const
export const paymentLabel = (value: string) =>
  PAYMENT_METHODS.find((m) => m.value === value)?.label ?? value

export const MAX_EXPENSES = 200_000

const id = z.string().min(1).max(100)
const cents = z.int().min(1).max(99_999_999_999_999)
const currency = z.string().refine((value) => CURRENCIES.includes(value))
const date = z.iso
  .date()
  .refine((value) => value >= '1970-01-01' && value <= '2100-12-31')
const money = {
  amount: cents,
  currency,
  categoryId: id,
  paymentMethod: z.enum(PAYMENT_METHODS.map((m) => m.value)),
  note: z.string().max(500).nullable(),
}

export const categorySchema = z.object({
  id,
  name: z.string().trim().min(1).max(50),
})
export const expenseSchema = z.object({
  id,
  ...money,
  date,
  createdAt: z.int().min(0),
})
/** More than a weekly repeat reaches between 1970 and 2100. Keeps dates from a damaged file within four-digit years. */
const MAX_DONE = 7_000
/** Applies from its month until the next one for that category and currency. Null means stopped. */
export const budgetSchema = z.object({
  id,
  categoryId: id,
  currency,
  month: z.string().refine(isMonth),
  amount: cents.nullable(),
})
export const repeatSchema = z.object({
  id,
  ...money,
  every: z.enum(['week', 'month', 'year']),
  start: date,
  end: date.nullable(),
  /** How many of its dates have already become expenses. */
  done: z.int().min(0).max(MAX_DONE),
})

export type Category = z.infer<typeof categorySchema>
export type StoredExpense = z.infer<typeof expenseSchema>
export type StoredBudget = z.infer<typeof budgetSchema>
export type Repeat = z.infer<typeof repeatSchema>
export type Every = Repeat['every']

const dataSchema = z
  .object({
    defaultCurrency: currency.nullable(),
    categories: z.array(categorySchema).max(1_000),
    expenses: z.array(expenseSchema).max(MAX_EXPENSES),
    budgets: z.array(budgetSchema).max(50_000),
    repeats: z.array(repeatSchema).max(1_000),
  })
  .refine((data) => {
    const known = new Set(data.categories.map((c) => c.id))
    const lists: { id: string; categoryId: string }[][] = [
      data.expenses,
      data.budgets,
      data.repeats,
    ]
    return (
      lists.every(
        (rows) =>
          unique(rows, (r) => r.id) &&
          rows.every((r) => known.has(r.categoryId))
      ) &&
      unique(data.categories, (c) => c.id) &&
      unique(data.categories, (c) => sameName(c.name)) &&
      unique(data.budgets, (b) => `${budgetKey(b)} ${b.month}`)
    )
  })
export type Data = z.infer<typeof dataSchema>

export const backupSchema = z.object({
  app: z.literal('expense-tracker'),
  version: z.literal(1),
  savedAt: z.iso.datetime(),
  data: dataSchema,
})
export type Backup = z.infer<typeof backupSchema>

function unique<T>(rows: T[], key: (row: T) => string) {
  return new Set(rows.map(key)).size === rows.length
}

/** Two names that differ only in capitals or outer spaces are the same category. */
export const sameName = (name: string) => name.trim().toLowerCase()

export const budgetKey = (b: { categoryId: string; currency: string }) =>
  `${b.categoryId} ${b.currency}`

export const toCents = (amount: number | string) =>
  Math.round(Number(amount) * 100)
const toUnits = (amount: number) => amount / 100

const { compare } = new Intl.Collator(undefined, { sensitivity: 'base' })
const sum = (rows: { amount: number }[]) =>
  rows.reduce((total, row) => total + row.amount, 0)

const namesOf = (data: Data) =>
  new Map(data.categories.map((c) => [c.id, c.name]))

export function listCategories(data: Data) {
  const counts = new Map<string, number>()
  for (const e of data.expenses)
    counts.set(e.categoryId, (counts.get(e.categoryId) ?? 0) + 1)
  return data.categories
    .map((c) => ({ ...c, expenseCount: counts.get(c.id) ?? 0 }))
    .sort((a, b) => compare(a.name, b.name))
}
export type CategoryView = ReturnType<typeof listCategories>[number]

/** Currencies that have been spent in, most used first. */
export function usedCurrencies(data: Data) {
  const counts = new Map<string, number>()
  for (const e of data.expenses)
    counts.set(e.currency, (counts.get(e.currency) ?? 0) + 1)
  return [...counts]
    .sort(([a, x], [b, y]) => y - x || compare(a, b))
    .map(([code]) => code)
}

/** The expenses matching the filters in the address bar, in the order it asks for. */
export function listExpenses(data: Data, filter: URLSearchParams) {
  const names = namesOf(data)
  const nameOf = (e: StoredExpense) => names.get(e.categoryId) ?? ''
  const search = filter.get('search')?.trim().toLowerCase()
  const from = filter.get('from')
  const to = filter.get('to')
  const equal = (['categoryId', 'paymentMethod', 'currency'] as const).filter(
    (key) => filter.get(key)
  )

  const sort = filter.get('sort')
  const direction = filter.get('descending') === 'false' ? 1 : -1
  const order = (a: StoredExpense, b: StoredExpense) =>
    sort === 'Amount'
      ? a.amount - b.amount
      : sort === 'Category'
        ? compare(nameOf(a), nameOf(b))
        : compareText(a.date, b.date)

  return data.expenses
    .filter(
      (e) =>
        equal.every((key) => e[key] === filter.get(key)) &&
        (!from || e.date >= from) &&
        (!to || e.date <= to) &&
        (!search ||
          e.note?.toLowerCase().includes(search) ||
          nameOf(e).toLowerCase().includes(search))
    )
    .sort(
      (a, b) =>
        direction * order(a, b) ||
        compareText(b.date, a.date) ||
        b.createdAt - a.createdAt ||
        compareText(a.id, b.id)
    )
    .map((e) => ({
      ...e,
      amount: toUnits(e.amount),
      categoryName: nameOf(e),
    }))
}
export type Expense = ReturnType<typeof listExpenses>[number]

const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

export function dashboard(data: Data, month: string, code: string) {
  const inMonth = (m: string) =>
    data.expenses.filter((e) => e.currency === code && e.date.startsWith(m))
  const current = inMonth(month)
  const names = namesOf(data)
  const byCategory = new Map<string, number>()
  for (const e of current)
    byCategory.set(e.categoryId, (byCategory.get(e.categoryId) ?? 0) + e.amount)
  const trend = [-5, -4, -3, -2, -1, 0].map((offset) => {
    const m = addMonths(month, offset)
    return { month: m, total: toUnits(sum(inMonth(m))) }
  })
  return {
    total: trend[5].total,
    previousTotal: trend[4].total,
    count: current.length,
    byCategory: [...byCategory]
      .map(([categoryId, spent]) => ({
        categoryId,
        name: names.get(categoryId) ?? '',
        total: toUnits(spent),
      }))
      .sort((a, b) => b.total - a.total || compare(a.name, b.name)),
    trend,
  }
}
export type Dashboard = ReturnType<typeof dashboard>

/** The record that decides each category and currency's budget in a month, stopped ones included. */
export function budgetsInForce(budgets: StoredBudget[], month: string) {
  const latest = new Map<string, StoredBudget>()
  for (const b of budgets) {
    const found = latest.get(budgetKey(b))
    if (b.month <= month && (!found || b.month > found.month))
      latest.set(budgetKey(b), b)
  }
  return latest
}

export function listBudgets(data: Data, month: string) {
  const names = namesOf(data)
  const spent = new Map<string, number>()
  for (const e of data.expenses)
    if (e.date.startsWith(month))
      spent.set(budgetKey(e), (spent.get(budgetKey(e)) ?? 0) + e.amount)

  return [...budgetsInForce(data.budgets, month).values()]
    .flatMap((b) => {
      if (b.amount === null) return []
      const used = spent.get(budgetKey(b)) ?? 0
      return {
        ...b,
        categoryName: names.get(b.categoryId) ?? '',
        amount: toUnits(b.amount),
        spent: toUnits(used),
        status: budgetStatus(used, b.amount),
      }
    })
    .sort(
      (a, b) =>
        compare(a.categoryName, b.categoryName) ||
        compare(a.currency, b.currency)
    )
}
export type Budget = ReturnType<typeof listBudgets>[number]

export const budgetStatus = (spent: number, amount: number) =>
  spent > amount ? 'Over' : spent * 10 >= amount * 8 ? 'Warning' : 'Ok'

/**
 * The nth date of a repeat. Always counted from the start, so a repeat on the 31st uses the last day
 * of a short month and then goes back to the 31st.
 */
function occurrence(
  { start, every }: Pick<Repeat, 'start' | 'every'>,
  n: number
) {
  const [year, month, day] = start.split('-').map(Number)
  if (every === 'week') return utcDate(year, month - 1, day + 7 * n)
  const target = month - 1 + n * (every === 'year' ? 12 : 1)
  const lastDay = new Date(Date.UTC(year, target + 1, 0)).getUTCDate()
  return utcDate(year, target, Math.min(day, lastDay))
}
const utcDate = (year: number, month: number, day: number) =>
  new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10)

type Schedule = Pick<Repeat, 'start' | 'every' | 'end' | 'done'>

/** The next date that has not been added yet, or null when the repeat has ended. */
export function nextDate(repeat: Schedule) {
  const next = occurrence(repeat, repeat.done)
  return repeat.end && next > repeat.end ? null : next
}

/** The dates up to and including today that still have to be added. */
export function dueDates(repeat: Schedule, today: string) {
  const dates: string[] = []
  for (let done = repeat.done; ; done++) {
    const next = nextDate({ ...repeat, done })
    if (!next || next > today) return dates
    dates.push(next)
  }
}

export function listRepeats(data: Data) {
  const names = namesOf(data)
  return data.repeats
    .map((r) => ({
      ...r,
      amount: toUnits(r.amount),
      categoryName: names.get(r.categoryId) ?? '',
      next: nextDate(r),
    }))
    .sort(
      (a, b) =>
        compareText(a.next ?? '9999', b.next ?? '9999') ||
        compare(a.categoryName, b.categoryName)
    )
}
export type RepeatView = ReturnType<typeof listRepeats>[number]

/** Quotes user text, first stopping spreadsheets from running it as a formula. */
export function csvText(value: string | null) {
  const text = value ?? ''
  // After a semicolon too, because Excel splits cells there in many countries.
  const safe = text.replace(/(^|;)(?=\s*[=+\-@])/g, "$1'")
  return `"${safe.replaceAll('"', '""')}"`
}

export function toCsv(expenses: Expense[]) {
  const rows = expenses.map((e) =>
    [
      e.date,
      csvText(e.categoryName),
      e.amount.toFixed(2),
      e.currency,
      e.paymentMethod,
      csvText(e.note),
    ].join(',')
  )
  const heading = 'Date,Category,Amount,Currency,Payment method,Note'
  // Excel needs the byte order mark to read the file as UTF-8.
  return `\uFEFF${[heading, ...rows].join('\r\n')}\r\n`
}
