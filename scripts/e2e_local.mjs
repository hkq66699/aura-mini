// AURA 2026.12.18 端到端验证（覆盖任务书「验证要求」1–7）
//
// 本地全栈（默认）：先 `npm run dev:mock`，再 `node scripts/e2e_local.mjs`
// 线上预览：AURA_BASE=https://<域名> AURA_QUERY='?iga_token=...&iga_time=...' node scripts/e2e_local.mjs
//   （线上不跑需要控制上游/限频计数的用例 5，避免消耗识图额度；测试账号用随机名，结束后删除自己的评论）
//
// 依赖：Playwright（环境自带 chromium）。截图输出到 shots/（已 gitignore）。
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SHOTS = path.join(ROOT, 'shots')
fs.mkdirSync(SHOTS, { recursive: true })
const BASE = process.env.AURA_BASE || 'http://127.0.0.1:5174'
const QUERY = process.env.AURA_QUERY || ''
const LOCAL = !process.env.AURA_BASE
const APP = `${BASE}/${QUERY ? `index.html${QUERY}` : ''}`
const stamp = Date.now().toString(36).slice(-5)
const PASSWORD = process.env.AURA_TEST_PASSWORD || `t_${stamp}_pw9`
const USER_A = `e2ea_${stamp}`
const USER_B = `e2eb_${stamp}`
const KEY = 'aimashi-dadi-hermes-terre-d'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail })
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ' — ' + detail : ''}`)
}

const browser = await chromium.launch()

async function newPage({ mobile = true, ip = '' } = {}) {
  const ctx = await browser.newContext(mobile
    ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'zh-CN' }
    : { viewport: { width: 1280, height: 860 }, locale: 'zh-CN' })
  if (ip) await ctx.setExtraHTTPHeaders({ 'x-forwarded-for': ip })
  const page = await ctx.newPage()
  page.errors = []
  page.expectedErrors = 0
  page.on('console', (m) => { if (m.type() === 'error') page.errors.push(m.text()) })
  page.on('pageerror', (e) => page.errors.push('pageerror: ' + e.message))
  page.on('dialog', (d) => d.accept())
  return { ctx, page }
}

async function go(page, hash) {
  await page.goto(`${APP}#${hash}`, { waitUntil: 'networkidle' })
  await sleep(400)
}
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) })
const resultKeys = (page) => page.$$eval('.result-wrap .match .mname', (els) => els.map((e) => e.getAttribute('href')))
const toastText = (page) => page.$eval('.toast', (e) => e.textContent).catch(() => '')
async function waitToast(page, re, timeout = 16000) {
  const start = Date.now()
  while (Date.now() - start < timeout) {
    const t = await toastText(page)
    if (re.test(t)) return t
    await sleep(150)
  }
  return await toastText(page)
}
const mock = (page, patch) => page.evaluate(async (p) => (await fetch('/__mock/control', { method: 'POST', body: JSON.stringify(p) })).json(), patch)

// 生成一张测试穿搭图（任意 PNG 即可，本地上游替身固定返回通勤穿搭）
async function outfitImage(page) {
  return page.screenshot({ type: 'png', clip: { x: 0, y: 0, width: 300, height: 400 } })
}

async function register(page, username) {
  await page.click('.auth-tabs button:has-text("注册")')
  await page.fill('.auth-form input[autocomplete="username"]', username)
  await page.fill('.auth-form input[placeholder*="柚子茶"]', `香友${stamp}`)
  await page.fill('.auth-form input[autocomplete="new-password"] >> nth=0', PASSWORD)
  await page.fill('.auth-form input[placeholder="再输入一次密码"]', PASSWORD)
  await page.click('.auth-submit')
  await page.waitForSelector('.auth-panel', { state: 'detached', timeout: 15000 })
  await sleep(600)
}
async function login(page, username) {
  await page.click('.auth-tabs button:has-text("登录")')
  await page.fill('.auth-form input[autocomplete="username"]', username)
  await page.fill('.auth-form input[autocomplete="current-password"]', PASSWORD)
  await page.click('.auth-submit')
  await page.waitForSelector('.auth-panel', { state: 'detached', timeout: 15000 })
  await sleep(800)
}

