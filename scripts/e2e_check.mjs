import puppeteer from 'puppeteer-core'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const SHOTS = path.join(ROOT, 'shots')
fs.mkdirSync(SHOTS, { recursive: true })
const BASE = process.env.AURA_URL || 'http://127.0.0.1:4173'
const urlFor = (hash) => { const u = new URL(BASE); u.hash = hash; return u.toString() }
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'

const errors = []
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars'],
})
const page = await browser.newPage()
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()) })
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
page.on('requestfailed', (r) => { if (!r.url().includes('favicon')) errors.push('reqfail: ' + r.url() + ' ' + r.failure()?.errorText) })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const clickText = async (sel, text) => {
  const ok = await page.evaluate((sel, text) => {
    const el = [...document.querySelectorAll(sel)].find((e) => e.textContent.replace(/\s+/g, '').includes(text))
    if (!el) return false
    el.click()
    return true
  }, sel, text)
  if (!ok) throw new Error(`clickText failed: ${sel} "${text}"`)
}
const log = (...a) => console.log(...a)

await page.goto(urlFor('#/'), { waitUntil: 'networkidle0', timeout: 30000 })
await page.evaluate(() => localStorage.clear())
await page.reload({ waitUntil: 'networkidle0' })
const heroText = await page.$eval('.hero-title', (e) => e.textContent.trim())
log('1) home hero:', heroText.replace(/\s+/g, ' '))
log('   trending cards:', await page.$$eval('.trend-grid .pcard', (els) => els.length))

// 预设配香
await clickText('.preset', '法式约会')
await page.waitForSelector('.match', { timeout: 5000 })
await sleep(400)
const res1 = await page.evaluate(() => [...document.querySelectorAll('.match')].map((m) => ({
  name: m.querySelector('.mname')?.textContent.trim(),
  match: m.querySelector('.mbadge b')?.textContent.trim(),
  reason: m.querySelector('.mreason')?.textContent.trim(),
})))
log('2) preset 法式约会 ->', res1.length, 'cards')
res1.slice(0, 3).forEach((r) => log('   ', r.match, r.name, '|', r.reason))
await page.screenshot({ path: path.join(SHOTS, 'result.png') })

// 加入香水库（第 1 张卡）
await page.click('.match .madd')
await sleep(400)
const ls1 = await page.evaluate(() => JSON.parse(localStorage.getItem('aura_mini_v1') || '{}'))
log('3) after add -> wardrobe:', ls1.wardrobe, 'owned badge:', await page.$$eval('.mowned', (els) => els.length))
const afterAdd = await page.$$eval('.match', (els) => els.length)
log('   cards after re-rank:', afterAdd)

// 香库
await page.goto(urlFor('#/catalog'), { waitUntil: 'networkidle0' })
await sleep(300)
log('4) catalog initial cards:', await page.$$eval('.grid .pcard', (els) => els.length), 'count text:', await page.$eval('.result-count', (e) => e.textContent.trim()))
await page.type('.search-box input', '墨恋')
await sleep(350)
const catRes = await page.evaluate(() => [...document.querySelectorAll('.grid .pcard .pname')].slice(0, 4).map((e) => e.textContent.trim()))
log('   search 墨恋 ->', catRes)
await page.screenshot({ path: path.join(SHOTS, 'catalog.png') })

// 详情页
await page.click('.grid .pcard')
await page.waitForSelector('.dname', { timeout: 5000 })
await sleep(500)
const detail = await page.evaluate(() => ({
  name: document.querySelector('.dname')?.textContent.trim(),
  brand: document.querySelector('.dmeta-line .pill')?.textContent.trim(),
  accords: [...document.querySelectorAll('.daccords span')].map((e) => e.textContent.trim()),
  pyramid: [...document.querySelectorAll('.pyramid-row p')].map((e) => e.textContent.trim()).slice(0, 3),
  jd: document.querySelector('.djd')?.getAttribute('href'),
  jdText: document.querySelector('.djd')?.textContent.trim(),
  img: document.querySelector('.dmedia img')?.getAttribute('src'),
  similar: document.querySelectorAll('.sim-item .pcard').length,
}))
log('5) detail:', JSON.stringify(detail))
await page.screenshot({ path: path.join(SHOTS, 'detail.png') })
await page.click('.dwardrobe')
await sleep(300)
const owned = await page.$eval('.dwardrobe', (e) => e.textContent.trim())
log('   after add in detail:', owned)

// 香水库
await page.goto(urlFor('#/wardrobe'), { waitUntil: 'networkidle0' })
await sleep(500)
const wd = await page.evaluate(() => ({
  insight: document.querySelector('.insight-hero h2')?.textContent.trim(),
  summary: document.querySelector('.ih-summary')?.textContent.trim(),
  bars: [...document.querySelectorAll('.bar-row')].map((e) => e.textContent.replace(/\s+/g, ' ').trim()),
  gaps: [...document.querySelectorAll('.gaps p')].map((e) => e.textContent.trim()),
  bottles: [...document.querySelectorAll('.bcard .bname')].map((e) => e.textContent.trim()),
  next: [...document.querySelectorAll('.next-list .match')].map((m) => m.querySelector('.mname')?.textContent.trim() + ' ' + m.querySelector('.mbadge b')?.textContent.trim()),
}))
log('6) wardrobe:', JSON.stringify(wd, null, 1))
await page.screenshot({ path: path.join(SHOTS, 'wardrobe.png'), fullPage: false })

// 添加弹层搜索
await clickText('.ih-btn', '添加香水')
await sleep(300)
await page.type('.sheet .search-box input', '大地')
await sleep(300)
const sheetRows = await page.evaluate(() => [...document.querySelectorAll('.sheet .add-row')].slice(0, 3).map((r) => r.querySelector('.add-name')?.textContent.trim()))
log('   sheet search 大地 ->', sheetRows)
await page.click('.sheet .add-cta')
await sleep(300)
log('   after add in sheet -> bottles:', await page.$$eval('.bcard', (e) => e.length))
await page.screenshot({ path: path.join(SHOTS, 'sheet.png') })
await page.click('.sheet-close')

// 我的
await page.goto(urlFor('#/me'), { waitUntil: 'networkidle0' })
await sleep(400)
const me = await page.evaluate(() => ({
  stats: [...document.querySelectorAll('.stat')].map((s) => s.textContent.replace(/\s+/g, ' ').trim()),
  recent: document.querySelectorAll('.recent-item').length,
  about: [...document.querySelectorAll('.about-list li')].map((e) => e.textContent.replace(/\s+/g, ' ').trim()).slice(0, 4),
}))
log('7) me:', JSON.stringify(me))

// 识图按钮（未配 Key 应给出提示并滚动到手动标签，不报错）
await page.goto(urlFor('#/'), { waitUntil: 'networkidle0' })
await sleep(300)
const fileInput = await page.$('input[type=file]')
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const tmp = path.join(SHOTS, '_tiny.png')
fs.writeFileSync(tmp, png)
await fileInput.uploadFile(tmp)
await sleep(800)
log('8) photo fallback msg:', await page.$eval('.photo-info', (e) => e.textContent.replace(/\s+/g, ' ').trim()))
fs.unlinkSync(tmp)

// 移动端溢出检查
const overflow = await page.evaluate(() => ({ scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth, appW: document.querySelector('#app')?.getBoundingClientRect().width }))
log('9) viewport/overflow:', overflow)

log('\nERRORS:', errors.length ? errors : 'none')
await browser.close()
if (errors.length) process.exit(1)