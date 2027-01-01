// Tests the real Windows app. Set ET_EXE to the built "Expense Tracker.exe".
import { type ChildProcess, spawn } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { chromium, expect, type Page, test } from '@playwright/test'

const exe = process.env.ET_EXE

/** Starts the app, runs the steps in its window, and closes it. */
async function run(data: string, steps: (page: Page) => Promise<void>) {
  // Windows picks a free port and the window writes it here, so the test can't reach another program.
  const portFile = path.join(data, 'window', 'EBWebView', 'DevToolsActivePort')
  rmSync(portFile, { force: true })
  const app: ChildProcess = spawn(exe!, {
    env: {
      ...process.env,
      ET_DATA: data,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=0',
    },
  })
  const closed = new Promise((resolve) => app.once('exit', resolve))
  try {
    let port = ''
    await expect(() => {
      port = readFileSync(portFile, 'utf8').split('\n')[0]
      expect(port).toMatch(/^\d+$/)
    }).toPass({ timeout: 20_000 })
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`)
    const page = browser.contexts()[0].pages()[0]
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    page.on('pageerror', (error) => errors.push(error.message))
    page.setDefaultTimeout(8_000)
    await page.waitForURL('https://expense-tracker.example/**')
    await steps(page)
    await browser.close()
  } finally {
    // Without /F, so that it closes like a click on the X.
    spawn('taskkill', ['/PID', String(app.pid)])
    await closed
  }
}
const errors: string[] = []

test('the Windows app works without a server and keeps its data', async ({
  isMobile,
}) => {
  test.skip(!exe || isMobile, 'needs ET_EXE')
  const data = mkdtempSync(path.join(tmpdir(), 'expense-tracker-'))

  await run(data, async (page) => {
    await page.getByRole('button', { name: 'Add your first expense' }).click()
    await page.getByLabel('Amount').fill('12.50')
    await page.getByLabel('Category').click()
    await page.getByRole('option', { name: 'Groceries' }).click()
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Add expense' })
      .click()
    await expect(page.getByText('12.50').first()).toBeVisible()

    const backups = path.join(data, 'backups')
    await expect(() => {
      const [name] = readdirSync(backups).filter((n) => n.endsWith('.json'))
      expect(readFileSync(path.join(backups, name), 'utf8')).toContain('1250')
    }).toPass({ timeout: 8_000 })
    await page.getByRole('link', { name: 'Settings' }).click()
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Save a backup' }).click()
    expect((await download).suggestedFilename()).toMatch(/\.json$/)

    await page.getByRole('link', { name: 'Expenses' }).click()
    await page.reload()
    await expect(page.getByText('1 expense')).toBeVisible()

    await page.evaluate(() => (location.href = 'https://example.com/'))
    await expect(page).toHaveURL('https://expense-tracker.example/expenses')
    expect(
      await page.evaluate(() => navigator.serviceWorker.getRegistrations())
    ).toHaveLength(0)
  })
  await run(data, async (page) => {
    await page.getByRole('link', { name: 'Expenses' }).click()
    await expect(page.getByText('1 expense')).toBeVisible()
  })
  expect(errors).toEqual([])
})
