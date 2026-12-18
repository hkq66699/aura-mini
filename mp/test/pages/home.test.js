// 配香首页：一键速配、标签配香、放入香水库、结果持久化与按偏好重算、分享、无拍照入口
'use strict'
const { test, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { installWxMock } = require('../helpers/wx-mock')
const { createBackend } = require('../helpers/cloud-backend')
const L = require('../helpers/load')

const engine = require('../../miniprogram/lib/engine')
const ROUTE = 'pages/home/home'
const HOME_KEY = 'aura_home_v1'
const PAGE_DIR = path.join(L.MP_ROOT, 'pages', 'home')
const FIT_LABELS = ['高契合', '较契合', '可以一试']

let mock, m
beforeEach(() => {
  mock = installWxMock({ backend: createBackend() })
  m = L.freshModules()
})

// 模拟器不把 data-* 渲染成属性，按序号点第 n 个
async function tapNth(p, sel, i) {
  const list = p.findAll(sel)
  if (!list[i]) throw new Error(`找不到第 ${i} 个 ${sel}`)
  list[i].dispatchEvent('tap', { detail: {} })
  await L.settle()
}
const presetIdx = (id) => engine.PRESETS.findIndex((x) => x.id === id)

const keysOf = (list) => list.map((r) => r.k)
// 模拟重启小程序：本机存储保留，模块与 store 重新加载
function restart(config) {
  m = L.freshModules({ config })
}

test('首屏：品牌、Hero、速配、大家在看；没有拍照 / 识图入口', async () => {
  const p = await L.mountPage(ROUTE)
  const text = p.text()
  for (const s of ['AURA', '今日配香', '今天穿什么，', '就配什么香。', '1,000', '用标签配香', '或一键速配', '大家在看', '全部香库']) {
    assert.ok(text.includes(s), `缺少「${s}」`)
  }
  assert.equal(p.findAll('.preset-chip').length, engine.PRESETS.length)
  for (const pr of engine.PRESETS) assert.ok(text.includes(pr.name))
  assert.equal(p.findAll('.trend-card').length, 6)
  assert.deepEqual(p.data.trending.map((t) => t.k), engine.ITEMS.slice(0, 6).map((i) => i.k))
  assert.equal(p.find('#result'), null)
  assert.equal(p.find('#manual-panel'), null)
  assert.doesNotMatch(text, /拍照|识图|相机|照片/)
})

test('一键速配：3 条结果，契合度为中文标签，来源「一键速配」', async () => {
  const p = await L.mountPage(ROUTE)
  await p.tap('.preset-chip')
  const r = p.data.result
  assert.ok(r)
  assert.equal(r.sourceLabel, '一键速配')
  assert.equal(r.catalog.length, 3)
  assert.equal(r.hasOwned, false)
  assert.equal(p.findAll('.result-card').length, 3)
  assert.equal(p.findAll('.owned-card').length, 0)
  for (const c of r.catalog) {
    assert.ok(FIT_LABELS.includes(c.fit.label), c.fit.label)
    assert.ok(c.reason.length > 0)
    assert.ok(engine.BY_KEY.get(c.k))
    assert.equal(c.item.k, c.k) // cardOf 结构
  }
  const text = p.text()
  assert.ok(text.includes('一键速配'))
  assert.ok(text.includes('今天的配香结果'))
  assert.ok(text.includes(engine.PRESETS[0].profile.outfit_summary))
  assert.ok(text.includes('全库补这 3 支'))
  assert.ok(text.includes('把已有香水放进香水库'))
  assert.ok(FIT_LABELS.some((l) => text.includes(l)))
  // 与引擎直接计算一致
  const direct = engine.matchProfile(engine.PRESETS[0].profile, {})
  assert.deepEqual(keysOf(r.catalog), direct.catalog.map((x) => x.item.k))
  // 速配 chip 高亮、滚动到结果、大家在看隐藏
  assert.equal(p.data.presets[0].on, true)
  assert.equal(p.data.presets[1].on, false)
  assert.ok(mock.scrolls.some((s) => s.selector === '#result'))
  assert.equal(p.findAll('.trend-card').length, 0)
  assert.doesNotMatch(p.text(), /拍照|识图/)
})

test('标签配香：打开面板、选标签、上限提示、开始配香', async () => {
  const p = await L.mountPage(ROUTE)
  await p.tap('.hero-cta')
  assert.ok(p.find('#manual-panel'))
  assert.ok(mock.scrolls.some((s) => s.selector === '#manual-panel'))
  const text = p.text()
  for (const s of ['主风格', '配色气质', '场合', '开始配香']) assert.ok(text.includes(s), s)
  assert.equal(p.findAll('.tag-style').length, engine.STYLES.length)

  // 主风格单选：点「法式优雅」
  const styleIdx = engine.STYLES.indexOf('法式优雅')
  await tapNth(p, '.tag-style', styleIdx)
  const styleGroup = p.data.basicGroups.find((g) => g.key === 'style')
  assert.deepEqual(styleGroup.options.filter((o) => o.on).map((o) => o.t), ['法式优雅'])

  // 场合最多 2 个；只剩 1 个时不能取消
  const occ = (name) => tapNth(p, '.tag-occasions', engine.OCCASIONS.indexOf(name))
  await occ('通勤') // 默认选中的唯一一个 → 不能取消
  assert.equal(mock.lastToast(), '至少保留 1 个')
  await occ('约会')
  await occ('派对夜场')
  assert.equal(mock.lastToast(), '最多选 2 个')
  const occGroup = p.data.basicGroups.find((g) => g.key === 'occasions')
  assert.deepEqual(occGroup.options.filter((o) => o.on).map((o) => o.t), ['通勤', '约会'])

  // 更多标签：展开后能选正式度、气质（最多 3 个）
  assert.equal(p.findAll('.tag-formality').length, 0)
  await p.tap('.more-toggle')
  assert.equal(p.findAll('.tag-formality').length, 5)
  assert.ok(p.text().includes('4 · ' + engine.FORMALITY_LABELS[3]))
  await tapNth(p, '.tag-formality', 3)
  for (const mood of ['温柔', '精致', '神秘', '性感']) await tapNth(p, '.tag-moods', engine.MOODS.indexOf(mood))
  assert.equal(mock.lastToast(), '最多选 3 个')

  await p.tap('.run-manual')
  const r = p.data.result
  assert.ok(r)
  assert.equal(r.sourceLabel, '标签配香')
  assert.equal(r.catalog.length, 3)
  for (const c of r.catalog) assert.ok(FIT_LABELS.includes(c.fit.label))
  assert.equal(p.find('#manual-panel'), null) // 配完收起面板
  assert.ok(p.text().includes('标签配香'))
  assert.ok(p.text().includes('法式优雅 · 黑白灰 · 通勤/约会 · 四季皆宜穿搭'))
  // 画像与 H5 版手动面板一致
  const saved = mock.storage.get(HOME_KEY)
  assert.equal(saved.source, 'manual')
  assert.equal(saved.profile.style.primary, '法式优雅')
  assert.deepEqual(saved.profile.occasions, ['通勤', '约会'])
  assert.equal(saved.profile.formality, 4)
  assert.deepEqual(saved.profile.mood_keywords, ['温柔', '精致', '神秘'])
  const direct = engine.matchProfile(saved.profile, {})
  assert.deepEqual(keysOf(r.catalog), direct.catalog.map((x) => x.item.k))
})

test('重置标签 / 收起面板', async () => {
  const p = await L.mountPage(ROUTE)
  await p.tap('.hero-cta')
  await tapNth(p, '.tag-style', engine.STYLES.indexOf('新中式'))
  await p.tap('.reset-tags')
  const styleGroup = p.data.basicGroups.find((g) => g.key === 'style')
  assert.deepEqual(styleGroup.options.filter((o) => o.on).map((o) => o.t), [engine.defaultManualProfile().style.primary])
  await p.tap('.close-manual')
  assert.equal(p.find('#manual-panel'), null)
})

test('放入香水库：更新卡片与 store，香水库里的香出现在 ①', async () => {
  const p = await L.mountPage(ROUTE)
  await p.tap('.preset-chip')
  const first = p.data.result.catalog[0].k
  await p.tap('.result-card >>> .madd-hit')
  assert.equal(m.store.isOwned(first), true)
  assert.equal(mock.lastToast(), '已放入香水库')
  assert.equal(p.data.wardrobeCount, 1)
  const r = p.data.result
  // 签名变化 → 重算：这支进入「① 你的香水库里最合适的」，全库补位不再重复它
  assert.equal(r.hasOwned, true)
  assert.deepEqual(keysOf(r.owned), [first])
  assert.ok(!keysOf(r.catalog).includes(first))
  assert.equal(r.catalog.length, 3)
  assert.equal(p.findAll('.owned-card').length, 1)
  const ownedCardText = L.textOf(p.find('.owned-card'))
  assert.ok(ownedCardText.includes('已在香水库'))
  assert.ok(!ownedCardText.includes('放入香水库'))
  const text = p.text()
  assert.ok(text.includes('① 你的香水库里最合适的'))
  assert.ok(text.includes('1 瓶里挑'))
  assert.ok(!text.includes('把已有香水放进香水库'))
  // 存储里的结果也已更新
  assert.deepEqual(keysOf(mock.storage.get(HOME_KEY).snapshot.owned), [first])
})

test('卡片点按打开详情；香水库胶囊、空库提示、全部香库切换 Tab', async () => {
  const p = await L.mountPage(ROUTE)
  await p.tap('.trend-card >>> .pcard')
  assert.deepEqual(mock.lastNavigation(), { type: 'navigateTo', url: '/pkg-perfume/pages/perfume/perfume?key=' + engine.ITEMS[0].k })
  await p.tap('.go-catalog')
  assert.deepEqual(mock.lastNavigation(), { type: 'switchTab', url: '/pages/catalog/catalog' })
  await p.tap('.capsule-hit')
  assert.deepEqual(mock.lastNavigation(), { type: 'switchTab', url: '/pages/wardrobe/wardrobe' })

  await p.tap('.preset-chip')
  const k = p.data.result.catalog[0].k
  await p.tap('.result-card >>> .mlink')
  assert.deepEqual(mock.lastNavigation(), { type: 'navigateTo', url: '/pkg-perfume/pages/perfume/perfume?key=' + k })
  mock.clearRecords()
  await p.tap('.wardrobe-hint')
  assert.deepEqual(mock.lastNavigation(), { type: 'switchTab', url: '/pages/wardrobe/wardrobe' })
})

test('结果跨重启保留（原样展示，不重算）；不喜欢变化后重算', async () => {
  let p = await L.mountPage(ROUTE)
  await tapNth(p, '.preset-chip', presetIdx('date'))
  const before = keysOf(p.data.result.catalog)
  await p.unmount()

  // 改写存储里的理由文案：若页面重新计算就看不到这句
  const saved = mock.storage.get(HOME_KEY)
  saved.snapshot.catalog[0].reason = '保存下来的理由'
  mock.storage.set(HOME_KEY, saved)

  restart()
  p = await L.mountPage(ROUTE)
  assert.ok(p.data.result)
  assert.equal(p.data.result.sourceLabel, '一键速配')
  assert.deepEqual(keysOf(p.data.result.catalog), before)
  assert.equal(p.data.result.catalog[0].reason, '保存下来的理由')
  assert.ok(p.text().includes('保存下来的理由'))
  assert.equal(p.data.presets.find((x) => x.id === 'date').on, true)

  // 标记「不喜欢」→ 签名变化 → 立即重算，这支被排除
  m.store.setDisliked(before[0], true)
  await L.settle()
  const after = keysOf(p.data.result.catalog)
  assert.equal(after.length, 3)
  assert.ok(!after.includes(before[0]))
  assert.notEqual(p.data.result.catalog[0].reason, '保存下来的理由')
  const direct = engine.matchProfile(engine.PRESETS.find((x) => x.id === 'date').profile, { dislikedKeys: [before[0]] })
  assert.deepEqual(after, direct.catalog.map((x) => x.item.k))
  assert.equal(mock.storage.get(HOME_KEY).snapshot.catalog[0].k, after[0])
})

test('页面隐藏期间偏好变化：回到页面时重算', async () => {
  const p = await L.mountPage(ROUTE)
  await p.tap('.preset-chip')
  const before = keysOf(p.data.result.catalog)
  await p.onHide()
  m.store.setDisliked(before[1], true)
  m.store.setLiked(engine.ITEMS[5].k, true)
  await L.settle()
  assert.deepEqual(keysOf(p.data.result.catalog), before) // 隐藏时不订阅
  await p.onShow()
  assert.ok(!keysOf(p.data.result.catalog).includes(before[1]))
})

test('喜欢变化也会触发重算（签名包含喜欢）', async () => {
  const p = await L.mountPage(ROUTE)
  await p.tap('.preset-chip')
  const sig1 = mock.storage.get(HOME_KEY).snapshot.sig
  m.store.setLiked(engine.ITEMS[0].k, true)
  await L.settle()
  const sig2 = mock.storage.get(HOME_KEY).snapshot.sig
  assert.notEqual(sig1, sig2)
  assert.ok(sig2.includes(engine.ITEMS[0].k))
})

test('重新配香：清空结果并回到顶部，重启后也不再显示', async () => {
  const p = await L.mountPage(ROUTE)
  await p.tap('.preset-chip')
  assert.ok(p.data.result)
  await p.tap('.reset-result')
  assert.equal(p.data.result, null)
  assert.ok(mock.scrolls.some((s) => s.scrollTop === 0))
  assert.equal(p.findAll('.trend-card').length, 6)
  assert.ok(p.data.presets.every((x) => !x.on))
  await p.unmount()
  restart()
  const p2 = await L.mountPage(ROUTE)
  assert.equal(p2.data.result, null)
})

test('标签选择与面板状态跨重启保留；损坏的存储不报错', async () => {
  const p = await L.mountPage(ROUTE)
  await p.tap('.hero-cta')
  await tapNth(p, '.tag-palette', engine.PALETTES.indexOf('大地色'))
  await p.unmount()
  restart()
  const p2 = await L.mountPage(ROUTE)
  assert.ok(p2.find('#manual-panel'))
  const pal = p2.data.basicGroups.find((g) => g.key === 'palette')
  assert.deepEqual(pal.options.filter((o) => o.on).map((o) => o.t), ['大地色'])
  await p2.unmount()

  mock.storage.set(HOME_KEY, { profile: { style: {} }, snapshot: { sig: 'x', owned: 'bad', catalog: [{ k: 'not-a-perfume' }] }, tags: { style: '不存在', occasions: 'x' } })
  restart()
  const p3 = await L.mountPage(ROUTE) // 签名不符 → 用残缺画像重算，不抛错
  assert.ok(p3.data.result)
  assert.equal(p3.data.result.catalog.length, 3)
  const style = p3.data.basicGroups.find((g) => g.key === 'style')
  assert.deepEqual(style.options.filter((o) => o.on).map((o) => o.t), [engine.defaultManualProfile().style.primary])
})

test('香水库已有香：结果含 ①，库里的香卡片显示已在香水库、无添加按钮', async () => {
  const owned = engine.matchProfile(engine.PRESETS[3].profile, {}).catalog.map((x) => x.item.k)
  owned.forEach((k) => m.store.setOwned(k, true))
  const p = await L.mountPage(ROUTE)
  assert.equal(p.data.wardrobeCount, 3)
  assert.ok(p.text().includes('香水库 3'))
  await tapNth(p, '.preset-chip', presetIdx('night'))
  const r = p.data.result
  assert.equal(r.hasOwned, true)
  assert.equal(r.owned.length, 3)
  assert.equal(p.findAll('.owned-card').length, 3)
  assert.equal(p.findAll('.owned-card >>> .madd-hit').length, 0)
  assert.equal(p.findAll('.result-card').length, 3)
  assert.equal(p.findAll('.result-card >>> .madd-hit').length, 3)
  assert.ok(p.text().includes('3 瓶里挑'))
  assert.ok(p.text().includes('② 香水库还差一点？全库补这 3 支'))
})

test('分享标题为中文，指向首页', async () => {
  const p = await L.mountPage(ROUTE)
  const share = p.onShareAppMessage()
  assert.match(share.title, /[\u4e00-\u9fa5]/)
  assert.equal(share.path, '/pages/home/home')
})

test('云端模式下放入香水库会同步', async () => {
  mock = installWxMock({ backend: createBackend() })
  m = L.freshModules({ config: { cloud: true } })
  const p = await L.mountPage(ROUTE)
  await p.tap('.preset-chip')
  const k = p.data.result.catalog[0].k
  await p.tap('.result-card >>> .madd-hit')
  await m.store.flush()
  assert.ok(mock.calls.some((c) => c.action === 'applyOps' && c.ops.some((op) => op.type === 'owned' && op.key === k && op.on)))
})

test('静态检查：页面配置、文案与界面规范', () => {
  const json = JSON.parse(fs.readFileSync(path.join(PAGE_DIR, 'home.json'), 'utf8'))
  for (const [name, p] of Object.entries(json.usingComponents)) {
    assert.ok(p.startsWith('/components/'), `${name} 应使用绝对路径`)
    assert.ok(fs.existsSync(path.join(L.MP_ROOT, p + '.js')), p)
  }
  const wxml = fs.readFileSync(path.join(PAGE_DIR, 'home.wxml'), 'utf8')
  const js = fs.readFileSync(path.join(PAGE_DIR, 'home.js'), 'utf8')
  const wxss = fs.readFileSync(path.join(PAGE_DIR, 'home.wxss'), 'utf8')
  const all = wxml + js
  assert.doesNotMatch(all, /拍照|识图|相机|chooseMedia|chooseImage/)
  assert.doesNotMatch(all, /\bAPI\b|token|模型|密钥|云函数|openid|数据库/i)
  assert.doesNotMatch(js, /\b(window|document|localStorage|fetch)\b/)
  assert.doesNotMatch(wxml, /<image\b/) // 图片一律走 safe-image（经由卡片组件）
  assert.doesNotMatch(wxml, /https?:\/\//)
  // 字号 ≥ 22rpx，不用 px；颜色只用变量
  for (const mm of wxss.matchAll(/font-size:\s*(\d+)rpx/g)) assert.ok(Number(mm[1]) >= 22, `字号 ${mm[1]}rpx 过小`)
  assert.doesNotMatch(wxss, /\d+px\b/)
  assert.doesNotMatch(wxss, /#[0-9a-fA-F]{3,6}\b|rgba?\(/)
})
