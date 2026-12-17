import puppeteer from 'puppeteer-core'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SHOTS = path.resolve(HERE, '..', 'shots')
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const PREVIEW = process.env.AURA_PREVIEW
const BASE = new URL(PREVIEW).origin
const APP = `${BASE}/index.html${new URL(PREVIEW).search}`
const KEY = 'aimashi-dadi-hermes-terre-d'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const log = (...a) => console.log(...a)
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
page.on('dialog', async (d) => { await d.accept() })

const goto = async (hash) => {
  await page.goto(`${APP}#${hash}`, { waitUntil: 'networkidle0', timeout: 60000 })
  await sleep(700)
}

// 1) 首页：手动标签默认折叠
await goto('/')
const home1 = await page.evaluate(() => ({
  hasManual: !!document.querySelector('.manual'),
  heroButtons: [...document.querySelectorAll('.hero-actions button')].map((b) => b.textContent.replace(/\s+/g, ' ').trim()),
  manualLink: document.querySelector('.manual-link')?.textContent.replace(/\s+/g, ' ').trim(),
  presets: document.querySelectorAll('.preset').length,
}))
log('1) home default:', JSON.stringify(home1))
await page.screenshot({ path: path.join(SHOTS, 'v2_home.png') })

// 打开手动标签，检查只展示 3 个核心字段
await page.click('.manual-link')
await page.waitForSelector('.manual', { timeout: 5000 })
await sleep(600)
const manual = await page.evaluate(() => ({
  coreFields: [...document.querySelectorAll('.manual > .field > label')].map((e) => e.textContent.trim()),
  detailsSummary: document.querySelector('.more-tags summary')?.textContent.trim(),
  detailsOpen: document.querySelector('.more-tags')?.open,
  resetAndClose: [...document.querySelectorAll('.manual-head-actions button')].map((b) => b.textContent.trim()),
}))
log('   manual opened:', JSON.stringify(manual))
await page.screenshot({ path: path.join(SHOTS, 'v2_home_manual.png') })

// 手动配香 -> 结果出现且手动面板收起
await page.evaluate(() => {
  const s = [...document.querySelectorAll('.manual .chip')].find((c) => c.textContent.trim() === '法式优雅')
  s?.click()
})
await page.evaluate(() => {
  const b = [...document.querySelectorAll('.manual .btn-primary')].find((x) => x.textContent.includes('按这组标签配香'))
  b?.click()
})
await page.waitForSelector('.result-wrap .match', { timeout: 6000 })
await sleep(500)
const manualResult = await page.evaluate(() => ({
  matches: document.querySelectorAll('.result-wrap .match').length,
  manualClosed: !document.querySelector('.manual'),
  heading: document.querySelector('.result-wrap h2')?.textContent.trim(),
}))
log('   manual result:', JSON.stringify(manualResult))

// 2) 详情页：底部 3 个入口 + 京东次入口 + 更多菜单
await goto(`/perfume/${KEY}`)
await page.waitForSelector('.comments', { timeout: 8000 })
await sleep(900)
const detail = await page.evaluate(() => ({
  bottomButtons: [...document.querySelectorAll('.dbottom > *')].map((e) => ({ tag: e.tagName, cls: e.className, text: e.textContent.replace(/\s+/g, ' ').trim() })),
  shopLink: document.querySelector('.dshop-link')?.textContent.replace(/\s+/g, ' ').trim(),
  shopHref: document.querySelector('.dshop-link')?.getAttribute('href'),
  topRightIcon: document.querySelector('.more-wrap .round-btn')?.textContent.trim(),
  comments: document.querySelectorAll('.comment-item').length,
}))
log('2) detail:', JSON.stringify(detail))
await page.screenshot({ path: path.join(SHOTS, 'v2_detail.png') })

