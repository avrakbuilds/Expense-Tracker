import { readFile } from 'node:fs/promises'
import { expect, type Page, test as base } from '@playwright/test'

// Every test starts in a new browser profile, so with an empty app.
// A blocked script, style or connection shows up as a console error and fails the test.
const test = base.extend({
  page: async ({ page }, run) => {
    const problems: string[] = []
    page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
    page.on('pageerror', (error) => problems.push(String(error)))
    page.on('request', (request) => {
      if (!/^(http:\/\/localhost:5174\/|data:|blob:)/.test(request.url()))
        problems.push(`Left the device: ${request.url()}`)
    })
    await run(page)
    expect(problems).toEqual([])
  },
})

async function choose(page: Page, label: string, option: string) {
  await page.getByRole('dialog').getByLabel(label).click()
  await page.getByRole('option', { name: option, exact: true }).click()
}

async function startExpense(page: Page, amount: string, category: string) {
  await page
    .getByRole('button', { name: /^Add (your first )?expense$/ })
    .first()
    .click()
  await page.getByRole('dialog').getByLabel('Amount').fill(amount)
  await choose(page, 'Category', category)
}

async function addExpense(
  page: Page,
  amount: string,
  category: string,
  note = ''
) {
  await startExpense(page, amount, category)
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Note (optional)').fill(note)
  await dialog.getByRole('button', { name: 'Add expense' }).click()
  await expect(dialog).toBeHidden()
}

async function pickDay(page: Page, year: string, month: string, day: string) {
  await page
    .getByRole('combobox', { name: 'Choose the Year' })
    .selectOption(year)
  await page
    .getByRole('combobox', { name: 'Choose the Month' })
    .selectOption(month)
  await page
    .locator('td:not([data-outside])')
    .getByRole('button', { name: day })
    .click()
}

const count = (page: Page, text: string) =>
  expect(page.getByText(text, { exact: true })).toBeVisible()

test('record spending, get a budget warning, export it', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('No expenses yet')).toBeVisible()
  await addExpense(page, '84.20', 'Groceries', 'Weekly shop')
  await expect(page.getByTestId('month-total')).toContainText('84.20')

  await page.goto('/budgets')
  await page.getByRole('button', { name: 'Add budget' }).first().click()
  await choose(page, 'Category', 'Groceries')
  await page.getByLabel('Monthly limit').fill('100')
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Add budget' })
    .click()
  await expect(page.getByText(/Almost used up/)).toBeVisible()

  await page.goto('/expenses')
  await addExpense(page, '18.00', 'Transport', 'Airport train')
  await page.getByLabel('Search notes and categories').fill('airport')
  await count(page, '1 expense')

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export' }).click()
  await page.getByRole('menuitem', { name: /^CSV/ }).click()
  const csv = await readFile(await (await download).path(), 'utf8')
  expect(csv).toContain('"Airport train"')
  expect(csv).not.toContain('Weekly shop')

  const report = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export' }).click()
  await page.getByRole('menuitem', { name: /^Excel report/ }).click()
  expect((await report).suggestedFilename()).toMatch(/^expenses-.*\.xlsx$/)
  // A zip file, which is what an Excel file is inside.
  expect((await readFile(await (await report).path())).toString('latin1', 0, 2)).toBe('PK') // prettier-ignore

  await page
    .getByRole('button', { name: /^Edit Transport/ })
    .filter({ visible: true })
    .click()
  await page.getByRole('dialog').getByLabel('Amount').fill('19.50')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByText(/19\.50/).filter({ visible: true })).toBeVisible()

  await page
    .getByRole('button', { name: /^Delete Transport/ })
    .filter({ visible: true })
    .click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.getByText('No matching expenses')).toBeVisible()
})

