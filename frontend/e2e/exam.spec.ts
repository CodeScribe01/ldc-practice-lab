import { expect, test, type Page } from '@playwright/test'
import { importShortExamPapers, registerCandidate } from './helpers.ts'

/** Waits for the paper's clock to run out, then confirms the preview with the password. */
async function confirmPaper(page: Page, password: string) {
  await expect(page.getByRole('heading', { name: 'Confirmation', exact: true })).toBeVisible({ timeout: 90_000 })
  await page.getByLabel('Please enter your password and confirm your work').fill(password)
  await page.getByRole('button', { name: 'Confirm', exact: true }).click()
}

async function startNext(page: Page) {
  await page.getByRole('button', { name: 'Start now' }).click()
}

test('full examination simulation: four papers in order, auto-submission, confirmation and result sheet', async ({ page, request }) => {
  test.setTimeout(8 * 60_000)
  const papers = await importShortExamPapers(request, 20)
  const { password } = await registerCandidate(page)

  await page.goto('/exam')
  const selects = page.locator('label').filter({ has: page.locator('select') }).locator('select')
  await expect(selects).toHaveCount(4, { timeout: 60_000 }) // first page of the run: Vite compiles the app on demand
  await selects.nth(0).selectOption(papers.hindi)
  await selects.nth(1).selectOption(papers.english)
  await selects.nth(2).selectOption(papers.word)
  await selects.nth(3).selectOption(papers.excel)
  await page.getByRole('button', { name: 'Start the examination' }).click()
  await page.waitForURL(/\/exam\/[0-9a-f-]+$/)
  const examUrl = page.url()

  // Instructions, peripheral check, agreement
  await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible()
  await page.getByLabel('Keyboard check').press('a')
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'I agree — continue' }).click()
  await page.getByRole('button', { name: 'Skip practice test — start Paper 1' }).click()

  // Paper 1: Hindi typing (DevLys keystrokes). No feedback, no early submission.
  const hindiBox = page.getByLabel('Type the Hindi passage here (DevLys 010)')
  await expect(hindiBox).toBeVisible()
  await hindiBox.focus()
  await page.keyboard.type('vkt dk ;qx ', { delay: 20 })
  await expect(page.getByRole('button', { name: /Submit now|Finish/ })).toHaveCount(0)
  // A reload keeps the same clock and the typed text (server deadline + autosave).
  await page.waitForTimeout(2500)
  await page.reload()
  await expect(page.getByLabel('Type the Hindi passage here (DevLys 010)')).toHaveValue(/^vkt dk ;qx/)
  await confirmPaper(page, password)

  // Paper 2: English typing
  await startNext(page)
  const englishBox = page.getByLabel('Type the passage here')
  await expect(englishBox).toBeVisible()
  await englishBox.focus()
  await page.keyboard.type('The ', { delay: 20 })
  await confirmPaper(page, password)

  // Paper 3: Word
  await startNext(page)
  const p4 = page.locator('[data-block-id="p4"]')
  await expect(p4).toBeVisible({ timeout: 30_000 })
  await p4.click({ clickCount: 3 })
  await page.keyboard.press('Control+b')
  await expect(page.getByRole('button', { name: 'Check my work' })).toHaveCount(0)
  await confirmPaper(page, password)

  // Paper 4: Excel
  await startNext(page)
  const nameBox = page.getByLabel('Name Box')
  await expect(nameBox).toBeVisible({ timeout: 30_000 })
  await nameBox.click()
  await nameBox.fill('E2')
  await nameBox.press('Enter')
  await page.keyboard.type('=SUM(C2:D2)')
  await page.keyboard.press('Enter')
  await confirmPaper(page, password)

  await expect(page.getByRole('heading', { name: 'Your files uploaded successfully' })).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'View result sheet' }).click()
  await page.waitForURL(`${examUrl}/result`)
  const rows = page.locator('table tbody tr')
  await expect(rows).toHaveCount(4)
  await expect(page.getByText(/not an RSSB result/i)).toBeVisible()
})
