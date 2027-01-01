// Single thread, because the other builds start their workers from text, which the app's security policy blocks.
import writeExcelFile, {
  type Cell,
  type Row,
} from 'write-excel-file/universal-single-thread'
import {
  getCellAddress,
  insertElementMarkupAccordingToOrderOfSiblings,
} from 'write-excel-file/utility'
import {
  budgetStatus,
  type Data,
  listBudgets,
  listExpenses,
  paymentLabel,
  toCents,
} from './data'
import { addMonths, thisMonth } from './dates'

// Every figure is a formula over the Expenses and Budgets sheets, so editing a row updates the rest.
// Each formula also carries its result, because downloaded files open in Protected View, where Excel
// calculates nothing. Currencies get separate sections and are never added together.

export const EXCEL =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

const GREEN = '#17573C'
const PALE_GREEN = '#E4EFE9'
const MUTED = '#5F6B65'
const LINE = '#D5DCD8'

const MONTHS = 12
const FIRST_MONTH = 2
const TOTAL = FIRST_MONTH + MONTHS
const FIRST_BUDGET = 4
const LAST_ROW = 1_048_576
const SELECTED = 'Summary!$C$3'
const MONTH_FORMAT = 'mmm yyyy'
const STATUS = { Ok: 'On track', Warning: 'Almost used', Over: 'Over budget' }

// Whole columns, so rows added later in Excel are counted too.
const expenseColumn = (c: string) => `Expenses!$${c}$2:$${c}$${LAST_ROW}`
const budgetColumn = (c: string) =>
  `Budgets!$${c}$${FIRST_BUDGET}:$${c}$${LAST_ROW}`

/** A formula adding one currency's expenses in the month that starts at the given cell. */
function spentFormula(currency: string, month: string, category?: string) {
  // SUMIFS reads * and ? as wildcards and a leading < or > as a comparison, so ask for this exact text.
  const exact = category?.replace(/[~*?]/g, '~$&').replaceAll('"', '""')
  return (
    [
      `SUMIFS(${expenseColumn('C')}`,
      `${expenseColumn('D')},"${currency}"`,
      `${expenseColumn('A')},">="&${month}`,
      `${expenseColumn('A')},"<"&EDATE(${month},1)`,
      ...(exact === undefined ? [] : [`${expenseColumn('B')},"=${exact}"`]),
    ].join(',') + ')'
  )
}

// Shared symbols such as the Australian dollar's are written as codes to keep them apart.
const SYMBOLS: Record<string, string> = { USD: '$', EUR: '€', GBP: '£', INR: '₹' } // prettier-ignore
const moneyFormat = (currency: string) =>
  SYMBOLS[currency]
    ? `[$${SYMBOLS[currency]}]#,##0.00`
    : `[$${currency}] #,##0.00`

/** Excel's day number. Worked out in UTC so no time zone can move it to another day. */
const serial = (date: string) =>
  Date.parse(date.length === 7 ? `${date}-01` : date) / 86_400_000 + 25_569

const monthCell = (month: string) => ({
  value: serial(month),
  format: MONTH_FORMAT,
})
const heading = (value: string) =>
  ({ value, fontWeight: 'bold', backgroundColor: PALE_GREEN }) as const
const title = (value: string) =>
  ({ value, fontWeight: 'bold', fontSize: 18, textColor: GREEN }) as const
const tableHeading = (value: string, align: 'left' | 'right' = 'left') =>
  ({
    value,
    align,
    fontWeight: 'bold',
    textColor: '#FFFFFF',
    backgroundColor: GREEN,
  }) as const
const line = { bottomBorderStyle: 'thin', bottomBorderColor: LINE } as const

/** A sheet that is filled cell by cell, with rows and columns counted from 1 as Excel does. */
function grid() {
  const rows: Row[] = []
  const put = (row: number, column: number, ...cells: Cell[]) => {
    while (rows.length < row) rows.push([])
    const target = rows[row - 1]
    while (target.length < column - 1) target.push(null)
    target.splice(column - 1, cells.length, ...cells)
  }
  return { rows, put }
}

