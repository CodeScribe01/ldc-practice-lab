import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

/**
 * The production build under /ldc-practice-lab/, served like GitHub Pages. Every test starts with an empty browser
 * profile, so it also proves that nothing comes from a server: all data is created in the browser.
 */

/** Console errors and failed requests, except the 404 status GitHub Pages gives a deep link (the page still renders). */
function watchErrors(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  page.on('console', (m) => {
    if (m.type() === 'error' && !/status of 404/.test(m.text())) errors.push(`console: ${m.text()}`)
  })
  page.on('requestfailed', (r) => errors.push(`requestfailed: ${r.url()} ${r.failure()?.errorText ?? ''}`))
  page.on('request', (r) => {
    const sameSite = /^http:\/\/localhost:4199\/ldc-practice-lab(\/|$)/.test(r.url())
    if (!sameSite && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) errors.push(`external request: ${r.url()}`)
  })
  return errors
}

/** Types the first words of an English practice passage (the third one misspelt) and returns the expected text. */
async function typeEnglishPractice(page: Page) {
  await page.goto('typing/en')
  await page.getByRole('radiogroup', { name: 'Time (minutes)' }).getByText('No limit').click()
  await page.getByRole('button', { name: 'Start', exact: true }).last().click()
  await page.waitForURL(/\/ldc-practice-lab\/typing\/session\//)
  const box = page.getByLabel('Type the passage here')
  const passage = await page.getByLabel('Passage', { exact: true }).innerText()
  const words = passage.split(/\s+/).filter(Boolean).slice(0, 8)
  words[2] += 'x'
  await box.focus()
  await page.keyboard.type(words.join(' ') + ' ', { delay: 10 })
  return words.join(' ') + ' '
}

test('deep links and refreshes work under the repository base path, with every asset from the site itself', async ({ page }) => {
  const errors = watchErrors(page)
  const res = await page.goto('about')
  expect(res?.status()).toBe(404) // GitHub Pages answers a deep link with 404.html, which is the app
  await expect(page.getByRole('heading', { name: 'Sources and exam rules' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'About this edition' })).toBeVisible()

  await page.goto('papers')
  await expect(page.getByRole('heading', { name: 'Paper library' })).toBeVisible()
  await expect(page.getByText(/MODEL PAPER · English efficiency/).first()).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Paper library' })).toBeVisible()

  await page.getByRole('link', { name: 'Home', exact: true }).first().click()
  await expect(page).toHaveURL(/^http:\/\/localhost:4199\/ldc-practice-lab\/?$/)
  await expect(page.getByRole('heading', { name: 'Your four papers' })).toBeVisible()
  await page.reload() // GitHub Pages (and serve-pages.mjs) redirect /ldc-practice-lab to /ldc-practice-lab/
  await expect(page).toHaveURL('http://localhost:4199/ldc-practice-lab/')
  await expect(page.getByRole('heading', { name: 'Your four papers' })).toBeVisible()

  const missing = await page.goto('no/such/page')
  expect(missing?.status()).toBe(404)
  await expect(page.getByText('Page not found')).toBeVisible()
  expect(errors).toEqual([])
})

test('English typing: autosave survives a refresh; result, dashboard and history persist', async ({ page }) => {
  const typed = await typeEnglishPractice(page)
  await page.waitForTimeout(3000) // autosave (debounced)
  await page.reload()
  await expect(page.getByLabel('Type the passage here')).toHaveValue(typed)

  await page.getByRole('button', { name: 'Finish and see result' }).click()
  await page.waitForURL(/\/typing\/result\//)
  // 7 correct words × 0.05 = 0.35 marks (official method)
  await expect(page.locator('section[aria-labelledby=official]')).toContainText('0.35')
  await page.reload()
  await expect(page.locator('section[aria-labelledby=official]')).toContainText('0.35')

  await page.goto('history')
  await expect(page.getByRole('cell', { name: /English|Practice|passage/i }).first()).toBeVisible()
  await page.goto('analytics')
  await expect(page.getByText(/No .*typing.* yet/i)).toHaveCount(0)
})

test('Excel guided practice: formulas are evaluated in the browser and copy/paste is blocked', async ({ page }) => {
  await page.goto('excel')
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

test('Word guided practice: formatting is checked in the browser', async ({ page }) => {
  await page.goto('word')
  const row = page.locator('li', { has: page.getByRole('link', { name: /official sample/i }) }).first()
  await row.getByRole('button', { name: 'Guided' }).click()
  await page.waitForURL(/\/efficiency\/[0-9a-f-]+$/)
  await page.getByRole('button', { name: 'Check my work' }).click()
  await expect(page.getByText(/Check: 0 \/ 5/)).toBeVisible()
})

test('full examination: four papers, 10-minute clocks, automatic submission, confirmation, 100-mark result sheet', async ({ page }) => {
  test.setTimeout(5 * 60_000)
  await page.clock.install()
  await page.goto('exam')
  await expect(page.getByRole('heading', { name: 'All four papers, in order' })).toBeVisible()
  await page.getByRole('button', { name: 'Start the examination' }).click()
  await page.waitForURL(/\/exam\/[0-9a-f-]+$/)
  const examUrl = page.url()

  await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible()
  await page.getByLabel('Keyboard check').press('a')
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'I agree — continue' }).click()
  await page.getByRole('button', { name: 'Skip practice test — start Paper 1' }).click()

  // Paper 1: Hindi typing in DevLys keystrokes. No early submission; a refresh keeps the clock and the text.
  const hindiBox = page.getByLabel('Type the Hindi passage here (DevLys 010)')
  await expect(hindiBox).toBeVisible()
  await hindiBox.focus()
  await page.keyboard.type('vkt dk ;qx ', { delay: 20 })
  await expect(page.getByRole('button', { name: /Submit now|Finish/ })).toHaveCount(0)
  await page.clock.runFor(3000) // autosave
  await page.reload()
  await expect(page.getByLabel('Type the Hindi passage here (DevLys 010)')).toHaveValue(/^vkt dk ;qx/)

  const runOutTheClock = async () => {
    await page.clock.fastForward('10:30')
    await expect(page.getByRole('heading', { name: 'Confirmation', exact: true })).toBeVisible({ timeout: 30_000 })
  }
  await runOutTheClock()
  await page.getByRole('button', { name: 'Confirm', exact: true }).click()

  // Paper 2: English typing
  await page.getByRole('button', { name: 'Start now' }).click()
  const englishBox = page.getByLabel('Type the passage here')
  await expect(englishBox).toBeVisible()
  await englishBox.focus()
  await page.keyboard.type('The ', { delay: 20 })
  await runOutTheClock()
  await page.getByRole('button', { name: 'Confirm', exact: true }).click()

  // Paper 3: Word, Paper 4: Excel (the last one is left unconfirmed and confirms itself when the window closes)
  await page.getByRole('button', { name: 'Start now' }).click()
  await expect(page.getByRole('button', { name: 'Check my work' })).toHaveCount(0)
  await runOutTheClock()
  await page.getByRole('button', { name: 'Confirm', exact: true }).click()
  await page.getByRole('button', { name: 'Start now' }).click()
  await expect(page.getByLabel('Name Box')).toBeVisible({ timeout: 30_000 })
  await runOutTheClock()
  await page.clock.fastForward('01:05')

  await expect(page.getByRole('heading', { name: 'Your files uploaded successfully' })).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'View result sheet' }).click()
  await page.waitForURL(`${examUrl}/result`)
  const rows = page.locator('table tbody tr')
  await expect(rows).toHaveCount(4)
  for (let i = 0; i < 4; i++) await expect(rows.nth(i)).toContainText('25')
  await expect(page.getByText(/not an RSSB result/i)).toBeVisible()
  await expect(page.getByRole('row', { name: /Total/ })).toContainText('100')

  await page.reload()
  await expect(rows).toHaveCount(4)
  await page.goto('')
  await expect(page.getByText(/1\s*\/\s*1|completed/i).first()).toBeVisible()
})

