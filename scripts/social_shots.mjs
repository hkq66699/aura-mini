import puppeteer from 'puppeteer-core'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SHOTS = path.resolve(HERE, '..', 'shots')
const PREVIEW = process.env.AURA_PREVIEW || ''
const BASE = PREVIEW ? new URL(PREVIEW).origin : (process.env.AURA_BASE || '')
const KEY = 'aimashi-dadi-hermes-terre-d'
const LOGIN_USER = process.env.AURA_TEST_USER || ''
const LOGIN_PASS = process.env.AURA_TEST_PASSWORD || ''
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars'],
})
const page = await browser.newPage()
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
page.on('dialog', async (d) => d.accept())

await page.goto(PREVIEW, { waitUntil: 'networkidle0', timeout: 60000 })
await sleep(800)
await page.goto(`${BASE}/#/perfume/${KEY}`, { waitUntil: 'networkidle0', timeout: 60000 })
await sleep(900)
// 从评论区登录
await page.evaluate(() => {
  const btn = [...document.querySelectorAll('.comment-login button')].find((b) => b.textContent.includes('登录'))
  btn?.click()
})
await page.waitForSelector('.auth-panel', { timeout: 5000 })
const inputs = await page.$$('.auth-form input')
await inputs[0].type(LOGIN_USER)
await inputs[1].type(LOGIN_PASS)
await page.click('.auth-submit')
await page.waitForSelector('.comment-composer textarea', { timeout: 15000 })
await sleep(1800)
await page.evaluate(() => { document.getElementById('comments')?.scrollIntoView({ block: 'start' }) })
await sleep(500)
await page.screenshot({ path: path.join(SHOTS, 'social_comments.png') })

await page.goto(`${BASE}/#/me`, { waitUntil: 'networkidle0' })
await sleep(1800)
await page.screenshot({ path: path.join(SHOTS, 'social_me.png') })
await browser.close()
console.log('shots updated')