test('forms explain what is wrong', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Add expense', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Amount').fill('1.005')
  await dialog.getByRole('button', { name: 'Add expense' }).click()
  await expect(
    dialog.getByText('Enter an amount above 0, like 12.50.')
  ).toBeVisible()
  await expect(dialog.getByText('Choose a category.')).toBeVisible()

  await page.keyboard.press('Escape')
  await page.goto('/categories')
  await page.getByRole('button', { name: 'Add category' }).first().click()
  await dialog.getByLabel('Name').fill(' groceries ')
  await dialog.getByRole('button', { name: 'Add category' }).click()
  await expect(
    dialog.getByText('You already have a category with that name.')
  ).toBeVisible()
})

test('a repeating expense adds itself, can change and can stop', async ({
  page,
}) => {
  await page.clock.install({ time: new Date(2027, 2, 15, 12) })
  await page.goto('/repeating')
  await page
    .getByRole('button', { name: 'Add repeating expense' })
    .first()
    .click()
  const dialog = page.getByRole('dialog').first()
  await dialog.getByLabel('Amount').fill('900')
  await choose(page, 'Category', 'Housing')
  await dialog.getByRole('button', { name: /^First date:/ }).click()
  await pickDay(page, '2027', '0', 'January 31st')
  await expect(
    dialog.getByText(/^2 expenses are added now, up to today\./)
  ).toBeVisible()
  await dialog.getByRole('button', { name: 'Add expense' }).click()
  await expect(page.getByText(/Monthly, next on .*31/)).toBeVisible()

  // The app is opened again in April. March 31st was due, and is added once.
  await page.clock.setFixedTime(new Date(2027, 3, 2, 12))
  await page.goto('/expenses')
  await count(page, '3 expenses')
  await page.reload()
  await count(page, '3 expenses')

  await page.goto('/repeating')
  await page.getByRole('button', { name: /^Edit repeating/ }).click()
  await dialog.getByLabel('Amount').fill('950')
  await dialog.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByText(/950\.00/)).toBeVisible()
  await expect(page.getByText(/Monthly, next on .*30/)).toBeVisible()

  await page.getByRole('button', { name: /^Stop repeating/ }).click()
  await page.getByRole('button', { name: 'Stop', exact: true }).click()
  await expect(page.getByText('Nothing repeats yet')).toBeVisible()
  await page.goto('/expenses')
  await count(page, '3 expenses')
})

test('a budget carries over until it is changed or stopped', async ({
  page,
}) => {
  await page.goto('/budgets?month=2027-01')
  await page.getByRole('button', { name: 'Add budget' }).first().click()
  await choose(page, 'Category', 'Groceries')
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Monthly limit').fill('100')
  await dialog.getByRole('button', { name: 'Add budget' }).click()
  await expect(dialog).toBeHidden()

  await page.goto('/budgets?month=2027-03')
  await expect(page.getByText(/100\.00/).first()).toBeVisible()
  await page.getByRole('button', { name: /^Edit Groceries/ }).click()
  await dialog.getByLabel('Monthly limit').fill('250')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText(/250\.00/).first()).toBeVisible()

  await page.goto('/budgets?month=2027-05')
  await page.getByRole('button', { name: /^Stop Groceries/ }).click()
  await page.getByRole('button', { name: 'Stop', exact: true }).click()
  await expect(page.getByText(/^No budgets/)).toBeVisible()

  await page.goto('/budgets?month=2027-04')
  await expect(page.getByText(/250\.00/).first()).toBeVisible()
  await page.goto('/budgets?month=2027-02')
  await expect(page.getByText(/100\.00/).first()).toBeVisible()
})

