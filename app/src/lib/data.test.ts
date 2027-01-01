import { describe, expect, it } from 'vitest'
import {
  backupSchema,
  csvText,
  dashboard,
  type Data,
  dueDates,
  listBudgets,
  listCategories,
  listExpenses,
  nextDate,
  type StoredExpense,
  toCents,
  toCsv,
  usedCurrencies,
} from './data'
import { toBackup } from './store'

// The same cases as the API's tests, so the figures match the earlier version of the app.

const CATEGORIES = ['Groceries', 'Transport'].map((name) => ({
  id: name.toLowerCase(),
  name,
}))

let count = 0
const spend = (
  amount: number,
  currency: string,
  date: string,
  categoryId = 'groceries',
  note: string | null = null
): StoredExpense => ({
  id: `e${++count}`,
  amount: toCents(amount),
  currency,
  date,
  categoryId,
  paymentMethod: 'Card',
  note,
  createdAt: count,
})

const data = (expenses: StoredExpense[] = [], rest: Partial<Data> = {}) => ({
  defaultCurrency: null,
  categories: CATEGORIES,
  expenses,
  budgets: [],
  repeats: [],
  ...rest,
})

const budget = (month: string, amount: number | null, currency = 'USD') => ({
  id: `b${++count}`,
  categoryId: 'groceries',
  currency,
  month,
  amount: amount === null ? null : toCents(amount),
})

describe('expenses', () => {
  const all = data([
    spend(10, 'USD', '2026-12-01', 'groceries', 'milk 50% off'),
    spend(30, 'USD', '2026-12-02', 'transport', 'taxi'),
    spend(20, 'EUR', '2026-11-15', 'transport', 'tram'),
  ])

  it.each([
    ['', [30, 10, 20]],
    ['sort=Amount&descending=false', [10, 20, 30]],
    ['sort=Category&descending=false', [10, 30, 20]],
    ['sort=nonsense', [30, 10, 20]],
    ['search=TRANSPORT', [30, 20]],
    ['search=%25', [10]],
    ['currency=EUR', [20]],
    ['from=2026-12-01&to=2026-12-02', [30, 10]],
    ['categoryId=transport', [30, 20]],
    ['paymentMethod=Cash', []],
  ])('filters and sorts by "%s"', (query, amounts) =>
    expect(
      listExpenses(all, new URLSearchParams(query)).map((e) => e.amount)
    ).toEqual(amounts)
  )

  it('lists the currencies used, most used first', () =>
    expect(usedCurrencies(all)).toEqual(['USD', 'EUR']))

  it('counts the expenses of each category', () =>
    expect(listCategories(all).map((c) => c.expenseCount)).toEqual([1, 2]))

  it('keeps every digit of the largest amount', () => {
    const [largest] = listExpenses(
      data([spend(999999999999.99, 'USD', '2026-12-01')]),
      new URLSearchParams()
    )
    expect(largest.amount.toFixed(2)).toBe('999999999999.99')
    expect(toCents('1.15')).toBe(115)
    expect(toCents('8.29')).toBe(829)
  })

  it('exports CSV that spreadsheets cannot run', () => {
    const rows = listExpenses(
      data([
        spend(1234.5, 'USD', '2026-12-01', 'groceries', '=HYPERLINK("x")'),
      ]),
      new URLSearchParams()
    )
    expect(toCsv(rows)).toBe(
      '\uFEFFDate,Category,Amount,Currency,Payment method,Note\r\n' +
        '2026-12-01,"Groceries",1234.50,USD,Card,"\'=HYPERLINK(""x"")"\r\n'
    )
  })

  it.each([
    ['=1+1', `"'=1+1"`],
    ['+1', `"'+1"`],
    ['-1', `"'-1"`],
    ['@SUM(A1)', `"'@SUM(A1)"`],
    ['\t=1', `"'\t=1"`],
    ['a=b, "c"', '"a=b, ""c"""'],
    [null, '""'],
    ['tea; =1+1', `"tea;' =1+1"`],
  ])('quotes %j', (input, expected) => expect(csvText(input)).toBe(expected))
})

describe('dashboard', () => {
  it('never mixes currencies and fills empty months', () => {
    const d = dashboard(
      data([
        spend(10, 'USD', '2026-12-01'),
        spend(25, 'USD', '2026-12-31', 'transport'),
        spend(7, 'USD', '2026-11-10'),
        spend(3, 'USD', '2026-07-01'),
        spend(100, 'USD', '2026-06-30'),
        spend(9999, 'INR', '2026-12-02'),
        spend(100, 'USD', '2027-01-01'),
      ]),
      '2026-12',
      'USD'
    )
    expect([d.total, d.previousTotal, d.count]).toEqual([35, 7, 2])
    expect(d.byCategory.map((c) => [c.name, c.total])).toEqual([
      ['Transport', 25],
      ['Groceries', 10],
    ])
    expect(d.trend.map((t) => t.total)).toEqual([3, 0, 0, 0, 7, 35])
    expect(d.trend[0].month).toBe('2026-07')
  })

  it('adds cents exactly', () => {
    const tenths = [0.1, 0.2].map((n) => spend(n, 'USD', '2026-12-01'))
    expect(dashboard(data(tenths), '2026-12', 'USD').total).toBe(0.3)
  })
})