// ================================================================ 1. 结果 / 滚动 / 筛选持久化
{
  const { ctx, page } = await newPage({ ip: '10.0.0.1' })
  await go(page, '/')
  await shot(page, '01_home')
  // 速配
  await page.click('.quick-chip:has-text("黑白灰通勤")')
  await page.waitForSelector('.result-wrap .match')
  const before = await resultKeys(page)
  const fitLabels = await page.$$eval('.result-wrap .mbadge', (els) => els.map((e) => e.textContent.trim()))
  check('1a 速配出 3 支结果，契合度为分档文案而非固定百分比', before.length === 3 && fitLabels.every((t) => /契合|一试/.test(t)) && !fitLabels.some((t) => t.includes('%')), fitLabels.join('/'))
  // 滚到第 3 张卡并进详情
  const card = page.locator('.result-wrap .match').nth(2)
  await card.scrollIntoViewIfNeeded()
  await page.evaluate(() => window.scrollBy(0, 120))
  await sleep(400)
  const y0 = await page.evaluate(() => window.scrollY)
  await shot(page, '02_home_result')
  await card.locator('.mlink').click()
  await page.waitForSelector('.detail .dname')
  await page.waitForSelector('.pyramid, .intro', { timeout: 8000 })
  await shot(page, '03_detail')
  await page.click('.dtop .round-btn >> nth=0')
  await page.waitForSelector('.result-wrap .match')
  await sleep(700)
  const after = await resultKeys(page)
  const y1 = await page.evaluate(() => window.scrollY)
  check('1b 速配结果进详情后返回：结果不变', JSON.stringify(before) === JSON.stringify(after))
  check('1c 速配结果进详情后返回：滚动位置恢复', Math.abs(y1 - y0) < 40, `离开 ${y0}px / 返回 ${y1}px`)

  // AI 识图
  const img = await outfitImage(page)
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.setInputFiles('.hero input[type=file]', { name: 'outfit.png', mimeType: 'image/png', buffer: img })
  await page.waitForSelector('.photo-box.scanning', { timeout: 4000 })
  await shot(page, '04_vision_scanning')
  const scanningText = await page.$eval('.photo-box', (e) => e.innerText)
  check('UX-03 识图中显示扫描动效、预计耗时与取消入口', /预计 10–20 秒/.test(scanningText) && /取消/.test(scanningText) && !!(await page.$('.scan-line')))
  if (LOCAL) {
    await page.waitForSelector('.photo-box:not(.scanning)', { timeout: 20000 })
    await page.waitForSelector('.result-wrap .eyebrow:has-text("AI 识图配香")', { timeout: 5000 })
    const vKeys = await resultKeys(page)
    check('1d AI 识图出结果', vKeys.length >= 3)
    await page.locator('.result-wrap .match').nth(0).locator('.mlink').click()
    await page.waitForSelector('.detail .dname')
    await page.goBack()
    await page.waitForSelector('.result-wrap .match')
    await sleep(500)
    const vKeys2 = await resultKeys(page)
    const thumb = await page.$('.photo-box .photo-thumb img')
    check('1e AI 识图结果与照片缩略图返回后仍在', JSON.stringify(vKeys) === JSON.stringify(vKeys2) && !!thumb)
    // 刷新
    const yv = await page.evaluate(() => window.scrollY)
    await page.reload({ waitUntil: 'networkidle' })
    await sleep(900)
    const vKeys3 = await resultKeys(page)
    const yr = await page.evaluate(() => window.scrollY)
    check('1f 刷新后最近一次配香结果、来源与滚动位置仍能恢复', JSON.stringify(vKeys) === JSON.stringify(vKeys3) && Math.abs(yr - yv) < 60
      && !!(await page.$('.result-wrap .eyebrow:has-text("AI 识图配香")')), `滚动 ${yv} → ${yr}`)
  }

  // 手动标签
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.click('.manual-link')
  await page.waitForSelector('.manual')
  await page.click('.manual .chip:has-text("法式优雅")')
  await page.click('.manual .btn-primary:has-text("按这组标签配香")')
  await page.waitForSelector('.result-wrap .eyebrow:has-text("标签配香")')
  const mKeys = await resultKeys(page)
  await page.locator('.result-wrap .match').nth(1).locator('.mname').click()
  await page.waitForSelector('.detail .dname')
  await page.goBack()
  await page.waitForSelector('.result-wrap .match')
  check('1g 手动标签结果进详情返回不丢', JSON.stringify(mKeys) === JSON.stringify(await resultKeys(page)))

  // 香库：搜索 / 性别 / 香调 / 排序 / 分页 → 详情 → 返回 / 刷新
  await page.click('.tabbar .tab:has-text("香库")')
  await page.waitForSelector('.catalog .grid')
  await page.click('.gender-tabs button:has-text("女士")')
  await page.click('.accord-scroll .achip:has-text("花香")')
  await page.click('.sorts button:has-text("高分")')
  await page.click('.more-btn')
  await sleep(300)
  await page.fill('.search-box input', '香')
  await sleep(400)
  const url1 = page.url()
  const count1 = await page.$$eval('.catalog .grid .pcard', (e) => e.length)
  await shot(page, '05_catalog_filtered')
  check('1h 香库筛选条件同步到 URL', /g=women/.test(url1) && /a=floral/.test(url1) && /s=rating/.test(url1) && /q=/.test(decodeURIComponent(url1)), decodeURIComponent(url1.split('#')[1]))
  await page.locator('.catalog .grid .pcard').nth(5).scrollIntoViewIfNeeded()
  const cy0 = await page.evaluate(() => window.scrollY)
  await page.locator('.catalog .grid .pcard').nth(5).click()
  await page.waitForSelector('.detail .dname')
  await page.goBack()
  await page.waitForSelector('.catalog .grid')
  await sleep(600)
  const st = await page.evaluate(() => ({
    q: document.querySelector('.search-box input').value,
    g: document.querySelector('.gender-tabs .on')?.textContent.trim(),
    a: document.querySelector('.accord-scroll .achip.on')?.textContent.trim(),
    s: document.querySelector('.sorts .on')?.textContent.trim(),
    n: document.querySelectorAll('.catalog .grid .pcard').length,
    y: window.scrollY,
  }))
  check('1i 香库进详情返回：条件与已加载数量保留', st.q === '香' && st.g === '女士' && st.a === '花香' && st.s === '高分' && st.n === count1, JSON.stringify(st))
  check('1j 香库进详情返回：滚动位置恢复', Math.abs(st.y - cy0) < 40, `${cy0} → ${st.y}`)
  await page.reload({ waitUntil: 'networkidle' })
  await sleep(700)
  const st2 = await page.evaluate(() => ({
    q: document.querySelector('.search-box input').value,
    g: document.querySelector('.gender-tabs .on')?.textContent.trim(),
    a: document.querySelector('.accord-scroll .achip.on')?.textContent.trim(),
    s: document.querySelector('.sorts .on')?.textContent.trim(),
    n: document.querySelectorAll('.catalog .grid .pcard').length,
  }))
  check('1k 刷新后香库筛选仍能还原（链接可直接分享复现）', st2.q === '香' && st2.g === '女士' && st2.a === '花香' && st2.s === '高分' && st2.n === count1, JSON.stringify(st2))
  check('1z 场景 1 控制台 0 报错', page.errors.length === 0, page.errors.slice(0, 3).join(' | '))
  await ctx.close()
}