// 更多菜单 -> 点不喜欢 -> 再取消
await page.click('.more-wrap .round-btn')
await page.waitForSelector('.more-menu', { timeout: 3000 })
await sleep(250)
const menuText = await page.$eval('.more-menu', (e) => e.innerText.replace(/\s+/g, ' ').trim())
log('   more menu:', menuText)
await page.screenshot({ path: path.join(SHOTS, 'v2_detail_more.png') })
await page.click('.more-item')
await sleep(500)
const dislikeState = await page.evaluate(() => ({
  disliked: JSON.parse(localStorage.getItem('aura_mini_v1') || '{}').disliked || [],
  menuClosed: !document.querySelector('.more-menu'),
}))
log('   after dislike toggle:', JSON.stringify(dislikeState))
if (!dislikeState.menuClosed || !dislikeState.disliked.includes(KEY)) throw new Error('更多菜单里的不喜欢未生效')
// 取消不喜欢（点开后再次点击）
await page.click('.more-wrap .round-btn')
await page.waitForSelector('.more-menu', { timeout: 3000 })
await page.click('.more-item')
await sleep(500)
const dislikeCleared = await page.evaluate((key) => !(JSON.parse(localStorage.getItem('aura_mini_v1') || '{}').disliked || []).includes(key), KEY)
log('   dislike cleared:', dislikeCleared)

// 3) 我的：识图配置默认折叠；登录后同步数据
await goto('/me')
await page.waitForSelector('.vision-card', { timeout: 5000 })
await sleep(500)
const meGuest = await page.evaluate(() => ({
  visionOpen: document.querySelector('.vision-adv')?.open,
  visionSummary: document.querySelector('.vision-adv summary')?.textContent.trim(),
  providerVisible: !!document.querySelector('.vision-adv .provider-chip') && document.querySelector('.vision-adv')?.open,
  accountTitle: document.querySelector('.me-account h1')?.textContent.trim(),
}))
log('3) me guest:', JSON.stringify(meGuest))
await page.screenshot({ path: path.join(SHOTS, 'v2_me_guest.png') })

// 登录已有测试账号
await page.click('.guest-login')
await page.waitForSelector('.auth-panel', { timeout: 5000 })
const inputs = await page.$$('.auth-form input')
await inputs[0].type(process.env.AURA_TEST_USER || 'e2e_demo')
await inputs[1].type(process.env.AURA_TEST_PASSWORD || '')
await page.click('.auth-submit')
await page.waitForFunction(() => !!document.querySelector('.me-account p')?.textContent.includes('云端账号'), { timeout: 15000 })
await sleep(1600)
const meLogged = await page.evaluate(() => ({
  name: document.querySelector('.me-account h1')?.textContent.trim(),
  visionOpen: document.querySelector('.vision-adv')?.open,
  stats: [...document.querySelectorAll('.me-stats .stat')].map((s) => s.textContent.replace(/\s+/g, ' ').trim()),
}))
log('   me logged:', JSON.stringify(meLogged))
await page.screenshot({ path: path.join(SHOTS, 'v2_me.png') })

// 4) 香水库：紧凑画像 + 我的香水 + 适合再试
await goto('/wardrobe')
await sleep(1100)
const wardrobe = await page.evaluate(() => ({
  hasGapCard: !!document.querySelector('.gap-card'),
  hasBars: !!document.querySelector('.bars'),
  profileTags: [...document.querySelectorAll('.ih-tags span')].map((e) => e.textContent.trim()),
  bottles: document.querySelectorAll('.bottle-grid .bcard').length,
  nextSectionTitle: [...document.querySelectorAll('.section-head h2')].map((e) => e.textContent.trim()),
  nextCards: document.querySelectorAll('.next-list .match').length,
}))
log('4) wardrobe:', JSON.stringify(wardrobe))
await page.screenshot({ path: path.join(SHOTS, 'v2_wardrobe.png') })

// 5) 评论仍正常
await goto(`/perfume/${KEY}`)
await sleep(1000)
const commentCheck = await page.evaluate(() => ({
  comments: document.querySelectorAll('.comment-item').length,
  commentButton: document.querySelector('.dcomment')?.textContent.replace(/\s+/g, ' ').trim(),
  likeButton: document.querySelector('.dact')?.textContent.replace(/\s+/g, ' ').trim(),
  likedOn: document.querySelector('.dact')?.classList.contains('on'),
}))
log('5) comment check:', JSON.stringify(commentCheck))

log('--- console errors:', errors.length)
errors.slice(0, 8).forEach((e) => log('  ', e))
await browser.close()
fs.writeFileSync(path.join(SHOTS, 'v2_e2e_result.json'), JSON.stringify({
  home1, manual, manualResult, detail, menuText, dislikeState, dislikeCleared, meGuest, meLogged, wardrobe, commentCheck, errors,
}, null, 2))