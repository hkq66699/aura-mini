import puppeteer from 'puppeteer-core'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const SHOTS = path.join(ROOT, 'shots')
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const PREVIEW = process.env.AURA_PREVIEW || ''
const BASE = PREVIEW ? new URL(PREVIEW).origin : (process.env.AURA_BASE || '')
const PERFUME_KEY = 'aimashi-dadi-hermes-terre-d'
const stamp = Date.now().toString().slice(-5)
const USERNAME = `e2e_${stamp}`
const NICKNAME = '晴天下午茶'
const PASSWORD = process.env.AURA_TEST_PASSWORD || 'change-me-local'
const COMMENT = '秋冬穿大衣喷大地很有安全感，木质沉稳又不老气。'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const errors = []
const log = (...a) => console.log(...a)

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars'],
})
const page = await browser.newPage()
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()) })
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
page.on('requestfailed', (r) => { if (!r.url().includes('favicon')) errors.push('reqfail: ' + r.url() + ' ' + (r.failure()?.errorText || '')) })
page.on('dialog', async (d) => { await d.accept() })

const goto = async (hash) => {
  await page.goto(`${BASE}/#${hash}`, { waitUntil: 'networkidle0', timeout: 60000 })
  await sleep(700)
}
const clickByText = async (sel, text) => {
  const ok = await page.evaluate((sel, text) => {
    const el = [...document.querySelectorAll(sel)].find((e) => e.textContent.replace(/\s+/g, '').includes(text))
    if (!el) return false
    el.click()
    return true
  }, sel, text)
  if (!ok) throw new Error(`clickByText failed: ${sel} "${text}"`)
}

// 1) 首次访问：换预览 token -> 落地首页
await page.goto(PREVIEW, { waitUntil: 'networkidle0', timeout: 60000 })
await sleep(900)
log('1) landed:', page.url())

// 2) 我的页面 - 游客态 + 注册
await goto('/me')
const guestCard = await page.$eval('.me-card', (el) => el.innerText.replace(/\s+/g, ' '))
log('2) guest card:', guestCard.slice(0, 80))
await page.click('.guest-login')
await page.waitForSelector('.auth-panel', { timeout: 5000 })
await sleep(250)
await page.screenshot({ path: path.join(SHOTS, 'social_login.png') })
await clickByText('.auth-tabs button', '注册')
await sleep(250)
const inputs = await page.$$('.auth-form input')
log('   register inputs:', inputs.length)
await inputs[0].type(USERNAME)
await inputs[1].type(NICKNAME)
await inputs[2].type(PASSWORD)
await inputs[3].type(PASSWORD)
await page.click('.auth-submit')
await page.waitForFunction((nick) => {
  const h = document.querySelector('.me-account h1')
  return h && h.textContent.includes(nick)
}, { timeout: 20000 }, NICKNAME)
await sleep(800)
log('   registered user:', USERNAME, '->', await page.$eval('.me-account h1', (e) => e.textContent.trim()))
await page.screenshot({ path: path.join(SHOTS, 'social_me.png') })

// 刷新后确认会话来自真实 Cookie / 服务端
await page.reload({ waitUntil: 'networkidle0' })
await sleep(1200)
const meAfterReload = await page.evaluate(() => ({
  name: document.querySelector('.me-account h1')?.textContent.trim(),
  sub: document.querySelector('.me-account p')?.textContent.trim(),
}))
log('   after reload:', JSON.stringify(meAfterReload))
if (!meAfterReload.name?.includes(NICKNAME)) throw new Error('刷新后登录态丢失')

// 3) 详情页评论区
await goto(`/perfume/${PERFUME_KEY}`)
await page.waitForSelector('.comments', { timeout: 8000 })
await sleep(1200)
const before = await page.evaluate(() => ({
  likeText: document.querySelector('.dact')?.textContent.replace(/\s+/g, ' ').trim(),
  commentTotal: document.querySelector('.comments .block-title small')?.textContent.trim(),
  comments: [...document.querySelectorAll('.comment-item')].map((e) => e.innerText.replace(/\s+/g, ' ').slice(0, 80)),
}))
log('3) before interact:', JSON.stringify(before))

// 发布主评论（保留展示）
await page.type('.comment-composer textarea', COMMENT)
await page.click('.composer-btn')
await page.waitForFunction((text) => {
  return [...document.querySelectorAll('.comment-item .comment-text')].some((e) => e.textContent.includes(text))
}, { timeout: 12000 }, COMMENT)
await sleep(600)
const afterPost = await page.evaluate((text) => {
  const item = [...document.querySelectorAll('.comment-item')].find((i) => i.textContent.includes(text))
  return {
    total: document.querySelector('.comments .block-title small')?.textContent.trim(),
    itemText: item?.innerText.replace(/\s+/g, ' ').trim(),
    hasDelete: !!item?.querySelector('.comment-del'),
  }
}, COMMENT)
log('   after post:', JSON.stringify(afterPost))

