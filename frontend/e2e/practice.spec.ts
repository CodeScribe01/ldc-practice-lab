import { expect, test } from '@playwright/test'
import { registerCandidate } from './helpers.ts'

test('a new candidate registers, practises English typing and sees an official-method result', async ({ page }) => {
  await registerCandidate(page)
  await expect(page.getByRole('link', { name: 'Home', exact: true })).toBeVisible()

  await page.goto('/typing/en')
  await page.getByRole('radiogroup', { name: 'Time (minutes)' }).getByText('No limit').click()
  await page.getByRole('button', { name: 'Start', exact: true }).last().click()
  await page.waitForURL(/\/typing\/session\//)
  const box = page.getByLabel('Type the passage here')
  const passage = await page.getByLabel('Passage', { exact: true }).innerText()
  const words = passage.split(/\s+/).filter(Boolean).slice(0, 8)
  words[2] += 'x' // one wrong word
  await box.focus()
  await page.keyboard.type(words.join(' ') + ' ', { delay: 10 })

  // Official rules: Backspace stops at a committed word; Ctrl shortcuts do nothing.
  await page.keyboard.press('Backspace')
  await expect(page.getByText(/Backspace works only inside the word/)).toBeVisible()
  await page.keyboard.press('Control+a')
  await expect(box).toHaveValue(words.join(' ') + ' ')

  await page.getByRole('button', { name: 'Finish and see result' }).click()
  await page.waitForURL(/\/typing\/result\//)
  // 7 correct words × 0.05 = 0.35 marks
  await expect(page.locator('section[aria-labelledby=official]')).toContainText('0.35')
  // The typing-test sheet counts the wrong word as one full mistake, and says it is not RSSB marking.
  await expect(page.getByText('Practice measure · not RSSB marking')).toBeVisible()
  await expect(page.getByText('Full mistakes', { exact: true }).locator('..')).toContainText(/^Full mistakes1count/)

  // The attempt is stored on the server: it appears in the history after a reload.
  await page.goto('/history')
  await expect(page.getByText(/English typing|Practice/).first()).toBeVisible()
})

test('Excel guided practice: formulas earn marks and copy/paste is blocked', async ({ page }) => {
  await registerCandidate(page)
  await page.goto('/excel')
  const row = page.locator('li', { has: page.getByRole('link', { name: /official sample/i }) }).first()
  await row.getByRole('button', { name: 'Guided' }).click()
  await page.waitForURL(/\/efficiency\/[0-9a-f-]+$/)
  await expect(page.getByLabel('Worksheet grid')).toBeVisible()

  const nameBox = page.getByLabel('Name Box')
  const go = async (ref: string) => {
    await nameBox.click()
    await nameBox.fill(ref)
    await nameBox.press('Enter')
  }
  for (let r = 2; r <= 7; r++) {
    await go(`E${r}`)
    await page.keyboard.type(`=SUM(C${r}:D${r})`)
    await page.keyboard.press('Enter')
  }
  await go('A1:E1')
  await page.keyboard.press('Control+u')
  await go('A3:E3')
  await page.keyboard.press('Control+b')
  await go('A5')
  await page.keyboard.press('Control+u')
  await page.keyboard.press('Control+c')
  await expect(page.getByText(/Cut, Copy and Paste are disabled/).first()).toBeVisible()

  await page.getByRole('button', { name: 'Check my work' }).click()
  await expect(page.getByText(/Check: 5 \/ 5/)).toBeVisible()
  await page.getByRole('button', { name: /^Submit/ }).first().click()
  await page.getByRole('button', { name: 'Submit and see marks' }).click()
  await page.waitForURL(/\/efficiency\/[0-9a-f-]+\/result/)
  await expect(page.locator('p.text-4xl').first()).toHaveText(/5\s*\/\s*5/)
})

test('signed-out visitors are sent to the login page', async ({ page }) => {
  await page.goto('/analytics')
  await page.waitForURL(/\/login\?next=/)
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
})