test('practice page: four papers, three levels; old hub addresses still work', async ({ page }) => {
  await page.goto('')
  await page.getByRole('link', { name: 'Practice', exact: true }).click()
  await expect(page).toHaveURL(/\/practice\/hi$/)
  await expect(page.getByRole('heading', { name: 'Hindi typing', level: 1 })).toBeVisible()
  for (const level of ['Medium', 'Hard', 'Extreme']) await expect(page.getByRole('heading', { name: level, level: 3 }).first()).toBeVisible()
  await page.getByRole('navigation', { name: 'Papers' }).getByRole('link', { name: /Excel/ }).click()
  await expect(page).toHaveURL(/\/practice\/excel$/)
  await page.goto('word')
  await expect(page).toHaveURL(/\/practice\/word$/)
})

test('typing tests: chosen time and free Backspace apply to the test and show on the result', async ({ page }) => {
  await page.goto('typing/en')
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
  for (let i = 0; i < 3; i++) await page.keyboard.press('Backspace')
  await expect(box).toHaveValue(words.join(' '))

  await page.getByRole('button', { name: 'Submit now' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Submit' }).click()
  await page.waitForURL(/\/typing\/result\//)
  await expect(page.getByText(/1 min · Backspace free/)).toBeVisible()
})

/** The DevLys 010 keystroke text of the typing attempt in progress (the page shows its Unicode reading without the font). */
const devlysKeystrokes = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<string>((resolve, reject) => {
        const open = indexedDB.open('ldc-static')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const all = open.result.transaction('typing').objectStore('typing').getAll()
          all.onsuccess = () => resolve((all.result as { status: string; passage: { text: string } }[]).find((a) => a.status === 'in-progress')!.passage.text)
        }
      }),
  )

for (const [language, font] of [['en', ''], ['hi', 'DevLys font'], ['hi', 'no DevLys font']] as const) {
  test(`typing test (${language === 'en' ? 'English' : `Hindi, ${font}`}): the passage scrolls with the word being typed, which stays in view`, async ({ page }) => {
    test.setTimeout(3 * 60_000)
    if (font === 'no DevLys font') {
      // The app finds the font by measuring text with it; measuring every font alike makes it look not installed,
      // so the passage is shown in its Unicode reading.
      await page.addInitScript(() => {
        const measure = CanvasRenderingContext2D.prototype.measureText
        CanvasRenderingContext2D.prototype.measureText = function (text: string) {
          const font = this.font
          this.font = '16px monospace'
          const m = measure.call(this, text)
          this.font = font
          return m
        }
      })
    }
    await page.goto(`typing/${language}`)
    await page.getByRole('radiogroup', { name: 'Time (minutes)' }).getByText('No limit').click()
    await page.getByRole('button', { name: 'Start', exact: true }).last().click()
    await page.waitForURL(/\/typing\/session\//)
    const passage = page.getByLabel('Passage', { exact: true })
    const text = language === 'en' ? await passage.innerText() : await devlysKeystrokes(page)
    const words = text.split(/\s+/).filter(Boolean)
    const box = page.getByLabel(language === 'en' ? 'Type the passage here' : 'Type the Hindi passage here (DevLys 010)')
    await box.focus()
    // Type until the passage has scrolled by more than its own height (or to the end). One scroll moves it by less than
    // two thirds of its height, so more than three quarters means the word stayed in view through at least two scrolls.
    const height = await passage.evaluate((v) => v.clientHeight)
    for (const word of words) {
      await page.keyboard.type(word + ' ')
      // The highlighted word, and the line after it, are inside the passage box once any scrolling has finished.
      await expect
        .poll(() =>
          passage.evaluate((view) => {
            const w = view.querySelector('[aria-current="true"]')
            if (!w) return 'no word highlighted'
            const v = view.getBoundingClientRect()
            const r = w.getBoundingClientRect()
            return r.top >= v.top && r.bottom + r.height <= v.bottom ? 'in view' : `out of view: word ${Math.round(r.top - v.top)}..${Math.round(r.bottom - v.top)} px, box ${Math.round(v.height)} px`
          }),
        )
        .toBe('in view')
      if ((await passage.evaluate((v) => v.scrollTop)) > height) break
    }
    expect(await passage.evaluate((v) => v.scrollTop)).toBeGreaterThan(0.75 * height)
    if (font === 'no DevLys font') await expect(page.getByText('Your typing (Unicode view)')).toBeVisible()
    if (font === 'DevLys font') await expect(page.getByText('DevLys 010 installed')).toBeVisible()
    await page.screenshot({ path: test.info().outputPath('scrolled.png') })
  })
}

test('backup: download, delete everything, restore', async ({ page }, testInfo) => {
  await typeEnglishPractice(page)
  await page.getByRole('button', { name: 'Finish and see result' }).click()
  await page.waitForURL(/\/typing\/result\//)

  await page.goto('settings')
  const counts = page.getByTestId('record-counts')
  await expect(counts).toContainText('1 typing')
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download backup (JSON)' }).click()])
  expect(download.suggestedFilename()).toMatch(/^ldc-practice-backup-\d{4}-\d{2}-\d{2}\.json$/)
  const file = testInfo.outputPath('backup.json')
  await download.saveAs(file)
  const backup = JSON.parse(readFileSync(file, 'utf8')) as { app: string; typing: unknown[] }
  expect(backup.app).toBe('ldc-practice-lab-static')
  expect(backup.typing).toHaveLength(1)

  await page.getByRole('button', { name: 'Delete all attempts…' }).click()
  await page.getByRole('button', { name: 'Delete everything' }).click()
  await expect(counts).toContainText('0 typing')
  await page.reload()
  await expect(counts).toContainText('0 typing')

  await page.getByLabel('Backup file').setInputFiles(file)
  await expect(page.getByRole('heading', { name: 'Restore this backup?' })).toBeVisible()
  await page.getByRole('button', { name: 'Replace my data' }).click()
  await expect(counts).toContainText('1 typing')
  await page.goto('history')
  await expect(page.getByRole('cell', { name: /English|Practice|passage/i }).first()).toBeVisible()

  // A file that is not a backup is refused with a reason, and nothing changes.
  await page.goto('settings')
  await page.getByLabel('Backup file').setInputFiles({ name: 'notes.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":1}') })
  await expect(page.getByText(/not a backup made by LDC Practice Lab/)).toBeVisible()
  await expect(counts).toContainText('1 typing')
})