test('back up, restore, undo and choose a currency', async ({ page }) => {
  await page.goto('/')
  await addExpense(page, '12.34', 'Health', '<b>"quoted"</b>')
  await page.goto('/settings')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save a backup' }).click()
  const file = await (await download).path()

  await page.goto('/expenses')
  await addExpense(page, '5', 'Transport')
  await count(page, '2 expenses')

  await page.goto('/settings')
  await page.getByLabel('Backup file').setInputFiles({
    name: 'photo.json',
    mimeType: 'application/json',
    buffer: Buffer.from('not json'),
  })
  await expect(
    page.getByText('That file is not a backup from this app.')
  ).toBeVisible()
  await page.getByLabel('Backup file').setInputFiles(file)
  await expect(page.getByText(/has 1 expense\./)).toBeVisible()
  await page.getByRole('button', { name: 'Restore', exact: true }).click()
  await expect(page.getByText('Backup restored')).toBeVisible()
  await page.goto('/expenses')
  await count(page, '1 expense')

  await page.goto('/settings')
  await page.getByRole('button', { name: 'Undo the last restore' }).click()
  await page.getByRole('button', { name: 'Undo restore', exact: true }).click()
  await expect(page.getByText('Put back what was there before')).toBeVisible()
  await page.getByLabel('Default currency').click()
  await page.getByRole('option', { name: 'INR', exact: true }).click()
  await expect(page.getByText('Default currency saved')).toBeVisible()
  await page.goto('/expenses')
  await count(page, '2 expenses')
  await page.getByRole('button', { name: 'Add expense' }).first().click()
  await expect(
    page.getByRole('dialog').getByRole('combobox', { name: 'Currency' })
  ).toHaveText('INR')
})

test('saves a daily backup in the chosen folder', async ({ page }) => {
  // The browser's private folder stands in for the one picked in the system dialog.
  await page.addInitScript(() => {
    Object.assign(window, {
      showDirectoryPicker: async () =>
        (await navigator.storage.getDirectory()).getDirectoryHandle('Backups', {
          create: true,
        }),
    })
  })
  const saved = () =>
    page.evaluate(async () => {
      const found: number[] = []
      for await (const handle of (await (await navigator.storage.getDirectory()).getDirectoryHandle('Backups')).values()) // prettier-ignore
        if (handle.kind === 'file')
          found.push(JSON.parse(await (await (handle as FileSystemFileHandle).getFile()).text()).data.expenses.length) // prettier-ignore
      return found
    })
  await page.goto('/')
  await addExpense(page, '1', 'Health')
  await page.goto('/settings')
  await page.getByRole('button', { name: 'Choose a folder' }).click()
  await expect(
    page.getByRole('button', { name: 'Change folder' })
  ).toBeVisible()
  await expect(page.getByText(/folder "Backups" on each day/)).toBeVisible()
  expect(await saved()).toEqual([1])
  await page.goto('/')
  await addExpense(page, '2', 'Health')
  await expect.poll(saved).toEqual([2])
})

test('works without internet', async ({ page, context }) => {
  await page.goto('/')
  await page.evaluate(() => navigator.serviceWorker.ready)
  await context.setOffline(true)
  await page.goto('/expenses')
  await addExpense(page, '7.50', 'Transport')
  await count(page, '1 expense')
  const report = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export' }).click()
  await page.getByRole('menuitem', { name: /^Excel report/ }).click()
  await report
  await page.goto('/')
  await expect(page.getByTestId('month-total')).toContainText('7.50')
})

test('two windows show the same data', async ({ page, context }) => {
  await page.goto('/expenses')
  const other = await context.newPage()
  await other.goto('/expenses')
  await addExpense(other, '3', 'Health')
  await count(page, '1 expense')
})

async function fits(page: Page, path: string) {
  await page.goto(path)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.waitForLoadState('networkidle')
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - innerWidth
  )
  expect(overflow, path).toBeLessThanOrEqual(0)
}

test('no page scrolls sideways', async ({ page }) => {
  await page.goto('/')
  await startExpense(page, '999999999999.99', 'Entertainment')
  await page.getByRole('dialog').getByLabel('Note (optional)').fill('x'.repeat(300)) // prettier-ignore
  await choose(page, 'Repeat', 'Every month')
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Add expense' })
    .click()
  await expect(page.getByTestId('month-total')).toBeVisible()
  for (const path of [
    '/',
    '/expenses',
    '/repeating',
    '/budgets',
    '/categories',
    '/settings',
  ])
    await fits(page, path)
})

