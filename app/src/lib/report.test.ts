import { strFromU8, unzipSync } from 'fflate'
import { expect, it } from 'vitest'
import { type Data } from './data'
import { buildReport } from './report'

const spend = (amount: number, currency: string, date: string, categoryId: string, note: string | null = null) =>
  ({ id: `${date}${categoryId}${currency}`, amount, currency, date, categoryId, note, paymentMethod: 'Upi' as const, createdAt: 0 }) // prettier-ignore

/** The same spending as the API's report test, so the figures match the earlier version. */
export const sample: Data = {
  defaultCurrency: null,
  categories: [
    { id: 't', name: 'Transport' },
    { id: 'f', name: 'Food*' },
    { id: 'x', name: 'Food "extra" <&>' },
  ],
  expenses: [
    spend(10000, 'USD', '2025-11-30', 't'),
    spend(4000, 'USD', '2025-11-01', 'f', '=1+1'),
    spend(700, 'USD', '2025-11-02', 'x'),
    spend(5000, 'USD', '2025-10-31', 't'),
    spend(99900, 'USD', '2025-12-01', 't'),
    spend(500000, 'INR', '2025-11-05', 't'),
  ],
  budgets: [
    { id: 'b', categoryId: 't', currency: 'USD', month: '2025-10', amount: 9000 },
  ],
  repeats: [],
} // prettier-ignore

/** Each cell's text and formula, read from the stored file. */
async function read(data: Data) {
  const files = unzipSync(
    new Uint8Array(await (await buildReport(data, '2025-11')).arrayBuffer())
  )
  const decode = (text: string) =>
    text.replace(/&(lt|gt|quot|amp);/g, (_, name: string) => ({ lt: '<', gt: '>', quot: '"', amp: '&' })[name]!) // prettier-ignore
  const shared = [
    ...strFromU8(files['xl/sharedStrings.xml']).matchAll(/<si>.*?<t[^>]*>(.*?)<\/t>/gs),
  ].map((m) => decode(m[1])) // prettier-ignore
  return [1, 2, 3, 4].map((id) => {
    const xml = strFromU8(files[`xl/worksheets/sheet${id}.xml`])
    const cells: Record<string, { value: string; formula?: string }> = {}
    for (const [, attributes, body] of xml.matchAll(/<c ([^>]*[^/])>(.*?)<\/c>/gs)) {
      const value = body.match(/<v>(.*?)<\/v>/s)?.[1] ?? body.match(/<t[^>]*>(.*?)<\/t>/s)?.[1] ?? '' // prettier-ignore
      const isShared = / t="s"/.test(` ${attributes}`)
      cells[attributes.match(/r="(\w+)"/)![1]] = {
        value: isShared ? shared[Number(value)] : decode(value),
        formula: body.match(/<f>(.*?)<\/f>/s)?.[1],
      }
    }
    return { xml, cells }
  }) // prettier-ignore
}

it('stores the same figures as the earlier report', async () => {
  const [summary, , budgets, expenses] = await read(sample)
  const values = 'BCDEFG'.split('').map((c) => summary.cells[`${c}7`].value)
  expect(values[0]).toBe('147')
  expect(values[1]).toBe('50')
  expect(Number(values[2])).toBeCloseTo(1.94)
  expect(Number(values[3])).toBeCloseTo(4.9)
  expect(values.slice(4)).toEqual(['Transport', '1'])
  expect([11, 12].map((r) => summary.cells[`B${r}`].value + summary.cells[`C${r}`].value)).toEqual(['Food*40', 'Food "extra" <&>7']) // prettier-ignore
  // The wildcard in "Food*" must not also count the other Food category.
  expect(summary.cells.C11.formula).toContain('=Food~*')

  // The October budget carries over to November.
  const row = (r: number) => 'EH'.split('').map((c) => budgets.cells[c + r].value) // prettier-ignore
  expect([row(4), row(5)]).toEqual([['100', 'Over budget'], ['50', 'On track']]) // prettier-ignore

  const note = Object.values(expenses.cells).filter((c) => c.value === '=1+1')
  expect(note).toEqual([{ value: '=1+1', formula: undefined }])
})

it('keeps the month list, heat map, share bars and trend lines', async () => {
  const [summary, monthly] = await read(sample)
  expect(summary.xml).toContain('<formula1>Monthly!$B$4:$M$4</formula1>')
  expect(summary.xml.match(/type="dataBar"/g)).toHaveLength(2)
  // Excel refuses the file when a rule comes after the list.
  expect(summary.xml.lastIndexOf('<conditionalFormatting')).toBeLessThan(
    summary.xml.indexOf('<dataValidations')
  )
  expect(monthly.xml).toContain('type="colorScale"')
  expect(monthly.xml.match(/<x14:sparkline>/g)).toHaveLength(6)
})