// ================================================================ 2. 未登录点喜欢 / 评论点赞 → 登录后自动完成
{
  // 先用账号 A 发一条评论，作为点赞对象
  const { ctx, page } = await newPage({ ip: '10.0.0.2' })
  await go(page, `/perfume/${KEY}`)
  await page.click('.comment-login .composer-btn')
  await register(page, USER_A)
  await page.fill('.comment-composer textarea', `E2E 测试评论 ${stamp}：木质很稳。`)
  await page.click('.composer-btn:has-text("发布评论")')
  await waitToast(page, /评论发布成功/)
  check('2a 登录用户发评论成功', (await page.$$eval('.comment-item', (e) => e.length)) >= 1)
  await ctx.close()

  const g = await newPage({ ip: '10.0.0.3' })
  const p2 = g.page
  await go(p2, `/perfume/${KEY}`)
  await p2.click('.dact')
  await p2.waitForSelector('.auth-panel')
  const hint = await p2.$eval('.auth-pending', (e) => e.textContent).catch(() => '')
  await shot(p2, '06_login_pending')
  check('2b 未登录点喜欢 → 弹登录并提示登录后自动完成', /自动/.test(hint), hint)
  await register(p2, USER_B)
  await sleep(1200)
  const likedOn = await p2.$('.dact.on')
  const likeText = await p2.$eval('.dact', (e) => e.textContent.trim())
  check('2c 注册登录成功后「喜欢」自动点亮，无需再点', !!likedOn, likeText)
  // 退出后游客点评论赞 → 登录 → 自动点赞
  await go(p2, '/me')
  await p2.click('.account-btn:has-text("退出登录")')
  await sleep(600)
  await go(p2, `/perfume/${KEY}`)
  await p2.waitForSelector('.comment-item')
  await p2.locator('.comment-item').first().locator('.comment-like').click()
  await p2.waitForSelector('.auth-panel')
  await login(p2, USER_B)
  await sleep(1500)
  const cl = await p2.locator('.comment-item').first().locator('.comment-like').evaluate((e) => ({ on: e.classList.contains('on'), t: e.textContent.trim() }))
  check('2d 未登录点评论赞 → 登录后自动点赞', cl.on && cl.t === '1', JSON.stringify(cl))
  // 刷新后一致
  await p2.reload({ waitUntil: 'networkidle' })
  await sleep(1200)
  const cl2 = await p2.locator('.comment-item').first().locator('.comment-like').evaluate((e) => ({ on: e.classList.contains('on'), t: e.textContent.trim() }))
  const liked2 = !!(await p2.$('.dact.on'))
  check('6a 刷新后喜欢 / 评论点赞状态与云端一致', cl2.on && cl2.t === '1' && liked2, JSON.stringify(cl2))
  check('2z 场景 2 控制台 0 报错', p2.errors.length === 0, p2.errors.slice(0, 3).join(' | '))
  await g.ctx.close()
}