test('clearing the filters clears all of them', async ({ page, isMobile }) => {
  await page.goto('/expenses')
  await addExpense(page, '5', 'Transport')
  const search = page.getByLabel('Search notes and categories')
  await search.fill('nothing')
  await expect(page).toHaveURL(/search=nothing/)
  await page.getByLabel('Category', { exact: true }).click()
  await page.getByRole('option', { name: 'Health', exact: true }).click()
  await expect(page).toHaveURL(/categoryId=/)
  await page.getByRole('button', { name: 'Clear' }).click()
  // Longer than the pause the search box waits for.
  await page.waitForTimeout(600)
  await expect(page).not.toHaveURL(/categoryId=|search=/)
  await count(page, '1 expense')

  // The address is emptied from outside the filters.
  await search.fill('nothing')
  await expect(page).toHaveURL(/search=nothing/)
  if (isMobile)
    await page.getByRole('button', { name: 'Toggle Sidebar' }).first().click()
  await page.getByRole('link', { name: 'Expenses' }).click()
  await expect(search).toHaveValue('')
})

test('columns sort in both directions', async ({ page, isMobile }) => {
  test.skip(isMobile, 'narrow screens show cards without column headers')
  await page.goto('/expenses')
  await addExpense(page, '20', 'Groceries')
  await addExpense(page, '5', 'Transport')
  await addExpense(page, '70', 'Housing')

  const amounts = page.locator('tbody tr td:nth-child(5)')
  const header = page.getByRole('columnheader', { name: 'Amount' })
  await header.getByRole('button').click()
  await expect(header).toHaveAttribute('aria-sort', 'descending')
  await expect(amounts).toHaveText([/70/, /20/, /5\.00/])
  await header.getByRole('button').click()
  await expect(header).toHaveAttribute('aria-sort', 'ascending')
  await expect(amounts).toHaveText([/5\.00/, /20/, /70/])
  await expect(
    page.getByRole('columnheader', { name: 'Date' }).getByRole('button')
  ).toBeVisible()
})

test('pick a date for an expense, then filter by a date range', async ({
  page,
}) => {
  await page.goto('/expenses')
  await startExpense(page, '42', 'Health')
  const dialog = page.getByRole('dialog').first()
  await dialog.getByRole('button', { name: /^Date:/ }).click()
  await pickDay(page, '2025', '1', 'February 14th')
  await expect(dialog.getByRole('button', { name: /^Date:.*14/ })).toBeVisible()
  await dialog.getByRole('button', { name: 'Add expense' }).click()
  await count(page, '1 expense')

  const dates = page.getByRole('button', { name: /^Dates:/ })
  const range = async (from: string, to: string) => {
    await dates.click()
    await pickDay(page, '2025', '1', from)
    await page
      .locator('td:not([data-outside])')
      .getByRole('button', { name: to })
      .click()
  }
  await range('February 10th', 'February 14th')
  await expect(page).toHaveURL(/from=2025-02-10&to=2025-02-14/)
  await count(page, '1 expense')
  await range('February 15th', 'February 20th')
  await expect(page.getByText('No matching expenses')).toBeVisible()

  await dates.click()
  await page.getByRole('button', { name: 'Any date', exact: true }).click()
  await count(page, '1 expense')
})

base.describe('when a part of the app is missing', () => {
  base.use({ serviceWorkers: 'block' })
  base('it says so and keeps the menu', async ({ page }) => {
    await page.route(/dashboard-.*js/, (route) => route.abort())
    await page.goto('/')
    await expect(page.getByText('This screen could not be shown')).toBeVisible()
    await page.goto('/expenses')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  })
})
