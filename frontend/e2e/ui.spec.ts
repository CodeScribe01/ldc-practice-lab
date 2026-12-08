import { expect, test } from '@playwright/test'
import { registerCandidate } from './helpers.ts'

test('appearance settings: brightness, accent, text size and navigation apply at once and survive a reload', async ({ page }) => {
  await registerCandidate(page)
  const html = page.locator('html')
  // Default: soft light theme (no pure-white page) with the sidebar.
  await expect(html).toHaveAttribute('data-brightness', '2')
  await expect(page.getByRole('complementary', { name: 'Sidebar' })).toBeVisible()
  const canvas = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  expect(await canvas()).toBe('rgb(233, 236, 239)')

  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await expect(page).toHaveURL(/\/settings$/)
  await page.getByText('Dimmest', { exact: true }).click()
  await expect(html).toHaveAttribute('data-brightness', '0')
  expect(await canvas()).toBe('rgb(220, 223, 228)')

  await page.getByText('Teal', { exact: true }).click()
  await expect(html).toHaveAttribute('data-accent', 'teal')
  await page.getByRole('radiogroup', { name: 'Text size' }).getByText('Larger').click()
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe('18px')

  await page.getByText('Top bar', { exact: true }).click()
  await expect(page.getByRole('complementary', { name: 'Sidebar' })).toHaveCount(0)
  await expect(page.getByRole('banner').getByRole('link', { name: 'Mock exam' })).toBeVisible()

  await page.reload()
  await expect(html).toHaveAttribute('data-brightness', '0')
  await expect(html).toHaveAttribute('data-accent', 'teal')
  await expect(page.getByRole('complementary', { name: 'Sidebar' })).toHaveCount(0)

  // Test screens keep the exam's own text size.
  await page.goto('/practice/en')
  await page.getByRole('button', { name: 'Practice', exact: true }).first().click()
  await page.waitForURL(/\/typing\/session\//)
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe('16px')

  await page.goto('/settings')
  await page.getByRole('button', { name: 'Reset to defaults' }).click()
  await expect(html).toHaveAttribute('data-brightness', '2')
  await expect(page.getByRole('complementary', { name: 'Sidebar' })).toBeVisible()
})

test('practice page: four papers, three levels and the other papers for each', async ({ page }) => {
  await registerCandidate(page)
  await page.getByRole('link', { name: 'Practice', exact: true }).click()
  await expect(page).toHaveURL(/\/practice\/hi$/)
  await expect(page.getByRole('heading', { name: 'Hindi typing', level: 1 })).toBeVisible()
  for (const level of ['Medium', 'Hard', 'Extreme']) await expect(page.getByRole('heading', { name: level, level: 3 }).first()).toBeVisible()
  await expect(page.getByRole('heading', { name: 'More papers' })).toBeVisible()

  await page.getByRole('navigation', { name: 'Papers' }).getByRole('link', { name: /Excel/ }).click()
  await expect(page).toHaveURL(/\/practice\/excel$/)
  await expect(page.getByRole('link', { name: /Official sample questions — English efficiency/ })).toBeVisible()
  // The old hub address still works.
  await page.goto('/word')
  await expect(page).toHaveURL(/\/practice\/word$/)
  await expect(page.getByText(/15 tasks/)).toBeVisible()
})

test('typing tests: chosen time and free Backspace apply to the test and show on the result', async ({ page }) => {
  await registerCandidate(page)
  await page.goto('/typing/en')
  await expect(page.getByRole('list', { name: 'English tests' }).getByRole('listitem').first()).toContainText('1')
  await page.getByRole('radiogroup', { name: 'Time (minutes)' }).getByText('1', { exact: true }).click()
  await page.getByRole('radiogroup', { name: 'Backspace' }).getByText('Free', { exact: true }).click()
  await expect(page.getByText(/each start uses: 1 min, backspace free/)).toBeVisible()

  await page.getByRole('button', { name: 'Start', exact: true }).first().click()
  await page.waitForURL(/\/typing\/session\//)
  await expect(page.getByRole('timer')).toBeVisible()
  const box = page.getByLabel('Type the passage here')
  const words = (await page.getByLabel('Passage', { exact: true }).innerText()).split(/\s+/).filter(Boolean).slice(0, 4)
  await box.focus()
  await page.keyboard.type(words.join(' ') + ' zz', { delay: 10 })
  // Free Backspace: the typed "zz" and the space before it can be removed.
  for (let i = 0; i < 3; i++) await page.keyboard.press('Backspace')
  await expect(box).toHaveValue(words.join(' '))

  await page.getByRole('button', { name: 'Submit now' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Submit' }).click()
  await page.waitForURL(/\/typing\/result\//)
  await expect(page.getByText(/1 min · Backspace free/)).toBeVisible()
  await expect(page.getByRole('button', { name: /Next: test 2/ })).toBeVisible()
})

test('typing tests: a Hindi test typed on the Mangal InScript keyboard is shown in Unicode and marked', async ({ page }) => {
  await registerCandidate(page)
  await page.goto('/typing/hi')
  await page.getByRole('radiogroup', { name: 'Hindi keyboard' }).getByText('Mangal · InScript', { exact: true }).click()
  await expect(page.getByText(/each start uses: 10 min, backspace in current word, Mangal · InScript/)).toBeVisible()

  await page.getByRole('button', { name: 'Start', exact: true }).first().click()
  await page.waitForURL(/\/typing\/session\//)
  await expect(page.getByText('Hindi typing (Mangal · InScript)')).toBeVisible()
  const box = page.getByLabel('Type the Hindi passage here (Mangal · InScript)')
  await box.focus()
  // Keys by position: K = क, F = ि, E = ा. Backspace removes the last letter of the word being typed.
  for (const k of ['KeyK', 'KeyF', 'Space', 'KeyK', 'KeyF', 'Backspace', 'KeyE']) await page.keyboard.press(k)
  await expect(box).toHaveValue('कि का')

  await page.getByRole('button', { name: 'Submit now' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Submit' }).click()
  await page.waitForURL(/\/typing\/result\//)
  await expect(page.getByText(/Mangal · InScript keyboard/)).toBeVisible()
  await expect(page.getByText('Practice measure · not RSSB marking')).toBeVisible()
})