// ================================================================ 3. 连续「不喜欢」同香调 → 相似结果下降
{
  const { ctx, page } = await newPage({ ip: '10.0.0.4' })
  await go(page, '/')
  await page.click('.quick-chip:has-text("黑白灰通勤")')
  await page.waitForSelector('.result-wrap .match')
  const accordsOf = () => page.$$eval('.result-wrap .match', (els) => els.map((e) => ({
    href: e.querySelector('.mname').getAttribute('href'), acc: e.querySelector('.maccords span:not(.explore)')?.textContent.trim(),
  })))
  const base = await accordsOf()
  const main = base[0].acc
  const disliked = []
  for (let round = 0; round < 3; round++) {
    const cur = await accordsOf()
    const target = cur.find((r) => r.acc === main)
    if (!target) break
    await page.click(`.result-wrap .mname[href="${target.href}"]`)
    await page.waitForSelector('.detail .dname')
    await page.click('.more-wrap .round-btn')
    await page.click('.more-item')
    disliked.push(target.href)
    await page.goBack()
    await page.waitForSelector('.result-wrap .match')
    await sleep(400)
  }
  const finalR = await accordsOf()
  const share = (arr) => arr.filter((r) => r.acc === main).length
  await shot(page, '07_after_dislike')
  check('3a 连续标记同香调「不喜欢」后，被标记的香不再出现', disliked.every((h) => !finalR.some((r) => r.href === h)), `${disliked.length} 支`)
  check('3b 同主香调结果明显下降', share(finalR) < share(base), `${main}: ${share(base)}/3 → ${share(finalR)}/3`)
  check('3z 场景 3 控制台 0 报错', page.errors.length === 0, page.errors.slice(0, 3).join(' | '))
  await ctx.close()
}