describe('budgets', () => {
  it.each([
    [79.99, 'Ok'],
    [80, 'Warning'],
    [100, 'Warning'],
    [100.01, 'Over'],
  ])('spending %d of 100 is %s', (spent, status) => {
    const all = data([spend(spent, 'USD', '2026-12-05')], {
      budgets: [budget('2026-12', 100)],
    })
    expect(listBudgets(all, '2026-12')[0].status).toBe(status)
  })

  it('counts only its own month, currency and category', () => {
    const all = data(
      [
        spend(40, 'USD', '2026-12-01'),
        spend(2, 'USD', '2026-12-31'),
        spend(500, 'USD', '2026-11-30'),
        spend(500, 'USD', '2027-01-01'),
        spend(500, 'INR', '2026-12-10'),
        spend(500, 'USD', '2026-12-10', 'transport'),
      ],
      { budgets: [budget('2026-12', 100), budget('2026-12', 1000, 'INR')] }
    )
    expect(
      listBudgets(all, '2026-12').map((b) => [b.currency, b.spent])
    ).toEqual([
      ['INR', 500],
      ['USD', 42],
    ])
  })

  it('carries over until it is changed or stopped', () => {
    const all = data([], {
      budgets: [
        budget('2026-06', null),
        budget('2026-01', 100),
        budget('2026-03', 150),
      ],
    })
    const amounts =
      ['2025-12', '2026-01', '2026-02', '2026-03', '2026-05', '2026-06', '2027-01'] // prettier-ignore
        .map((month) => listBudgets(all, month)[0]?.amount)
    expect(amounts).toEqual([
      undefined,
      100,
      100,
      150,
      150,
      undefined,
      undefined,
    ])
  })
})

describe('repeats', () => {
  const repeat = (start: string, every: 'week' | 'month' | 'year', done = 0, end: string | null = null) =>
    ({ start, every, done, end }) // prettier-ignore

  it('uses the last day of short months, then goes back', () =>
    expect(dueDates(repeat('2027-01-31', 'month'), '2027-05-31')).toEqual([
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
      '2027-04-30',
      '2027-05-31',
    ]))

  it('handles weeks across a year and the 29th of February', () => {
    expect(dueDates(repeat('2026-12-25', 'week'), '2027-01-08')).toEqual([
      '2026-12-25',
      '2027-01-01',
      '2027-01-08',
    ])
    expect(dueDates(repeat('2024-02-29', 'year', 1), '2028-12-31')).toEqual([
      '2025-02-28',
      '2026-02-28',
      '2027-02-28',
      '2028-02-29',
    ])
  })

  it('adds nothing early, twice or after the end', () => {
    expect(dueDates(repeat('2027-01-02', 'month'), '2027-01-01')).toEqual([])
    expect(dueDates(repeat('2027-01-01', 'month', 1), '2027-01-31')).toEqual([])
    const ending = repeat('2027-01-01', 'month', 0, '2027-02-01')
    expect(dueDates(ending, '2028-01-01')).toEqual(['2027-01-01', '2027-02-01'])
    expect(nextDate({ ...ending, done: 2 })).toBeNull()
  })
})

describe('backup files', () => {
  const good = () =>
    toBackup(
      data([spend(5, 'USD', '2026-12-01')], { budgets: [budget('2026-12', 9)] })
    )
  const valid = (change: (file: ReturnType<typeof good>) => void) => {
    const file = good()
    change(file)
    return backupSchema.safeParse(file).success
  }

  it('accepts its own files and drops anything unknown', () => {
    const file = { ...good(), extra: '<script>' }
    expect(backupSchema.parse(JSON.parse(JSON.stringify(file)))).toEqual({
      ...file,
      extra: undefined,
    })
  })

  it('refuses files that would break the app', () => {
    const [groceries] = CATEGORIES
    expect(valid(() => {})).toBe(true)
    const broken: ((file: ReturnType<typeof good>) => void)[] = [
      (f) => (f.version = 2 as never),
      (f) => (f.data.expenses[0].amount = 1.5),
      (f) => (f.data.expenses[0].amount = -1),
      (f) => (f.data.expenses[0].date = '2026-02-30'),
      (f) => (f.data.expenses[0].currency = 'XYZ'),
      (f) => (f.data.expenses[0].categoryId = 'missing'),
      (f) => f.data.expenses.push(f.data.expenses[0]),
      (f) => (f.data.categories = [...CATEGORIES, { ...groceries, id: 'x', name: ' GROCERIES' }]), // prettier-ignore
      (f) => f.data.budgets.push({ ...f.data.budgets[0], id: 'other' }),
    ]
    expect(broken.map(valid)).toEqual(broken.map(() => false))
  })
})
