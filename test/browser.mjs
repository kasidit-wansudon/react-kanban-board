// Drives the example in a real Chrome: jsdom has no layout, so dragging can only be checked here.
//   npm run test:browser            CHROME_PATH=/path/to/chrome and PORT=5173 can be set
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import { createServer } from 'vite'

// The browser at CHROME_PATH, else an installed Chrome or Chromium
const executablePath = process.env.CHROME_PATH || [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((path) => existsSync(path))
if (!executablePath) {
  console.error('No Chrome or Chromium found. Name one: CHROME_PATH=/path/to/chrome npm run test:browser')
  process.exit(1)
}
const example = fileURLToPath(new URL('../example', import.meta.url))
const server = await createServer({
  root: example,
  configFile: `${example}/vite.config.ts`,
  server: { port: Number(process.env.PORT ?? 5173) },
  logLevel: 'error',
})
await server.listen()
const browser = await puppeteer.launch({
  executablePath,
})

let page
const problems = []
async function open(viewport) {
  await page?.close()
  page = await browser.newPage()
  page.on('pageerror', (error) => problems.push(String(error)))
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.text().includes('503')) problems.push(message.text())
  })
  await page.setViewport({ width: 1300, height: 800, ...viewport })
  await page.goto(server.resolvedUrls.local[0])
  await page.waitForSelector('[data-card="a"]')
}
const layout = () =>
  page.$$eval('[data-lane]', (lanes) =>
    lanes.map((lane) => [...lane.querySelectorAll('[data-card]')].map((card) => card.dataset.card).join(' ')).join(' | '),
  )
const box = (id) =>
  page.$eval(`[data-card="${id}"], [data-lane="${id}"]`, (element) => {
    const { x, y, width, height } = element.getBoundingClientRect()
    return { x: x + width / 2, top: y, bottom: y + height, middle: y + height / 2 }
  })
const saved = () => page.waitForFunction(() => document.querySelector('output').textContent === 'All changes saved')
const serverLayout = () =>
  page.evaluate(async () => {
    const { lanes, cards } = await (await fetch('/api/board')).json()
    const inLane = (lane) => cards.filter((card) => card.laneId === lane.id).sort((a, b) => a.order - b.order)
    return lanes.map((lane) => inLane(lane).map((card) => card.id).join(' ')).join(' | ')
  })
const pause = (ms) => new Promise((done) => setTimeout(done, ms))
const frames = () => pause(80)

async function carry(id, x, y) {
  const from = await box(id)
  await page.mouse.move(from.x, from.middle)
  await page.mouse.down()
  await page.mouse.move(x, y, { steps: 12 })
  await frames()
}
async function check(name, run) {
  await run()
  console.log(`ok  ${name}`)
}

