// 香水库页（pages/wardrobe/wardrobe）：空状态、画像、适合再试、移出确认、不喜欢与撤销、跨页面状态变化、下拉刷新、静态规范
'use strict'
const { test, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { installWxMock } = require('../helpers/wx-mock')
const { createBackend } = require('../helpers/cloud-backend')
const L = require('../helpers/load')

const engine = require('../../miniprogram/lib/engine')
const ROUTE = 'pages/wardrobe/wardrobe'
const PAGE_DIR = path.join(L.MP_ROOT, 'pages', 'wardrobe')
const DETAIL = '/pkg-perfume/pages/perfume/perfume?key='

// 几支风格不同的热门香
const K = engine.ITEMS.slice(0, 12).map((x) => x.k)

let mock, m
beforeEach(() => {
  mock = installWxMock({ backend: createBackend() })
  m = L.freshModules({ config: { CLOUD_ENV: '' } })
})

// 模拟器不把 data-* 渲染成属性，按序号点第 n 个
async function tapNth(p, sel, i) {
  const list = p.findAll(sel)
  if (!list[i]) throw new Error(`找不到第 ${i} 个 ${sel}`)
  list[i].dispatchEvent('tap', { detail: {} })
  await L.settle()
}
const nextKeys = (p) => p.data.next.map((r) => r.k)
const ownedKeys = (p) => p.data.owned.map((c) => c.k)
const dislikedKeys = (p) => p.data.disliked.map((c) => c.k)

test('空状态：引导去香库 / 配香，不显示画像与推荐', async () => {
  const p = await L.mountPage(ROUTE)
  const text = p.text()
  assert.ok(text.includes('记录你已经拥有的香'))
  assert.ok(text.includes('0 瓶'))
  assert.ok(text.includes('记录保存在这台手机上')) // 纯本机模式文案
  assert.equal(p.data.empty, true)
  assert.equal(p.data.insight, null)
  assert.equal(p.findAll('.next-card').length, 0)
  assert.equal(p.findAll('.owned-card').length, 0)
  assert.equal(p.find('.insight-hero'), null)
  assert.equal(p.find('.disliked-section'), null)

  await p.tap('.empty-add')
  assert.deepEqual(mock.lastNavigation(), { type: 'switchTab', url: '/pages/catalog/catalog' })
  // 只带「怎么添加」的一次性提示，不改香库筛选
  assert.equal(mock.storage.get('aura_catalog_hint'), 'add')
  assert.equal(mock.storage.has('aura_catalog_intent'), false)
  await p.tap('.empty-match')
  assert.deepEqual(mock.lastNavigation(), { type: 'switchTab', url: '/pages/home/home' })
})

test('云端模式的空状态文案：跟随微信保存', async () => {
  mock = installWxMock({ backend: createBackend() })
  m = L.freshModules({ config: { cloud: true } })
  const p = await L.mountPage(ROUTE)
  assert.ok(p.text().includes('跟随你的微信自动保存'))
})

test('加入香水库后：计数、画像、我的香水卡片、3 支适合再试（与网页版一致）（排除已有与不喜欢）', async () => {
  const p = await L.mountPage(ROUTE)
  const owned = K.slice(0, 3)
  const disliked = [K[5], K[6]]
  for (const k of owned) m.store.setOwned(k, true)
  for (const k of disliked) m.store.setDisliked(k, true)
  await L.settle()

  assert.equal(p.data.empty, false)
  assert.equal(p.data.count, 3)
  assert.ok(p.text().includes('3 瓶'))
  assert.equal(p.findAll('.owned-card').length, 3)
  // store 新加入的排在前面
  assert.deepEqual(ownedKeys(p), owned.slice().reverse())

  // 画像与引擎一致：原型、总结、前 3 个主香调（瓶数）
  const ins = engine.buildInsights(m.store.getState().owned, m.store.getState().disliked, [])
  assert.ok(p.find('.insight-hero'))
  assert.equal(p.data.insight.archetype, ins.archetype)
  assert.equal(p.data.insight.summary, ins.summary)
  assert.ok(p.text().includes(ins.archetype))
  assert.deepEqual(p.data.insight.tags.map((t) => t.text), ins.topAccords.slice(0, 3).map((a) => `${a.zh} · ${a.value} 瓶`))
  assert.equal(p.findAll('.ih-tag').length, Math.min(3, ins.topAccords.length))
  // H5 版已去掉缺口分析，这里也不显示
  for (const g of ins.gaps) assert.ok(!p.text().includes(g), '不应显示缺口分析：' + g)

  // 适合再试：3 支，带理由与「放入香水库」，不含已有和不喜欢
  assert.equal(p.findAll('.next-card').length, 3)
  assert.deepEqual(nextKeys(p), ins.next.slice(0, 3).map((r) => r.item.k))
  for (const k of nextKeys(p)) {
    assert.ok(!owned.includes(k), '推荐不应包含已有的 ' + k)
    assert.ok(!disliked.includes(k), '推荐不应包含不喜欢的 ' + k)
  }
  for (const r of p.data.next) assert.ok(r.reason.length > 4)
  assert.equal(p.findAll('.next-card >>> .madd-hit').length, 3)
  assert.ok(p.text().includes('已排除你已有的 3 支与「不喜欢」的香'))
  // setData 只放精简字段
  const card = p.data.next[0].item
  assert.deepEqual(Object.keys(card).sort(), ['a', 'b', 'e', 'f', 'g', 'gz', 'img', 'k', 'n', 'r', 'rc', 'y'])
})

test('适合再试：点「＋ 放入香水库」立即加入并换一批；点卡片进详情', async () => {
  m.store.setOwned(K[0], true)
  m.store.setOwned(K[1], true)
  const p = await L.mountPage(ROUTE)
  const first = nextKeys(p)[0]
  await p.tap('.next-card >>> .madd-hit')
  assert.ok(m.store.isOwned(first))
  assert.equal(mock.lastToast(), '已放入香水库')
  assert.equal(p.data.count, 3)
  assert.ok(ownedKeys(p).includes(first))
  assert.ok(!nextKeys(p).includes(first))
  assert.equal(p.findAll('.next-card').length, 3)

  const k = nextKeys(p)[0]
  await p.tap('.next-card >>> .mlink')
  assert.deepEqual(mock.lastNavigation(), { type: 'navigateTo', url: DETAIL + k })
})

test('我的香水：点卡片进详情', async () => {
  m.store.setOwned(K[2], true)
  const p = await L.mountPage(ROUTE)
  await p.tap('.owned-card >>> .pcard')
  assert.deepEqual(mock.lastNavigation(), { type: 'navigateTo', url: DETAIL + K[2] })
})

test('移出：先确认；取消不改动，确认后移出并提示', async () => {
  m.store.setOwned(K[0], true)
  m.store.setOwned(K[1], true)
  const p = await L.mountPage(ROUTE)
  assert.deepEqual(ownedKeys(p), [K[1], K[0]])

  mock.setModalConfirm(false)
  await tapNth(p, '.remove-btn', 0)
  assert.equal(mock.modals.length, 1)
  assert.equal(mock.modals[0].title, '移出香水库')
  assert.ok(mock.modals[0].content.includes(engine.BY_KEY.get(K[1]).n))
  assert.equal(mock.modals[0].confirmText, '移出')
  assert.ok(m.store.isOwned(K[1]))
  assert.equal(p.findAll('.owned-card').length, 2)

  mock.setModalConfirm(true)
  await tapNth(p, '.remove-btn', 0)
  assert.equal(mock.modals.length, 2)
  assert.ok(!m.store.isOwned(K[1]))
  assert.ok(m.store.isOwned(K[0]))
  assert.equal(mock.lastToast(), '已移出香水库')
  assert.deepEqual(ownedKeys(p), [K[0]])
  assert.equal(p.data.count, 1)

  // 移出最后一瓶 → 回到空状态
  await tapNth(p, '.remove-btn', 0)
  assert.equal(p.data.empty, true)
  assert.equal(p.findAll('.owned-card').length, 0)
  assert.ok(p.text().includes('记录你已经拥有的香'))
  assert.equal(p.findAll('.next-card').length, 0)
})

test('不喜欢：列出、点行进详情、取消不喜欢后从列表消失（空香水库时也显示）', async () => {
  m.store.setDisliked(K[3], true)
  m.store.setDisliked(K[4], true)
  const p = await L.mountPage(ROUTE)
  assert.equal(p.data.empty, true)
  assert.ok(p.find('.disliked-section'))
  assert.deepEqual(dislikedKeys(p), [K[4], K[3]])
  assert.equal(p.findAll('.dis-row').length, 2)
  assert.ok(p.text().includes(engine.BY_KEY.get(K[3]).n))
  assert.ok(p.text().includes('2 支'))

  await tapNth(p, '.dis-main', 1)
  assert.deepEqual(mock.lastNavigation(), { type: 'navigateTo', url: DETAIL + K[3] })

  await tapNth(p, '.undo-hit', 0)
  assert.ok(!m.store.isDisliked(K[4]))
  assert.equal(mock.lastToast(), '已取消不喜欢')
  assert.deepEqual(dislikedKeys(p), [K[3]])

  await tapNth(p, '.undo-hit', 0)
  assert.equal(p.find('.disliked-section'), null)
})

test('取消不喜欢后它可以重新出现在推荐里', async () => {
  m.store.setOwned(K[0], true)
  m.store.setOwned(K[1], true)
  const before = engine.buildInsights([K[1], K[0]], [], []).next[0].item.k
  m.store.setDisliked(before, true)
  const p = await L.mountPage(ROUTE)
  assert.ok(!nextKeys(p).includes(before))
  await tapNth(p, '.undo-hit', 0)
  assert.ok(nextKeys(p).includes(before))
})

test('显示期间：别处的改动立即反映（含喜欢变化影响推荐）；隐藏后不再更新，回来时补上', async () => {
  const p = await L.mountPage(ROUTE)
  m.store.setOwned(K[0], true)
  await L.settle()
  assert.equal(p.data.count, 1)
  assert.equal(p.findAll('.owned-card').length, 1)

  // 喜欢也会影响推荐
  const st = () => m.store.getState()
  m.store.setLiked(K[7], true)
  await L.settle()
  assert.deepEqual(nextKeys(p), engine.buildInsights(st().owned, st().disliked, st().liked).next.slice(0, 3).map((r) => r.item.k))

  // 在别处把它标成不喜欢（与香水库互斥）
  m.store.setDisliked(K[0], true)
  await L.settle()
  assert.equal(p.data.empty, true)
  assert.deepEqual(dislikedKeys(p), [K[0]])

  await p.onHide()
  m.store.setOwned(K[1], true)
  await L.settle()
  assert.equal(p.data.count, 0, '隐藏时不订阅')

  await p.onShow()
  assert.equal(p.data.count, 1)
  assert.deepEqual(ownedKeys(p), [K[1]])
  m.store.setOwned(K[2], true)
  await L.settle()
  assert.equal(p.data.count, 2, '回来后重新订阅')

  // 多次 onShow 不重复订阅；卸载后不再更新
  await p.onShow()
  let renders = 0
  const orig = p.page.setData
  p.page.setData = function (...args) { renders++; return orig.apply(this, args) }
  m.store.setOwned(K[3], true)
  await L.settle()
  assert.equal(renders, 1)
  await p.unmount()
  m.store.setOwned(K[4], true)
  await L.settle()
  assert.equal(renders, 1)
})

test('同步状态变化不触发重新渲染', async () => {
  mock = installWxMock({ backend: createBackend() })
  m = L.freshModules({ config: { cloud: true } })
  m.store.setOwned(K[0], true)
  const p = await L.mountPage(ROUTE)
  let renders = 0
  const orig = p.page.setData
  p.page.setData = function (...args) { renders++; return orig.apply(this, args) }
  await m.store.flush()
  await L.settle()
  assert.equal(renders, 0)
})

test('快捷添加入口：画像按钮与分区「＋ 添加」都去香库，「去配今日穿搭」去首页', async () => {
  m.store.setOwned(K[0], true)
  const p = await L.mountPage(ROUTE)
  await p.tap('.ih-light')
  assert.deepEqual(mock.lastNavigation(), { type: 'switchTab', url: '/pages/catalog/catalog' })
  await p.tap('.quick-add')
  assert.deepEqual(mock.lastNavigation(), { type: 'switchTab', url: '/pages/catalog/catalog' })
  await p.tap('.ih-gold')
  assert.deepEqual(mock.lastNavigation(), { type: 'switchTab', url: '/pages/home/home' })
})

test('下拉刷新：云端模式拉取最新记录；断网提示；纯本机直接收起', async () => {
  // 纯本机
  let p = await L.mountPage(ROUTE)
  await p.onPullDownRefresh()
  assert.equal(mock.pullDownStops, 1)
  await p.unmount()

  // 云端：另一台设备已放入的香水被拉下来
  const backend = createBackend()
  mock = installWxMock({ backend })
  m = L.freshModules({ config: { cloud: true } })
  await backend.call({ action: 'applyOps', ops: [{ type: 'owned', key: K[5], on: true }] })
  p = await L.mountPage(ROUTE)
  assert.equal(p.data.count, 0)
  await p.onPullDownRefresh()
  assert.equal(mock.pullDownStops, 1)
  assert.deepEqual(ownedKeys(p), [K[5]])

  mock.setOffline(true)
  await p.onPullDownRefresh()
  assert.equal(mock.pullDownStops, 2)
  assert.equal(mock.lastToast(), '网络不稳，稍后再试')
})

test('云端模式：移出与取消不喜欢都会同步', async () => {
  mock = installWxMock({ backend: createBackend() })
  m = L.freshModules({ config: { cloud: true } })
  m.store.setOwned(K[0], true)
  m.store.setDisliked(K[1], true)
  await m.store.flush()
  const p = await L.mountPage(ROUTE)
  mock.clearRecords()
  await tapNth(p, '.remove-btn', 0)
  await tapNth(p, '.undo-hit', 0)
  await m.store.flush()
  const ops = mock.calls.filter((c) => c.action === 'applyOps').flatMap((c) => c.ops)
  assert.ok(ops.some((op) => op.type === 'owned' && op.key === K[0] && op.on === false))
  assert.ok(ops.some((op) => op.type === 'disliked' && op.key === K[1] && op.on === false))
})

test('数据里找不到的旧香水不显示、不计数', async () => {
  m.store.setOwned('no-such-perfume', true)
  m.store.setOwned(K[0], true)
  const p = await L.mountPage(ROUTE)
  assert.equal(p.data.count, 1)
  assert.deepEqual(ownedKeys(p), [K[0]])
})

test('分享指向首页，标题为中文', async () => {
  const p = await L.mountPage(ROUTE)
  const share = p.onShareAppMessage()
  assert.match(share.title, /[\u4e00-\u9fa5]/)
  assert.equal(share.path, '/pages/home/home')
})

test('静态检查：页面配置、文案与界面规范', () => {
  const json = JSON.parse(fs.readFileSync(path.join(PAGE_DIR, 'wardrobe.json'), 'utf8'))
  assert.equal(json.navigationBarTitleText, '香水库')
  assert.equal(json.enablePullDownRefresh, true)
  for (const [name, p] of Object.entries(json.usingComponents)) {
    assert.ok(p.startsWith('/components/'), `${name} 应使用绝对路径`)
    assert.ok(fs.existsSync(path.join(L.MP_ROOT, p + '.js')), p)
  }
  const wxml = fs.readFileSync(path.join(PAGE_DIR, 'wardrobe.wxml'), 'utf8')
  const js = fs.readFileSync(path.join(PAGE_DIR, 'wardrobe.js'), 'utf8')
  const wxss = fs.readFileSync(path.join(PAGE_DIR, 'wardrobe.wxss'), 'utf8')
  const all = wxml + js
  assert.match(js, /^\s*Component\(/m)
  assert.doesNotMatch(all, /拍照|识图|相机|chooseMedia|chooseImage/)
  assert.doesNotMatch(all, /\bAPI\b|token|模型|密钥|云函数|openid|数据库|登录/i)
  assert.doesNotMatch(js, /\b(window|document|localStorage|fetch)\b/)
  assert.doesNotMatch(wxml, /<image\b/)
  assert.doesNotMatch(wxml, /https?:\/\//)
  for (const mm of js.matchAll(/require\(([^)]*)\)/g)) assert.match(mm[1], /^'[^']+'$/, '只用静态 require 路径')
  for (const mm of wxss.matchAll(/font-size:\s*(\d+)rpx/g)) assert.ok(Number(mm[1]) >= 22, `字号 ${mm[1]}rpx 过小`)
  assert.doesNotMatch(wxss, /\d+px\b/)
  assert.doesNotMatch(wxss, /#[0-9a-fA-F]{3,6}\b|rgba?\(/)
  // 可点元素的热区 ≥ 88rpx
  for (const cls of ['remove-btn', 'undo-hit', 'ih-btn', 'dis-main']) {
    const rule = new RegExp(`\\.${cls}\\s*\\{[^}]*min-height:\\s*(\\d+)rpx`).exec(wxss)
    assert.ok(rule && Number(rule[1]) >= 88, `.${cls} 热区应 ≥ 88rpx`)
  }
})