const address = (row: number, column: number) =>
  getCellAddress(row - 1, column - 1)
const column = (index: number) => address(1, index).slice(0, -1)
const range = (row: number, from: number, to: number) =>
  `$${column(from)}$${row}:$${column(to)}$${row}`

/** Extra parts of a sheet that the library has no option for. Never holds text typed by the user. */
type Extras = { rules: string[]; validation?: string; sparklines: string[] }

/** `month` is the one the report opens on, and the last one in the Monthly sheet. */
export async function buildReport(data: Data, month: string): Promise<Blob> {
  const expenses = listExpenses(data, new URLSearchParams())
  const months = Array.from({ length: MONTHS }, (_, i) =>
    addMonths(month, i + 1 - MONTHS)
  )

  const totals = new Map<string, number>()
  const add = (amount: number, ...key: string[]) =>
    totals.set(key.join('\n'), (totals.get(key.join('\n')) ?? 0) + amount)
  for (const e of expenses) {
    const cents = toCents(e.amount)
    add(cents, e.currency)
    add(cents, e.currency, e.date.slice(0, 7))
    add(cents, e.currency, e.date.slice(0, 7), e.categoryName)
    add(cents, e.currency, '', e.categoryName)
  }
  /** The result of `spentFormula`. An empty month means all of them. */
  const spent = (currency: string, m: string, category?: string) =>
    (totals.get(
      [currency, m, ...(category === undefined ? [] : [category])].join('\n')
    ) ?? 0) / 100

  const currencies = [...new Set(expenses.map((e) => e.currency))]
    .map((code) => {
      const mine = expenses.filter((e) => e.currency === code)
      return {
        code,
        count: mine.length,
        categories: [...new Set(mine.map((e) => e.categoryName))].sort(
          (a, b) =>
            spent(code, month, b) - spent(code, month, a) ||
            spent(code, '', b) - spent(code, '', a)
        ),
      }
    })
    .sort((a, b) => b.count - a.count || (a.code < b.code ? -1 : 1))

  const budgets = months
    .slice()
    .reverse()
    .flatMap((m) => listBudgets(data, m).map((b) => ({ ...b, month: m })))

  return writeExcelFile(
    [
      { ...summarySheet(), showGridLines: false, orientation: 'landscape' },
      { ...monthlySheet(), showGridLines: false, orientation: 'landscape' },
      { ...budgetSheet(), showGridLines: false, orientation: 'landscape' },
      { ...expenseSheet(), orientation: 'landscape' },
    ],
    { features: [addExtras([summaryExtras, monthlyExtras])] }
  ).toBlob()

  function summarySheet() {
    const { rows, put } = grid()
    put(1, 2, { ...title('Expense report'), height: 28 })
    put(3, 2, { value: 'Month', fontWeight: 'bold' })
    put(3, 3, {
      ...monthCell(month),
      fontWeight: 'bold',
      align: 'center',
      backgroundColor: PALE_GREEN,
      borderStyle: 'thin',
      borderColor: GREEN,
    })
    put(3, 4, {
      value: 'Pick another month here and every figure updates.',
      textColor: MUTED,
    })

    let row = 5
    for (const { code, categories } of currencies) {
      const [labels, values, first] = [row + 1, row + 2, row + 5]
      const last = first + categories.length - 1
      const [total, previous] = [`$B$${values}`, `$C$${values}`]
      const money = moneyFormat(code)
      const now = spent(code, month)
      const before = spent(code, addMonths(month, -1))

      put(row, 2, { ...tableHeading(`Spending in ${code}`), columnSpan: 6 })
      const figures: [
        string,
        string,
        number | string | undefined,
        string?,
      ][] = [
        ['Total spent', spentFormula(code, SELECTED), now, money],
        ['Month before', spentFormula(code, `EDATE(${SELECTED},-1)`), before, money],
        [
          'Change',
          `IF(${previous}=0,"",(${total}-${previous})/${previous})`,
          before === 0 ? undefined : (now - before) / before,
          '+0%;-0%;0%',
        ],
        // The current month is only part over, so it is divided by the days so far.
        [
          'Daily average',
          `${total}/IF(EOMONTH(${SELECTED},0)=EOMONTH(TODAY(),0),DAY(TODAY()),DAY(EOMONTH(${SELECTED},0)))`,
          now / daysSoFar(month),
          money,
        ],
        [
          'Biggest category',
          `IF(${total}=0,"-",INDEX($B$${first}:$B$${last},MATCH(MAX($C$${first}:$C$${last}),$C$${first}:$C$${last},0)))`,
          now === 0 ? '-' : categories[0],
        ],
        [
          'Budgets exceeded',
          `COUNTIFS(${budgetColumn('A')},${SELECTED},${budgetColumn('C')},"${code}",${budgetColumn('H')},"${STATUS.Over}")`,
          budgets.filter(
            (b) => b.month === month && b.currency === code && b.status === 'Over'
          ).length,
          '0',
        ],
      ] // prettier-ignore
      figures.forEach(([label, formula, value, format], i) => {
        put(labels, 2 + i, { value: label, textColor: MUTED })
        put(values, 2 + i, {
          ...result(formula, value, format),
          fontWeight: 'bold',
          fontSize: 14,
          align: 'left',
          height: 24,
        })
      })

      put(first - 1, 2, heading('Category'), { ...heading('Spent'), align: 'right' }, { ...heading('Share of month'), columnSpan: 4, indent: 1 }) // prettier-ignore
      categories.forEach((category, i) => {
        const r = first + i
        const amount = spent(code, month, category)
        put(
          r,
          2,
          category,
          result(spentFormula(code, SELECTED, category), amount, money),
          {
            ...result(
              `IF(${total}=0,0,C${r}/${total})`,
              now === 0 ? 0 : amount / now,
              '0%'
            ),
            columnSpan: 4,
            align: 'left',
            indent: 1,
          }
        )
      })
      row = last + 3
    }
    return {
      sheet: 'Summary',
      data: rows,
      columns: [{ width: 2 }, ...Array(6).fill({ width: 20 })],
    }
  }

  function summaryExtras(): Extras {
    let row = 5
    const rules = currencies.map(({ categories }) => {
      const first = row + 5
      const last = first + categories.length - 1
      row = last + 3
      return rule(
        `D${first}:D${last}`,
        'dataBar',
        '<dataBar><cfvo type="num" val="0"/><cfvo type="num" val="1"/><color rgb="FF8CC5A8"/></dataBar>'
      )
    })
    return {
      rules,
      validation: `<dataValidations count="1"><dataValidation type="list" showErrorMessage="1" sqref="C3"><formula1>Monthly!${range(4, FIRST_MONTH, TOTAL - 1)}</formula1></dataValidation></dataValidations>`,
      sparklines: [],
    }
  }

  function monthlySheet() {
    const { rows, put } = grid()
    put(1, 1, { ...title('Spending by month'), height: 28 })
    put(2, 1, {
      value: 'Darker cells are the months a category cost more.',
      textColor: MUTED,
    })
    let row = 3
    for (const { code, categories } of currencies) {
      put(row, 1, { ...tableHeading(code), columnSpan: TOTAL + 1 })
      const header = row + 1
      put(header, 1, heading('Category'))
      months.forEach((m, i) =>
        put(header, FIRST_MONTH + i, {
          ...heading(''),
          ...monthCell(m),
          align: 'right',
        })
      )
      put(header, TOTAL, { ...heading('Total'), align: 'right' }, heading('Trend')) // prettier-ignore

      const first = row + 2
      const last = first + categories.length
      ;[...categories, undefined].forEach((category, i) => {
        const r = first + i
        const style = {
          align: 'right',
          ...(category === undefined && {
            fontWeight: 'bold' as const,
            topBorderStyle: 'thin' as const,
            topBorderColor: GREEN,
          }),
        } as const
        const number = '#,##0.00;-#,##0.00;"-"'
        put(r, 1, { ...style, align: 'left', value: category ?? 'Total' })
        months.forEach((m, j) => {
          const letter = column(FIRST_MONTH + j)
          const formula =
            category === undefined
              ? `SUM(${letter}${first}:${letter}${last - 1})`
              : spentFormula(code, `${letter}$${header}`, category)
          put(r, FIRST_MONTH + j, {
            ...result(formula, spent(code, m, category), number),
            ...style,
          })
        })
        const sum = months.reduce(
          (cents, m) => cents + toCents(spent(code, m, category)),
          0
        )
        put(
          r,
          TOTAL,
          {
            ...result(
              `SUM(${address(r, FIRST_MONTH)}:${address(r, TOTAL - 1)})`,
              sum / 100,
              number
            ),
            ...style,
            fontWeight: 'bold',
          },
          category === undefined ? { ...style, value: '' } : null
        )
      })
      row = last + 3
    }
    return {
      sheet: 'Monthly',
      data: rows,
      columns: [
        { width: 22 },
        ...Array(MONTHS + 1).fill({ width: 13 }),
        { width: 22 },
      ],
      stickyColumnsCount: 1,
    }
  }

  function monthlyExtras(): Extras {
    const rules: string[] = []
    const sparklines: string[] = []
    let row = 3
    for (const { categories } of currencies) {
      const first = row + 2
      const last = first + categories.length
      for (let r = first; r <= last; r++) {
        const cells = range(r, FIRST_MONTH, TOTAL - 1)
        // Each row has its own scale, otherwise rent would leave everything else white.
        // At least 1, so that a row of zeros stays white too.
        if (r < last)
          rules.push(
            rule(
              cells.replaceAll('$', ''),
              'colorScale',
              `<colorScale><cfvo type="num" val="0"/><cfvo type="formula" val="MAX(${cells},1)"/><color rgb="FFFFFFFF"/><color rgb="FF7DBD9C"/></colorScale>`
            )
          )
        sparklines.push(
          `<x14:sparkline><xm:f>Monthly!${cells.replaceAll('$', '')}</xm:f><xm:sqref>${address(r, TOTAL + 1)}</xm:sqref></x14:sparkline>`
        )
      }
      row = last + 3
    }
    return { rules, sparklines }
  }

  function budgetSheet() {
    const { rows, put } = grid()
    put(1, 1, { ...title('Budgets'), height: 28 })
    const columns = [14, 22, 11, 15, 15, 15, 15, 15].map((width) => ({ width }))
    if (budgets.length === 0) {
      put(3, 1, { value: 'No budgets set yet.', textColor: MUTED })
      return { sheet: 'Budgets', data: rows, columns }
    }
    const names = ['Month', 'Category', 'Currency', 'Budget', 'Spent', 'Left', 'Used', 'Status'] // prettier-ignore
    put(3, 1, ...names.map((name, i) => tableHeading(name, i >= 3 && i <= 6 ? 'right' : 'left'))) // prettier-ignore
    budgets.forEach((b, i) => {
      const r = FIRST_BUDGET + i
      const money = moneyFormat(b.currency)
      const [limit, used] = [toCents(b.amount), toCents(b.spent)]
      const cells: Cell[] = [
        { ...monthCell(b.month), align: 'left' },
        { value: b.categoryName },
        { value: b.currency },
        { value: b.amount, format: money },
        result(spentFormula(b.currency, `A${r}`, b.categoryName), b.spent, money),
        result(`D${r}-E${r}`, (limit - used) / 100, money),
        result(`E${r}/D${r}`, used / limit, '0%'),
        {
          ...result(
            `IF(E${r}>D${r},"${STATUS.Over}",IF(E${r}>=D${r}*0.8,"${STATUS.Warning}","${STATUS.Ok}"))`,
            STATUS[budgetStatus(used, limit)]
          ),
          indent: 1,
        },
      ] // prettier-ignore
      put(r, 1, ...cells.map((cell) => ({ ...(cell as object), ...line })))
    })
    const lastRow = FIRST_BUDGET + budgets.length - 1
    return {
      sheet: 'Budgets',
      data: rows,
      columns,
      stickyRowsCount: 3,
      autoFilter: {
        from: { row: 3, column: 1 },
        to: { row: lastRow, column: names.length },
      },
      conditionalFormatting: [
        { value: STATUS.Over, backgroundColor: '#F8D4D0', textColor: '#8C1D18' },
        { value: STATUS.Warning, backgroundColor: '#FCE8C3', textColor: '#6B4500' },
        { value: STATUS.Ok, backgroundColor: '#D9EEE2', textColor: '#17573C' },
      ].map(({ value, ...style }) => ({
        cellRange: {
          from: { row: FIRST_BUDGET, column: 8 },
          to: { row: lastRow, column: 8 },
        },
        condition: { operator: '=' as const, value },
        style,
      })), // prettier-ignore
    }
  }

  function expenseSheet() {
    const rows: Row[] = expenses.map((e) => [
      { value: serial(e.date), format: 'dd mmm yyyy', align: 'left', ...line },
      // Written as text cells, so a note such as =1+1 never becomes a formula.
      { value: e.categoryName, type: String, ...line },
      { value: e.amount, format: moneyFormat(e.currency), ...line },
      { value: e.currency, type: String, indent: 1, ...line },
      { value: paymentLabel(e.paymentMethod), type: String, ...line },
      { value: e.note ?? '', type: String, ...line },
    ])
    return {
      sheet: 'Expenses',
      data: [
        ['Date', 'Category', 'Amount', 'Currency', 'Payment method', 'Note'].map(
          (name) => tableHeading(name, name === 'Amount' ? 'right' : 'left')
        ),
        ...rows,
      ], // prettier-ignore
      columns: [14, 22, 16, 11, 18, 50].map((width) => ({ width })),
      stickyRowsCount: 1,
      autoFilter: {
        from: { row: 1, column: 1 },
        to: { row: 1 + expenses.length, column: 6 },
      },
    }
  }
}