try {
  await open()
  await check('mouse: a card lands between two cards of another lane, on screen and on the server', async () => {
    const target = await box('d')
    await carry('a', target.x, target.bottom + 3)
    assert.equal(await layout(), 'b c | d a e | f g | h')
    await page.mouse.up()
    await saved()
    assert.equal(await layout(), 'b c | d a e | f g | h')
    assert.equal(await serverLayout(), 'b c | d a e | f g | h')
    assert.equal(await page.$('dialog'), null, 'the drop must not open the card')
  })

  await check('mouse: a card can be sorted within its lane, down and up again', async () => {
    const c = await box('c')
    await carry('b', c.x, c.bottom - 2)
    await page.mouse.up()
    await frames()
    assert.equal(await layout(), 'c b | d a e | f g | h')
    const first = await box('c')
    await carry('b', first.x, first.top + 2)
    await page.mouse.up()
    await saved()
    assert.equal(await serverLayout(), 'b c | d a e | f g | h')
  })

  await check('mouse: a full lane is marked and refuses the card', async () => {
    const review = await box('review')
    await carry('b', review.x, review.bottom - 10)
    assert.ok(await page.$('[data-lane="review"][data-refused]'))
    await page.mouse.up()
    await frames()
    assert.equal(await layout(), 'b c | d a e | f g | h')
    assert.match(await page.$eval('[role=alert]', (alert) => alert.textContent), /Review is full \(limit 2\)/)
  })

  await check('mouse: Escape during the drag puts the card back', async () => {
    const done = await box('done')
    await carry('b', done.x, done.bottom - 10)
    assert.equal(await layout(), 'c | d a e | f g | h b')
    await page.keyboard.press('Escape')
    await frames()
    await page.mouse.up()
    await frames()
    assert.equal(await layout(), 'b c | d a e | f g | h')
  })

  await check('a change that the server refuses comes back, and can be repeated', async () => {
    const refuse = (await page.$$('input[type=checkbox]'))[1]
    await refuse.click()
    const done = await box('done')
    await carry('b', done.x, done.bottom - 10)
    await page.mouse.up()
    await frames()
    assert.equal(await layout(), 'c | d a e | f g | h b')
    await saved()
    assert.equal(await layout(), 'b c | d a e | f g | h')
    await refuse.click()
    await page.$$eval('.kb-problems button', ([retry]) => retry.click())
    await saved()
    assert.equal(await serverLayout(), 'c | d a e | f g | h b')
  })

  await check('keyboard: real key presses move a card and keep the focus', async () => {
    await page.focus('[data-card="b"]')
    for (const key of ['Space', 'ArrowUp', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'Space']) await page.keyboard.press(key)
    assert.equal(await page.evaluate(() => document.activeElement.dataset.card), 'b')
    await saved()
    assert.equal(await serverLayout(), 'b c | d a e | f g | h')
  })

  await check('keyboard: the focus follows a card that comes back because saving failed', async () => {
    const [, refuse] = await page.$$('input[type=checkbox]')
    await refuse.click()
    await page.focus('[data-card="b"]')
    for (const key of ['Space', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'Space']) await page.keyboard.press(key)
    assert.equal(await layout(), 'c | d a e | f g | b h')
    await page.waitForSelector('.kb-problems')
    assert.equal(await layout(), 'b c | d a e | f g | h')
    assert.equal(await page.evaluate(() => document.activeElement.dataset.card), 'b')
    await refuse.click()
  })

  await check('keys do nothing to a card while the mouse holds one', async () => {
    const done = await box('done')
    await carry('c', done.x, done.bottom - 10)
    await page.focus('[data-card="a"]')
    await page.keyboard.press('Space')
    await page.keyboard.press('ArrowLeft')
    await page.mouse.move(done.x, done.bottom - 14)
    await frames()
    assert.equal(await layout(), 'b | d a e | f g | h c')
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await frames()
    assert.equal(await layout(), 'b c | d a e | f g | h')
    await page.focus('[data-card="b"]')
  })

  await check('the editor opens with Enter, closes with Escape and gives the focus back', async () => {
    await page.keyboard.press('Enter')
    await page.waitForSelector('dialog[open]')
    assert.equal(await page.evaluate(() => document.activeElement.name), 'title')
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => !document.querySelector('dialog'))
    await frames()
    assert.equal(await page.evaluate(() => document.activeElement.dataset.card), 'b')
  })

  const phone = { width: 390, height: 780, hasTouch: true, isMobile: true }
  await open(phone)
  await check('touch: a swipe moves no card, press and hold does', async () => {
    const before = await layout()
    const start = await box('c')
    let finger = await page.touchscreen.touchStart(start.x, start.middle)
    for (let i = 1; i <= 8; i++) await finger.move(start.x - i * 15, start.middle)
    await finger.end()
    await frames()
    assert.equal(await layout(), before)

    await open(phone) // the swipe keeps scrolling for a while
    const from = await box('c')
    const to = await box('b')
    finger = await page.touchscreen.touchStart(from.x, from.middle)
    await pause(400)
    for (let i = 1; i <= 10; i++) await finger.move(from.x, from.middle + ((to.top + 2 - from.middle) * i) / 10)
    await frames()
    await finger.end()
    await saved()
    assert.equal(await layout(), 'c b | d a e | f g | h')
  })
  await check('phone: nothing sticks out of the page', async () => {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0)
  })

  // SHOTS=folder also saves pictures of the example
  if (process.env.SHOTS) {
    const shot = (name) => page.screenshot({ path: `${process.env.SHOTS}/${name}.png` })
    await shot('phone')
    await open()
    await shot('desktop')
    const review = await box('review')
    await carry('b', review.x, review.bottom - 10)
    await shot('refused')
    await page.mouse.up()
    await frames()
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }])
    await shot('light')
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }])
    await page.click('[data-card="b"]')
    await page.waitForSelector('dialog[open]')
    await shot('editor-dark')
  }
  assert.deepEqual(problems, [], 'errors in the browser console')
} finally {
  await browser.close()
  await server.close()
}