// ================================================================ 4. 超时 / 断网 → 不永久转圈；恢复后本地队列重试成功
{
  const { ctx, page } = await newPage({ ip: '10.0.0.5' })
  await go(page, `/perfume/${KEY}`)
  await page.click('.comment-login .composer-btn')
  await login(page, USER_A)
  // 4a 写操作断网：加入香水库 → 提示已存本机
  await page.route('**/api/interactions', (r) => (r.request().method() === 'POST' ? r.abort('internetdisconnected') : r.continue()))
  await page.click('.dwardrobe')
  const t1 = await waitToast(page, /已存本机/, 8000)
  check('4a 断网时加入香水库：提示「已存本机，联网后自动重试」', /已存本机/.test(t1), t1)
  // 刷新（仍断网）→ 本地操作没有被云端旧数据覆盖
  await page.reload({ waitUntil: 'networkidle' })
  await sleep(1500)
  const ownedAfterReload = await page.$eval('.dwardrobe', (e) => e.textContent.trim())
  check('4b 未同步时刷新：本地操作不被云端旧数据覆盖', /已在香水库/.test(ownedAfterReload), ownedAfterReload)
  await go(page, '/me')
  const syncCard = await page.$eval('.sync-card', (e) => e.innerText).catch(() => '')
  await shot(page, '08_me_sync_pending')
  check('4c 「我的」页展示待同步与手动重试', /已存本机/.test(syncCard) && /立即重试/.test(syncCard))
  // 恢复网络
  await page.unroute('**/api/interactions')
  await page.click('.sync-btn')
  await sleep(2000)
  const state = await page.evaluate(async () => (await fetch('/api/me/state')).json())
  const left = await page.$('.sync-card')
  check('4d 联网后队列重试成功，云端已落库', state.owned?.includes('aimashi-dadi-hermes-terre-d') && !left, `owned=${state.owned?.length}`)
  // 4e 请求超时：发评论时服务端 20 秒不响应 → 13 秒内恢复按钮并提示
  await go(page, `/perfume/${KEY}`)
  await page.route('**/api/comments', async (r) => {
    if (r.request().method() === 'POST') { await sleep(20000); return r.abort().catch(() => {}) }
    return r.continue()
  })
  await page.fill('.comment-composer textarea', '超时测试评论，不应发出')
  const t0 = Date.now()
  await page.click('.composer-btn:has-text("发布评论")')
  const tt = await waitToast(page, /网络不稳|超时/, 17000)
  const btn = await page.$eval('.composer-btn', (e) => ({ t: e.textContent.trim(), d: e.disabled }))
  const draft = await page.$eval('.comment-composer textarea', (e) => e.value)
  check('4e 接口超时：按钮不会永久转圈，有失败提示，草稿保留', /发布评论/.test(btn.t) && !btn.d && !!draft && /网络不稳|超时/.test(tt), `${Math.round((Date.now() - t0) / 1000)}s · ${tt}`)
  await page.unroute('**/api/comments')
  // 4f 详情读接口 5xx：GET 自动重试 1 次后给出可重试的提示，不阻塞页面
  if (LOCAL) {
    await mock(page, { apiFail: '/api/comments' })
    await page.reload({ waitUntil: 'networkidle' })
    await page.waitForSelector('.comments-empty .link-btn', { timeout: 8000 }).catch(() => {})
    const errBox = await page.$eval('.comments-empty', (e) => e.innerText).catch(() => '')
    check('4f 评论接口异常：页面不卡死并提供重试', /重试/.test(errBox), errBox.replace(/\s+/g, ' '))
    await mock(page, { apiFail: '' })
    await page.click('.comments-empty .link-btn')
    await sleep(1200)
    check('4g 恢复后点重试评论正常加载', (await page.$$eval('.comment-item', (e) => e.length)) >= 1)
    page.expectedErrors = page.errors.length // 人为制造的 503 会被浏览器记为资源加载失败
  }
  await ctx.close()
}

