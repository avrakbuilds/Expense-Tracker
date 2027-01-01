import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { listBudgets } from './data'

const TODAY = '2027-03-15'
let store: typeof import('./store')
let groceries: string

// Every test gets an empty database and a fresh copy of the module that opens it.
beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory()
  vi.resetModules()
  store = await import('./store')
  groceries = await category('Groceries')
})

const category = async (name: string) =>
  (await store.load(TODAY)).categories.find((c) => c.name === name)!.id

const expense = (changes = {}) => ({
  amount: 1250,
  currency: 'USD',
  date: '2027-03-01',
  categoryId: groceries,
  paymentMethod: 'Card' as const,
  note: null,
  ...changes,
})
const repeat = (changes = {}) => {
  const { date: start, ...rest } = expense()
  return { ...rest, start, every: 'month' as const, end: null, ...changes }
}
const dates = async (today = TODAY) =>
  (await store.load(today)).expenses.map((e) => e.date).sort()

describe('saving', () => {
  it('starts with the usual categories', async () =>
    expect((await store.load(TODAY)).categories).toHaveLength(8))

  it('adds, edits and deletes an expense', async () => {
    const id = await store.saveExpense(expense({ note: '  weekly shop ' }))
    const [saved] = (await store.load(TODAY)).expenses
    expect(saved).toMatchObject({ id, amount: 1250, note: 'weekly shop' })

    await store.saveExpense(expense({ amount: 99, note: ' ' }), id)
    const [edited] = (await store.load(TODAY)).expenses
    expect(edited).toEqual({ ...saved, amount: 99, note: null })

    await store.deleteExpense(id)
    expect((await store.load(TODAY)).expenses).toEqual([])
    await expect(store.saveExpense(expense(), id)).rejects.toThrow('deleted')
  })

  it('refuses bad values and saves nothing', async () => {
    for (const bad of [
      { amount: 0 },
      { amount: 1.5 },
      { currency: 'XYZ' },
      { date: '2027-02-30' },
      { categoryId: 'missing' },
    ])
      await expect(store.saveExpense(expense(bad))).rejects.toThrow()
    expect((await store.load(TODAY)).expenses).toEqual([])
  })

  it('keeps category names apart and used categories in place', async () => {
    await expect(store.saveCategory(' groceries ')).rejects.toThrow('already')
    await store.saveCategory('Food', groceries)
    expect(await category('Food')).toBe(groceries)

    const id = await store.saveExpense(expense())
    await expect(store.deleteCategory(groceries)).rejects.toThrow('expenses')
    await store.deleteExpense(id)
    await store.saveRepeat(repeat({ start: '2027-04-01' }))
    await expect(store.deleteCategory(groceries)).rejects.toThrow('repeating')
    await store.deleteRepeat((await store.load(TODAY)).repeats[0].id)

    await store.addBudget({ categoryId: groceries, currency: 'USD', month: '2027-03', amount: 1 }) // prettier-ignore
    await store.deleteCategory(groceries)
    expect(await store.load(TODAY)).toMatchObject({ budgets: [] })
  })
})

describe('budgets', () => {
  const key = () => ({ categoryId: groceries, currency: 'USD' })
  const amounts = async () => {
    const data = await store.load(TODAY)
    return ['2027-01', '2027-02', '2027-03', '2027-04'].map(
      (month) => listBudgets(data, month)[0]?.amount
    )
  }

  it('changes and stops from a month on, leaving earlier months alone', async () => {
    await store.addBudget({ ...key(), month: '2027-01', amount: 10_000 })
    await expect(
      store.addBudget({ ...key(), month: '2027-02', amount: 1 })
    ).rejects.toThrow('already')
    await store.changeBudget({ ...key(), month: '2027-03', amount: 20_000 })
    expect(await amounts()).toEqual([100, 100, 200, 200])

    await store.stopBudget({ ...key(), month: '2027-02' })
    expect(await amounts()).toEqual([100, undefined, undefined, undefined])

    await store.addBudget({ ...key(), month: '2027-04', amount: 5_000 })
    expect(await amounts()).toEqual([100, undefined, undefined, 50])

    await store.stopBudget({ ...key(), month: '2027-01' })
    expect((await store.load(TODAY)).budgets).toEqual([])
  })
})

describe('repeats', () => {
  it('adds missed expenses once, even from two windows at the same time', async () => {
    await store.saveRepeat(repeat({ start: '2027-01-31' }))
    await Promise.all([store.load(TODAY), store.load(TODAY)])
    expect(await dates()).toEqual(['2027-01-31', '2027-02-28'])
    expect(await dates('2027-03-31')).toHaveLength(3)
  })

  it('does not bring back a deleted expense', async () => {
    await store.saveRepeat(repeat())
    const [added] = (await store.load(TODAY)).expenses
    await store.deleteExpense(added.id)
    expect(await dates()).toEqual([])
  })

  it('changes only what comes next', async () => {
    await store.saveRepeat(repeat({ start: '2027-01-31' }))
    const before = await store.load('2027-01-31')
    const [{ id }] = before.repeats
    await store.saveRepeat(repeat({ start: '2027-02-28', amount: 500 }), id)
    const { expenses } = await store.load('2027-03-31')
    expect(
      expenses.sort((a, b) => a.date.localeCompare(b.date)).map((e) => [e.date, e.amount])
    ).toEqual([
      ['2027-01-31', 1250],
      ['2027-02-28', 500],
      // Back to the 31st, because the date itself was not changed.
      ['2027-03-31', 500],
    ]) // prettier-ignore

    await store.saveRepeat(repeat({ start: '2027-04-10', every: 'week' }), id)
    expect((await dates('2027-04-17')).slice(3)).toEqual([
      '2027-04-10',
      '2027-04-17',
    ])
    await store.deleteRepeat(id)
    expect(await dates('2028-01-01')).toHaveLength(5)
  })
})

describe('replacing everything', () => {
  it('keeps what was there and can bring it back', async () => {
    await store.saveExpense(expense())
    await store.setDefaultCurrency('INR')
    const before = await store.load(TODAY)

    await store.replaceAll({ ...before, expenses: [], defaultCurrency: null })
    expect(await store.load(TODAY)).toMatchObject({
      expenses: [],
      defaultCurrency: null,
    })
    await store.replaceAll((await store.getSetting('replaced'))!.data)
    expect(await store.load(TODAY)).toEqual(before)
  })

  it('changes nothing when a row cannot be written', async () => {
    await store.saveExpense(expense())
    const before = await store.load(TODAY)
    const bad = [{ id: undefined }] as never
    await expect(
      store.replaceAll({ ...before, expenses: [], repeats: bad })
    ).rejects.toThrow()
    expect(await store.load(TODAY)).toEqual(before)
  })
})

it('does not add a day twice when a repeat was due while its form was open', async () => {
  await store.saveRepeat(repeat({ start: '2027-03-16' }))
  const opened = (await store.load('2027-03-15')).repeats[0]
  expect(await dates('2027-03-16')).toEqual(['2027-03-16'])
  await expect(
    store.saveRepeat(repeat({ start: '2027-03-16' }), opened.id, opened.done)
  ).rejects.toThrow('open it again')
  expect(await dates('2027-03-16')).toEqual(['2027-03-16'])
})