// 给这条评论点赞
const likeRes = await page.evaluate(async (text) => {
  const item = [...document.querySelectorAll('.comment-item')].find((i) => i.textContent.includes(text))
  item.querySelector('.comment-like').click()
  await new Promise((r) => setTimeout(r, 900))
  return {
    text: item.querySelector('.comment-like').textContent.replace(/\s+/g, ' ').trim(),
    on: item.querySelector('.comment-like').classList.contains('on'),
  }
}, COMMENT)
log('   after comment like:', JSON.stringify(likeRes))

// 喜欢这瓶香 + 加入香水库
await page.click('.dact')
await sleep(900)
const afterPerfumeLike = await page.evaluate(() => ({
  text: document.querySelector('.dact')?.textContent.replace(/\s+/g, ' ').trim(),
  on: document.querySelector('.dact')?.classList.contains('on'),
}))
log('   after perfume like:', JSON.stringify(afterPerfumeLike))
await page.click('.dwardrobe')
await sleep(900)
const afterOwned = await page.$eval('.dwardrobe', (e) => e.textContent.replace(/\s+/g, ' ').trim())
log('   after add wardrobe:', afterOwned)

const serverState = await page.evaluate(async (key) => {
  const [inter, comments] = await Promise.all([
    fetch(`/api/interactions?perfumeKey=${key}`).then((r) => r.json()),
    fetch(`/api/comments?perfumeKey=${key}`).then((r) => r.json()),
  ])
  return { inter, commentsTotal: comments.total, firstComment: comments.items?.[0] }
}, PERFUME_KEY)
log('   server state:', JSON.stringify(serverState))

// 评论区截图
await page.evaluate(() => { document.getElementById('comments')?.scrollIntoView({ block: 'start' }) })
await sleep(500)
await page.screenshot({ path: path.join(SHOTS, 'social_comments.png') })

// 4) 刷新详情页，确认评论、喜欢、香水库都还在
await page.reload({ waitUntil: 'networkidle0' })
await sleep(2000)
const afterReload = await page.evaluate((text) => ({
  commentStillThere: [...document.querySelectorAll('.comment-item .comment-text')].some((e) => e.textContent.includes(text)),
  likedOn: document.querySelector('.dact')?.classList.contains('on'),
  likeText: document.querySelector('.dact')?.textContent.replace(/\s+/g, ' ').trim(),
  wardrobeText: document.querySelector('.dwardrobe')?.textContent.replace(/\s+/g, ' ').trim(),
}), COMMENT)
log('4) after reload detail:', JSON.stringify(afterReload))

// 5) 退出登录 -> 重新登录
await goto('/me')
await clickByText('.account-btn', '退出登录')
await sleep(900)
const guestAgain = await page.$eval('.me-card', (e) => e.innerText.replace(/\s+/g, ' ').slice(0, 60))
log('5) after logout:', guestAgain)
await page.click('.guest-login')
await page.waitForSelector('.auth-panel', { timeout: 5000 })
const loginInputs = await page.$$('.auth-form input')
await loginInputs[0].type(USERNAME)
await loginInputs[1].type(PASSWORD)
await page.click('.auth-submit')
await page.waitForFunction((nick) => document.querySelector('.me-account h1')?.textContent.includes(nick), { timeout: 15000 }, NICKNAME)
await sleep(1200)
const afterLogin = await page.evaluate(async () => {
  const me = await fetch('/api/auth').then((r) => r.json())
  const inter = await fetch('/api/interactions').then((r) => r.json())
  return { user: me.user?.nickname, owned: inter.user?.owned, liked: inter.user?.liked }
})
log('   after re-login:', JSON.stringify(afterLogin))

// 6) 删除一条临时评论（验证删除权限）
await goto(`/perfume/${PERFUME_KEY}`)
await sleep(1000)
const tempText = '临时测试评论，马上删除。'
await page.type('.comment-composer textarea', tempText)
await page.click('.composer-btn')
await page.waitForFunction((text) => [...document.querySelectorAll('.comment-item .comment-text')].some((e) => e.textContent.includes(text)), { timeout: 12000 }, tempText)
await sleep(400)
const del1 = await page.evaluate((text) => {
  const item = [...document.querySelectorAll('.comment-item')].find((i) => i.textContent.includes(text))
  item.querySelector('.comment-del').click()
  return true
}, tempText)
await sleep(900)
const tempGone = await page.evaluate((text) => ![...document.querySelectorAll('.comment-item .comment-text')].some((e) => e.textContent.includes(text)), tempText)
log('6) temp comment deleted:', del1 && tempGone)

log('--- console errors:', errors.length)
errors.slice(0, 8).forEach((e) => log('  ', e))
await browser.close()
fs.writeFileSync(path.join(SHOTS, 'social_e2e_result.json'), JSON.stringify({
  username: USERNAME, nickname: NICKNAME, comment: COMMENT,
  before, afterPost, likeRes, afterPerfumeLike, afterOwned, serverState, afterReload, afterLogin, tempGone, errors,
}, null, 2))