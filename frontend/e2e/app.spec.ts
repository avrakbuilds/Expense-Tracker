import { readFile } from 'node:fs/promises'
import { expect, type Page, test } from '@playwright/test'

const password = 'correct horse 42'

async function register(page: Page) {
  const username = crypto.randomUUID().slice(0, 20)
  await page.goto('/register')
  await page.getByLabel('Username').fill(username)
  await page.getByLabel(/^Email/).fill(`${username}@example.com`)
  await page.getByLabel(/^Password/).fill(password)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
  return username
}

async function choose(page: Page, label: string, option: string) {
  await page.getByRole('dialog').getByLabel(label).click()
  await page.getByRole('option', { name: option, exact: true }).click()
}

async function addExpense(
  page: Page,
  amount: string,
  category: string,
  note = ''
) {
  await page
    .getByRole('button', { name: /^Add (your first )?expense$/ })
    .first()
    .click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Amount').fill(amount)
  await choose(page, 'Category', category)
  await dialog.getByLabel('Note (optional)').fill(note)
  await dialog.getByRole('button', { name: 'Add expense' }).click()
  await expect(dialog).toBeHidden()
}

test('record spending, get a budget warning, export it', async ({ page }) => {
  await register(page)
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
  await expect(page.getByText('1 expense', { exact: true })).toBeVisible()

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
  await register(page)
  await page.getByRole('button', { name: 'Add expense', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Amount').fill('1.005')
  await dialog.getByRole('button', { name: 'Add expense' }).click()
  await expect(
    dialog.getByText('Enter an amount above 0, like 12.50.')
  ).toBeVisible()
  await expect(dialog.getByText('Choose a category.')).toBeVisible()
})

test('logging out protects the pages and logging in returns to them', async ({
  page,
  isMobile,
}) => {
  const username = await register(page)
  if (isMobile)
    await page.getByRole('button', { name: 'Toggle Sidebar' }).first().click()
  await page.getByRole('button', { name: 'Log out' }).click()
  await expect(page.getByRole('heading', { name: 'Log in' })).toBeVisible()

  await page.goto('/categories')
  await page.getByLabel('Username or email').fill(username)
  await page.getByLabel('Password', { exact: true }).fill('wrong password')
  await page.getByRole('button', { name: 'Log in' }).click()
  await expect(page.getByText(/email or password is wrong/)).toBeVisible()
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Log in' }).click()
  await expect(page.getByRole('heading', { name: 'Categories' })).toBeVisible()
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
  for (const path of ['/login', '/register']) await fits(page, path)
  await register(page)
  await addExpense(page, '999999999999.99', 'Entertainment', 'x'.repeat(300))
  for (const path of [
    '/',
    '/expenses',
    '/budgets',
    '/categories',
    '/profile',
  ]) {
    await fits(page, path)
  }
})

test('columns sort in both directions', async ({ page, isMobile }) => {
  test.skip(isMobile, 'narrow screens show cards without column headers')
  await register(page)
  await addExpense(page, '20', 'Groceries')
  await addExpense(page, '5', 'Transport')
  await addExpense(page, '70', 'Housing')
  await page.goto('/expenses')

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
  await register(page)
  await page.goto('/expenses')
  await page.getByRole('button', { name: 'Add expense' }).first().click()
  const dialog = page.getByRole('dialog').first()
  await dialog.getByLabel('Amount').fill('42')
  await choose(page, 'Category', 'Health')

  const pick = (label: string, option: string) =>
    page.getByRole('combobox', { name: label }).selectOption(option)
  const day = (name: string) =>
    page.locator('td:not([data-outside])').getByRole('button', { name })
  await dialog.getByRole('button', { name: /^Date:/ }).click()
  await pick('Choose the Year', '2025')
  await pick('Choose the Month', '1')
  await day('February 14th').click()
  await expect(dialog.getByRole('button', { name: /^Date:.*14/ })).toBeVisible()
  await dialog.getByRole('button', { name: 'Add expense' }).click()
  await expect(page.getByText('1 expense', { exact: true })).toBeVisible()

  const dates = page.getByRole('button', { name: /^Dates:/ })
  const range = async (from: string, to: string) => {
    await dates.click()
    await pick('Choose the Year', '2025')
    await pick('Choose the Month', '1')
    await day(from).click()
    await day(to).click()
  }
  await range('February 10th', 'February 14th')
  await expect(page).toHaveURL(/from=2025-02-10&to=2025-02-14/)
  await expect(page.getByText('1 expense', { exact: true })).toBeVisible()
  await range('February 15th', 'February 20th')
  await expect(page.getByText('No matching expenses')).toBeVisible()

  await dates.click()
  await page.getByRole('button', { name: 'Any date', exact: true }).click()
  await expect(page.getByText('1 expense', { exact: true })).toBeVisible()
})

test('manage the profile, then delete the account', async ({ page }) => {
  const username = await register(page)
  await page.goto('/profile')

  const renamed = `${username.slice(0, 15)}.new`
  await page.getByLabel('Username').fill(renamed)
  await page.getByRole('button', { name: 'Save username' }).click()
  await expect(page.getByText('Username saved')).toBeVisible()

  await page.getByLabel('Default currency').click()
  await page.getByRole('option', { name: 'INR', exact: true }).click()
  await expect(page.getByText('Default currency saved')).toBeVisible()

  await page.getByLabel('Current password').fill('not my password')
  await page.getByLabel(/^New password/).fill('a brand new secret')
  await page.getByRole('button', { name: 'Change password' }).click()
  await expect(
    page.getByText('That is not your current password.')
  ).toBeVisible()
  await page.getByLabel('Current password').fill(password)
  await page.getByRole('button', { name: 'Change password' }).click()
  await expect(page.getByText('Password changed')).toBeVisible()

  await page.goto('/expenses')
  await expect(page.getByRole('button', { name: 'Export' })).toBeDisabled()
  await page.getByRole('button', { name: 'Add expense' }).first().click()
  await expect(
    page.getByRole('dialog').getByRole('combobox', { name: 'Currency' })
  ).toHaveText('INR')
  await page.keyboard.press('Escape')

  await page.goto('/profile')
  await page.getByRole('button', { name: 'Delete account' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel(/^Enter your password/).fill('a brand new secret')
  await dialog.getByRole('button', { name: 'Delete account' }).click()
  await expect(page.getByRole('heading', { name: 'Log in' })).toBeVisible()

  await page.getByLabel('Username or email').fill(renamed)
  await page.getByLabel('Password', { exact: true }).fill('a brand new secret')
  await page.getByRole('button', { name: 'Log in' }).click()
  await expect(page.getByText(/email or password is wrong/)).toBeVisible()
})