/** A formula with its result. The library only takes a number format for numbers, so text goes without. */
const result = (
  formula: string,
  value: number | string | undefined,
  format?: string
) =>
  typeof value === 'string'
    ? { formula, value }
    : { formula, value, type: Number, format }

function daysSoFar(month: string) {
  const [year, index] = month.split('-').map(Number)
  return month === thisMonth()
    ? new Date().getDate()
    : new Date(year, index, 0).getDate()
}

const rule = (cells: string, type: string, markup: string) =>
  `<conditionalFormatting sqref="${cells}"><cfRule type="${type}" priority="1">${markup}</cfRule></conditionalFormatting>`

/** Adds the month list, heat map, share bars and trend lines, and fits each sheet to the page width. */
function addExtras(sheets: (() => Extras)[]) {
  const path = 'xl/worksheets/sheet{id}.xml' as const
  return {
    files: {
      transform: {
        [path]: {
          transform: (
            xml: string,
            _options: unknown,
            { sheetIndex }: { sheetIndex: number }
          ) => {
            const extras = sheets[sheetIndex]?.()
            const parts = [
              '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>',
              // In this order and as one block, because the library puts a part after the first of its kind,
              // and Excel refuses a sheet whose parts are mixed.
              extras?.validation,
              extras?.rules.length && extras.rules.join(''),
              extras?.sparklines.length &&
                '<extLst><ext uri="{05C60535-1F16-4fd2-B633-F4F36F0B64E0}" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main">' +
                  '<x14:sparklineGroups xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main"><x14:sparklineGroup><x14:colorSeries rgb="FF17573C"/>' +
                  `<x14:sparklines>${extras.sparklines.join('')}</x14:sparklines></x14:sparklineGroup></x14:sparklineGroups></ext></extLst>`,
            ].filter((part) => typeof part === 'string')
            return parts
              .reduce(
                (sheet, part) =>
                  insertElementMarkupAccordingToOrderOfSiblings(
                    sheet,
                    path,
                    'worksheet',
                    part
                  ),
                xml
              )
              .replace('<pageSetup ', '<pageSetup fitToHeight="0" ')
          },
        },
      },
    },
  }
}