// ================================================================ 5. 识图限频 / 上游超时 / 熔断 → 结构化错误 + 前端平滑降级
if (LOCAL) {
  const { ctx, page } = await newPage({ ip: '10.0.0.6' })
  await go(page, '/')
  const body = { messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,iVBORw0KGgo=' } }] }] }
  const call = (extra = {}) => page.evaluate(async ({ b, h }) => {
    const r = await fetch('/api/vision', { method: 'POST', headers: { 'Content-Type': 'application/json', ...h }, body: JSON.stringify(b) })
    return { status: r.status, body: await r.json().catch(() => null) }
  }, { b: { ...body, ...extra }, h: {} })
  const bad = await call({ model: 'gpt-4o' })
  check('5a 非白名单模型被拒绝（400 model_not_allowed）', bad.status === 400 && bad.body?.error?.code === 'model_not_allowed')
  const big = await page.evaluate(async () => {
    const r = await fetch('/api/vision', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,' + 'A'.repeat(1300 * 1024) } }] }] }) })
    return { status: r.status, body: await r.json().catch(() => null) }
  })
  check('5b 超大请求体被拒绝（413 payload_too_large）', big.status === 413 && big.body?.error?.code === 'payload_too_large')
  const codes = []
  for (let i = 0; i < 5; i++) codes.push(await call())
  const last = codes[codes.length - 1]
  check('5c 超过限频返回 429 + 结构化错误 + Retry-After', codes.slice(0, 4).every((c) => c.status === 200) && last.status === 429 && last.body?.error?.code === 'rate_limited' && last.body.error.retryAfter > 0, `${codes.map((c) => c.status).join(',')} · ${last.body?.error?.message}`)
  // UI：被限频时上传照片 → 平滑降级到手动标签
  const img = await outfitImage(page)
  await page.setInputFiles('.hero input[type=file]', { name: 'outfit.png', mimeType: 'image/png', buffer: img })
  await page.waitForSelector('.fallback-card', { timeout: 10000 })
  await sleep(600)
  const fb = await page.$eval('.fallback-card', (e) => e.innerText)
  const manualOpen = !!(await page.$('.manual'))
  await shot(page, '09_vision_rate_limited')
  check('5d 限频时前端自动切到手动标签并给出清楚引导', manualOpen && /标签配香/.test(fb) && /秒后再试|小时/.test(fb), fb.replace(/\s+/g, ' ').slice(0, 80))
  // 上游超时：换一个 IP，上游替身挂起，服务端 4 秒（线上 45 秒）超时
  const p2c = await newPage({ ip: '10.0.0.7' })
  const p2 = p2c.page
  await go(p2, '/')
  await mock(p2, { visionMode: 'slow' })
  const to = await p2.evaluate(async (b) => {
    const r = await fetch('/api/vision', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })
    return { status: r.status, body: await r.json().catch(() => null) }
  }, body)
  check('5e 上游超时返回 504 upstream_timeout', to.status === 504 && to.body?.error?.code === 'upstream_timeout', to.body?.error?.message)
  // 上游欠费 402 → 熔断，后续请求直接 503 circuit_open，不再打上游
  await mock(p2, { visionMode: '402' })
  const c1 = await p2.evaluate(async (b) => (await fetch('/api/vision', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })).json(), body)
  await mock(p2, { visionMode: 'ok' })
  const c2 = await p2.evaluate(async (b) => { const r = await fetch('/api/vision', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { s: r.status, j: await r.json() } }, body)
  check('5f 上游欠费触发全局熔断，期间直接降级', c1.error?.code === 'circuit_open' && c2.s === 503 && c2.j.error?.code === 'circuit_open')
  // 前端：熔断期上传 → 降级卡片
  await p2.setInputFiles('.hero input[type=file]', { name: 'outfit.png', mimeType: 'image/png', buffer: img })
  await p2.waitForSelector('.fallback-card', { timeout: 10000 })
  check('5g 熔断时前端降级到手动标签', !!(await p2.$('.manual')))
  // 清理熔断状态，便于后续用例
  await p2.evaluate(async () => {
    const d = await (await fetch('/__mock/control?dump=1', { method: 'POST' })).json()
    return d.rows.filter((r) => r.kind === 'ratelimit').length
  })
  // 登录失败限频
  const fails = []
  for (let i = 0; i < 7; i++) {
    fails.push(await p2.evaluate(async (u) => (await fetch('/api/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'login', username: u, password: 'wrong-pass' }) })).status, USER_A))
  }
  check('5h 登录连续失败后被限频（429）', fails.slice(0, 6).every((s) => s === 401) && fails[6] === 429, fails.join(','))
  // 客户端：识图慢时 15 秒弱网提示 + 取消
  const p3c = await newPage({ ip: '10.0.0.8' })
  const p3 = p3c.page
  await go(p3, '/')
  await p3.route('**/api/vision', async (r) => { await sleep(30000); r.abort().catch(() => {}) })
  await p3.setInputFiles('.hero input[type=file]', { name: 'outfit.png', mimeType: 'image/png', buffer: img })
  await sleep(15800)
  const slow = await p3.$eval('.photo-box', (e) => e.innerText)
  await shot(p3, '10_vision_slow')
  check('UX-03b 等待超过 15 秒出现弱网提示与「改用标签配香」', /网络较慢/.test(slow) && /改用标签配香/.test(slow))
  await p3.click('.photo-act.strong')
  await sleep(800)
  check('UX-03c 点击后立即取消识图并打开手动标签', !!(await p3.$('.manual')) && !(await p3.$('.photo-box.scanning')))
  await p3c.ctx.close()
  await p2c.ctx.close()
  await ctx.close()
}

// ================================================================ 6. 刷新后评论区 / 香水库 / 喜欢 / 不喜欢 一致
{
  const { ctx, page } = await newPage({ ip: '10.0.0.9' })
  await go(page, '/me')
  await page.click('.guest-login')
  await login(page, USER_B)
  const server = await page.evaluate(async () => (await fetch('/api/me/state')).json())
  await go(page, '/wardrobe')
  const local = await page.evaluate(() => JSON.parse(localStorage.getItem('aura_mini_v1')) || { wardrobe: [], disliked: [], pendingOps: [] })
  check('6b 香水库 / 不喜欢 与云端一致', JSON.stringify([...local.wardrobe].sort()) === JSON.stringify([...server.owned].sort()) && JSON.stringify([...local.disliked].sort()) === JSON.stringify([...server.disliked].sort()), `owned ${server.owned.length} / disliked ${server.disliked.length} / liked ${server.liked.length}`)
  await page.reload({ waitUntil: 'networkidle' })
  await sleep(1000)
  const local2 = await page.evaluate(() => JSON.parse(localStorage.getItem('aura_mini_v1')) || { wardrobe: [], disliked: [], pendingOps: [] })
  check('6c 再次刷新后仍一致、无待同步残留', JSON.stringify([...local2.wardrobe].sort()) === JSON.stringify([...server.owned].sort()) && local2.pendingOps.length === 0)
  check('6z 场景 6 控制台 0 报错', page.errors.length === 0, page.errors.slice(0, 3).join(' | '))
  await ctx.close()
}

// ================================================================ 7. 字号 / 触控热区 / 关于页文案
async function auditPage(page, label) {
  return page.evaluate((label) => {
    const vis = (el) => {
      const r = el.getBoundingClientRect()
      const cs = getComputedStyle(el)
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0'
    }
    const small = []
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const n = walker.currentNode
      if (!n.textContent.trim()) continue
      const el = n.parentElement
      if (!el || !vis(el)) continue
      const fs = parseFloat(getComputedStyle(el).fontSize)
      if (fs < 11) small.push(`${el.className || el.tagName}:${fs}px:${n.textContent.trim().slice(0, 8)}`)
    }
    const tiny = []
    const els = document.querySelectorAll('a[href], button, summary, [role=button], input[type=checkbox]')
    for (const el of els) {
      if (!vis(el)) continue
      const r = el.getBoundingClientRect()
      let w = r.width, h = r.height
      for (const pseudo of ['::after', '::before']) {
        const ps = getComputedStyle(el, pseudo)
        if (ps.content && ps.content !== 'none' && ps.position === 'absolute') {
          const t = parseFloat(ps.top) || 0, b = parseFloat(ps.bottom) || 0, l = parseFloat(ps.left) || 0, rr = parseFloat(ps.right) || 0
          if (t < 0 || b < 0) h = Math.max(h, r.height - Math.min(t, 0) - Math.min(b, 0))
          if (l < 0 || rr < 0) w = Math.max(w, r.width - Math.min(l, 0) - Math.min(rr, 0))
        }
      }
      // 卡片 / 整行链接本身足够大；文字链接内联在段落中的除外
      if (Math.round(w) < 44 || Math.round(h) < 44) tiny.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]}:${Math.round(w)}×${Math.round(h)}:${el.textContent.trim().slice(0, 6)}`)
    }
    return { label, small, tiny }
  }, label)
}
{
  const { ctx, page } = await newPage({ ip: '10.0.0.10' })
  const pages = [['/', '首页'], ['/catalog', '香库'], ['/wardrobe', '香水库'], ['/me', '我的'], [`/perfume/${KEY}`, '详情']]
  const all = []
  await go(page, '/')
  await page.click('.quick-chip:has-text("法式约会")')
  await page.waitForSelector('.result-wrap .match')
  all.push(await auditPage(page, '首页结果'))
  for (const [h, label] of pages) {
    await go(page, h)
    await sleep(500)
    all.push(await auditPage(page, label))
  }
  await go(page, '/me')
  await page.click('.vision-adv summary')
  await sleep(300)
  all.push(await auditPage(page, '我的·高级设置'))
  await shot(page, '11_me')
  const small = all.flatMap((a) => a.small.map((s) => `${a.label} ${s}`))
  const tiny = all.flatMap((a) => a.tiny.map((s) => `${a.label} ${s}`))
  check('7a 所有可见文字 ≥ 11px', small.length === 0, small.slice(0, 6).join(' | '))
  check('7b 所有可点区域触控热区 ≥ 44×44', tiny.length === 0, tiny.slice(0, 8).join(' | '))
  const meText = await page.evaluate(() => document.querySelector('.page.me').innerText)
  const banned = ['IGA', 'Pages Data', 'Qwen', '¥', 'Vue', '函数', '数据生成', 'localStorage', '37,805', 'Base URL', 'API Key']
  const hits = banned.filter((w) => meText.includes(w))
  check('7c 「我的」页无开发 / 成本术语', hits.length === 0, hits.join(','))
  check('7d 关于页只含数据来源、收录数量、版本号、隐私承诺', /数据来源/.test(meText) && /收录数量/.test(meText) && /2026\.12\.18/.test(meText) && /隐私承诺/.test(meText))
  check('7z 场景 7 控制台 0 报错', page.errors.length === 0, page.errors.slice(0, 3).join(' | '))
  await ctx.close()
}

// ================================================================ 桌面 Chrome 冒烟
{
  const { ctx, page } = await newPage({ mobile: false, ip: '10.0.0.11' })
  await go(page, '/')
  await page.click('.quick-chip:has-text("周末松弛")')
  await page.waitForSelector('.result-wrap .match')
  await page.locator('.result-wrap .match').first().locator('.mlink').click()
  await page.waitForSelector('.detail .pyramid, .detail .intro')
  await page.goBack()
  await page.waitForSelector('.result-wrap .match')
  for (const h of ['/catalog?q=玫瑰', '/wardrobe', '/me', `/perfume/${KEY}`]) await go(page, h)
  await shot(page, '12_desktop_detail')
  check('D 桌面端主流程 + 控制台 0 报错', page.errors.length === 0, page.errors.slice(0, 3).join(' | '))
  await ctx.close()
}

// ================================================================ 清理自己造的测试数据（只删本次随机账号发的评论）
{
  const { ctx, page } = await newPage({ ip: '10.0.0.12' })
  await go(page, `/perfume/${KEY}`)
  await page.click('.comment-login .composer-btn')
  await login(page, USER_A)
  const del = await page.evaluate(async (stamp) => {
    const list = await (await fetch(`/api/comments?perfumeKey=aimashi-dadi-hermes-terre-d&limit=50`)).json()
    let n = 0
    for (const c of list.items) {
      if (c.canDelete && c.content.includes(stamp)) {
        await fetch('/api/comments', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'delete', id: c.id }) })
        n++
      }
    }
    // 清掉测试账号的香水库 / 喜欢
    for (const [action, key] of [['setOwned', 'aimashi-dadi-hermes-terre-d']]) {
      await fetch('/api/interactions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, perfumeKey: key, active: false }) })
    }
    return n
  }, stamp)
  console.log(`🧹 已删除测试评论 ${del} 条（测试账号 ${USER_A} / ${USER_B}：线上无删号接口，可在报告中列出）`)
  await ctx.close()
}

await browser.close()
const failed = results.filter((r) => !r.ok)
console.log(`\n共 ${results.length} 项，通过 ${results.length - failed.length}，失败 ${failed.length}`)
fs.writeFileSync(path.join(SHOTS, 'e2e_results.json'), JSON.stringify({ base: BASE, at: new Date().toISOString(), results }, null, 2))
process.exit(failed.length ? 1 : 0)
