// 香库页（pages/catalog/catalog）：筛选 / 排序 / 分页 / 深链意图 / 空状态 / 卡片跳转
'use strict'
const { test, describe, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { installWxMock } = require('../helpers/wx-mock')
const L = require('../helpers/load')
const engine = require('../../miniprogram/lib/engine')

const ROUTE = 'pages/catalog/catalog'
const PAGE_DIR = path.join(L.MP_ROOT, 'pages', 'catalog')
const INTENT_KEY = 'aura_catalog_intent'

// ---------------------------------------------------------------- 参照实现（逐字照搬 H5 版 CatalogView.vue 的 filtered）
function reference({ q = '', gender = 'all', accord = '', sort = 'hot' } = {}) {
  let arr = engine.ITEMS
  if (gender !== 'all') arr = arr.filter((x) => x.g === gender)
  if (accord) arr = arr.filter((x) => (x.ae || []).includes(accord))
  const kw = q.trim().toLowerCase()
  if (kw) {
    const tokens = kw.split(/\s+/).filter(Boolean)
    arr = arr.filter((x) => {
      const hay = `${x.n} ${x.e} ${x.b} ${x.be} ${(x.a || []).join(' ')} ${x.f || ''}`.toLowerCase()
      return tokens.every((t) => hay.includes(t))
    })
  }
  const out = arr.slice()
  if (sort === 'hot') out.sort((a, b) => b.rc - a.rc)
  else if (sort === 'rating') out.sort((a, b) => (b.r - a.r) || (b.rc - a.rc))
  else out.sort((a, b) => (b.y - a.y) || (b.rc - a.rc))
  return out
}
const keysOf = (items) => items.map((x) => x.k)
const listKeys = (p) => p.data.list.map((c) => c.k)
const filteredKeys = (p) => p.page._filtered.map((x) => x.k)

let mock, m
beforeEach(() => {
  mock = installWxMock()
  m = L.freshModules({ config: { CLOUD_ENV: '' } })
})

async function tapNode(node) {
  node.dispatchEvent('tap', { detail: {} })
  await L.settle()
}
async function tapGender(p, g) {
  const i = p.data.genders.findIndex((x) => x.v === g)
  assert.ok(i >= 0, '性别选项 ' + g)
  await tapNode(p.findAll('.seg-item')[i])
}
async function tapAccord(p, en) {
  const i = en ? p.data.accords.findIndex((x) => x.en === en) + 1 : 0
  assert.ok(i >= 0, '香调 ' + en)
  await tapNode(p.findAll('.achip-hit')[i])
}
async function tapSort(p, s) {
  const i = p.data.sorts.findIndex((x) => x.v === s)
  await tapNode(p.findAll('.sort-btn')[i])
}
async function search(p, value) {
  await L.fire(p.comp, '.search-input', 'input', { value })
  await L.wait(320)
  await L.settle()
}

// ---------------------------------------------------------------- 初始状态
describe('香库 · 初始状态', () => {
  test('默认显示全部 1000 款，按最热排序，首屏 24 张卡片', async () => {
    const p = await L.mountPage(ROUTE)
    const ref = reference()
    assert.equal(ref.length, 1000)
    assert.equal(p.data.total, 1000)
    assert.equal(p.data.countText, '找到 1000 款')
    assert.match(p.text(), /找到 1000 款/)
    assert.deepEqual(listKeys(p), keysOf(ref.slice(0, 24)))
    assert.equal(p.findAll('.grid-card').length, 24)
    assert.equal(p.data.hasMore, true)
    assert.equal(p.data.moreText, '再加载 24 款（剩余 976）')
    assert.equal(p.data.ended, false)
    // 卡片数据是 cardOf 的精简结构 + 已拥有标记
    const c = p.data.list[0]
    assert.deepEqual(Object.keys(c).sort(), ['a', 'b', 'e', 'f', 'g', 'gz', 'img', 'k', 'n', 'o', 'r', 'rc', 'y'].sort())
    assert.equal(c.o, false)
  })

  test('香调 chips：全部香调 + 有香水的香调（中文名，按出现次数排序）', async () => {
    const p = await L.mountPage(ROUTE)
    const cnt = {}
    for (const it of engine.ITEMS) for (const a of it.ae || []) cnt[a] = (cnt[a] || 0) + 1
    const expected = engine.ACCORD_LIST.filter((a) => cnt[a]).sort((a, b) => cnt[b] - cnt[a])
    assert.deepEqual(p.data.accords.map((x) => x.en), expected)
    for (const a of p.data.accords) assert.equal(a.zh, engine.ACCORD_ZH[a.en])
    const chips = p.findAll('.achip')
    assert.equal(chips.length, expected.length + 1)
    assert.equal(L.textOf(chips[0]), '全部香调')
    assert.equal(L.textOf(chips[1]), engine.ACCORD_ZH[expected[0]])
    assert.ok(chips[0].dom.className.includes('on'))
    const segs = p.findAll('.seg-item').map((n) => L.textOf(n))
    assert.deepEqual(segs, ['全部', '女士', '男士', '中性'])
    assert.deepEqual(p.findAll('.sort-btn').map((n) => L.textOf(n)), ['最热', '高分', '最新'])
  })
})

// ---------------------------------------------------------------- 筛选
describe('香库 · 筛选', () => {
  test('性别 + 香调 + 搜索逐步收窄，结果与直接计算一致', async () => {
    const p = await L.mountPage(ROUTE)

    await tapGender(p, 'women')
    let ref = reference({ gender: 'women' })
    assert.ok(ref.length > 0 && ref.length < 1000)
    assert.deepEqual(filteredKeys(p), keysOf(ref))
    assert.equal(p.data.countText, `找到 ${ref.length} 款`)
    assert.ok(p.data.list.every((c) => c.g === 'women'))

    // 选在女士香里最常见的香调
    const cnt = {}
    for (const it of ref) for (const a of it.ae || []) cnt[a] = (cnt[a] || 0) + 1
    const accord = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0]
    await tapAccord(p, accord)
    const ref2 = reference({ gender: 'women', accord })
    assert.ok(ref2.length > 0 && ref2.length < ref.length)
    assert.deepEqual(filteredKeys(p), keysOf(ref2))
    assert.equal(p.data.accord, accord)

    // 搜这个集合里最常见的品牌（英文、大写，验证大小写不敏感）
    const brands = {}
    for (const it of ref2) brands[it.be] = (brands[it.be] || 0) + 1
    const brand = Object.keys(brands).filter(Boolean).sort((a, b) => brands[b] - brands[a])[0]
    await search(p, brand.toUpperCase())
    const ref3 = reference({ gender: 'women', accord, q: brand.toUpperCase() })
    assert.ok(ref3.length > 0 && ref3.length < ref2.length)
    assert.deepEqual(filteredKeys(p), keysOf(ref3))
    assert.deepEqual(listKeys(p), keysOf(ref3.slice(0, 24)))
    assert.equal(p.data.total, ref3.length)
  })

  test('中文名 / 品牌 / 多关键词搜索', async () => {
    const p = await L.mountPage(ROUTE)
    const first = engine.ITEMS[0]
    await search(p, first.n)
    assert.deepEqual(filteredKeys(p), keysOf(reference({ q: first.n })))
    assert.ok(filteredKeys(p).includes(first.k))

    await search(p, `  ${first.b}   ${first.n} `)
    assert.deepEqual(filteredKeys(p), keysOf(reference({ q: `${first.b} ${first.n}` })))
    assert.ok(filteredKeys(p).includes(first.k))
  })

  test('搜索有防抖：输入后稍等才生效，按「搜索」键立即生效', async () => {
    const p = await L.mountPage(ROUTE)
    await L.fire(p.comp, '.search-input', 'input', { value: 'zzzz-没有这款香' })
    assert.equal(p.data.q, 'zzzz-没有这款香')
    assert.equal(p.data.total, 1000, '防抖期间结果不变')
    await L.wait(320)
    await L.settle()
    assert.equal(p.data.total, 0)

    await L.fire(p.comp, '.search-input', 'input', { value: 'chanel' })
    await L.fire(p.comp, '.search-input', 'confirm', { value: 'chanel' })
    assert.deepEqual(filteredKeys(p), keysOf(reference({ q: 'chanel' })))
  })

  test('清空搜索按钮', async () => {
    const p = await L.mountPage(ROUTE)
    assert.equal(p.find('.search-clear'), null)
    await search(p, 'dior')
    assert.ok(p.data.total < 1000)
    await p.tap('.search-clear')
    assert.equal(p.data.q, '')
    assert.equal(p.data.total, 1000)
    assert.equal(p.find('.search-clear'), null)
  })

  test('再点一次已选香调 = 取消；点「全部香调」也取消', async () => {
    const p = await L.mountPage(ROUTE)
    await tapAccord(p, 'woody')
    assert.equal(p.data.accord, 'woody')
    assert.deepEqual(filteredKeys(p), keysOf(reference({ accord: 'woody' })))
    await tapAccord(p, 'woody')
    assert.equal(p.data.accord, '')
    assert.equal(p.data.total, 1000)
    await tapAccord(p, 'rose')
    assert.equal(p.data.accord, 'rose')
    await tapAccord(p, '')
    assert.equal(p.data.accord, '')
    assert.equal(p.data.total, 1000)
  })

  test('无结果时显示空状态，「清空筛选」恢复全部', async () => {
    const p = await L.mountPage(ROUTE)
    await tapGender(p, 'men')
    await tapSort(p, 'new')
    await search(p, 'qqqq-没有这款香')
    assert.equal(p.data.total, 0)
    assert.equal(p.data.empty, true)
    assert.equal(p.data.countText, '没有找到匹配的香水')
    assert.equal(p.find('.grid'), null)
    assert.equal(p.find('.more-btn'), null)
    assert.equal(p.find('.end-mark'), null)
    assert.match(p.text(), /没有找到这瓶香/)
    await p.tap('.reset-btn')
    assert.equal(p.data.q, '')
    assert.equal(p.data.gender, 'all')
    assert.equal(p.data.accord, '')
    assert.equal(p.data.sort, 'hot')
    assert.equal(p.data.total, 1000)
    assert.equal(p.findAll('.grid-card').length, 24)
  })
})

// ---------------------------------------------------------------- 排序
describe('香库 · 排序', () => {
  test('最热 / 高分 / 最新与 H5 版排序一致（含筛选后）', async () => {
    const p = await L.mountPage(ROUTE)
    for (const sort of ['rating', 'new', 'hot']) {
      await tapSort(p, sort)
      assert.equal(p.data.sort, sort)
      assert.deepEqual(filteredKeys(p), keysOf(reference({ sort })), sort)
      assert.ok(p.findAll('.sort-btn')[p.data.sorts.findIndex((s) => s.v === sort)].dom.className.includes('on'))
    }
    await tapGender(p, 'unisex')
    for (const sort of ['rating', 'new', 'hot']) {
      await tapSort(p, sort)
      assert.deepEqual(filteredKeys(p), keysOf(reference({ gender: 'unisex', sort })), 'unisex ' + sort)
    }
  })

  test('排序结果单调：最热按评价人数、高分按评分（同分看人数）、最新按年份（同年看人数）', async () => {
    const p = await L.mountPage(ROUTE)
    const pairs = (arr) => arr.slice(1).map((b, i) => [arr[i], b])
    assert.ok(pairs(p.page._filtered).every(([a, b]) => a.rc >= b.rc))
    await tapSort(p, 'rating')
    assert.ok(pairs(p.page._filtered).every(([a, b]) => a.r > b.r || (a.r === b.r && a.rc >= b.rc)))
    await tapSort(p, 'new')
    assert.ok(pairs(p.page._filtered).every(([a, b]) => a.y > b.y || (a.y === b.y && a.rc >= b.rc)))
  })

  test('切换筛选或排序都回到第一页', async () => {
    const p = await L.mountPage(ROUTE)
    await p.onReachBottom()
    await p.onReachBottom()
    assert.equal(p.data.list.length, 72)
    await tapSort(p, 'rating')
    assert.equal(p.data.list.length, 24)
    await p.onReachBottom()
    assert.equal(p.data.list.length, 48)
    await tapGender(p, 'women')
    assert.equal(p.data.list.length, 24)
  })
})

// ---------------------------------------------------------------- 分页
describe('香库 · 分页', () => {
  test('触底每次追加 24 款，到底后显示结束标记且不再追加', async () => {
    const p = await L.mountPage(ROUTE)
    const ref = reference()
    // 追加时只 setData 新增项，不整表重发
    const sent = []
    const orig = p.page.setData
    p.page.setData = function (d, cb) { sent.push(d); return orig.call(this, d, cb) }
    let expected = 24
    while (p.data.hasMore) {
      sent.length = 0
      await p.onReachBottom()
      expected = Math.min(1000, expected + 24)
      assert.equal(p.data.list.length, expected)
      assert.ok(sent.every((d) => !('list' in d)), '追加时不应整表 setData')
    }
    assert.equal(expected, 1000)
    assert.deepEqual(listKeys(p), keysOf(ref))
    assert.equal(p.findAll('.grid-card').length, 1000)
    assert.equal(p.data.ended, true)
    assert.equal(p.find('.more-btn'), null)
    assert.equal(L.textOf(p.find('.end-mark')), '· 已经到底了，共 1000 款 ·')
    await p.onReachBottom()
    assert.equal(p.data.list.length, 1000)
    p.page.setData = orig
  })

  test('「再加载」按钮与触底效果相同，最后一页显示剩余数量', async () => {
    const p = await L.mountPage(ROUTE)
    await tapGender(p, 'men')
    const ref = reference({ gender: 'men' })
    assert.ok(ref.length > 48)
    assert.equal(L.textOf(p.find('.more-btn')), `再加载 24 款（剩余 ${ref.length - 24}）`)
    await p.tap('.more-btn')
    assert.equal(p.data.list.length, 48)
    while (p.data.hasMore) await p.tap('.more-btn')
    assert.deepEqual(listKeys(p), keysOf(ref))
    assert.ok(p.find('.end-mark'))
  })

  test('结果不满一页时直接显示结束标记', async () => {
    const p = await L.mountPage(ROUTE)
    const first = engine.ITEMS[0]
    await search(p, first.e)
    const ref = reference({ q: first.e })
    assert.ok(ref.length > 0 && ref.length <= 24)
    assert.equal(p.data.hasMore, false)
    assert.equal(p.data.ended, true)
    assert.ok(p.find('.end-mark'))
  })
})

// ---------------------------------------------------------------- 深链
describe('香库 · 深链', () => {
  test('onLoad 参数 q / g / a / s 预设筛选（含 URL 编码）', async () => {
    const p = await L.mountPage(ROUTE, { query: { q: encodeURIComponent('香'), g: 'women', a: 'warm%20spicy', s: 'rating' } })
    assert.equal(p.data.q, '香')
    assert.equal(p.data.gender, 'women')
    assert.equal(p.data.accord, 'warm spicy')
    assert.equal(p.data.sort, 'rating')
    assert.deepEqual(filteredKeys(p), keysOf(reference({ q: '香', gender: 'women', accord: 'warm spicy', sort: 'rating' })))
  })

  test('非法参数回到默认值', async () => {
    const p = await L.mountPage(ROUTE, { query: { g: 'kids', a: 'plastic', s: 'cheap' } })
    assert.equal(p.data.gender, 'all')
    assert.equal(p.data.accord, '')
    assert.equal(p.data.sort, 'hot')
    assert.equal(p.data.total, 1000)
  })

  test('从香水库过来：显示一次「怎么添加」提示，不改筛选；可关闭，离开后不再显示', async () => {
    const p = await L.mountPage(ROUTE)
    await tapGender(p, 'men')
    assert.equal(p.find('.add-hint'), null)
    wx.setStorageSync('aura_catalog_hint', 'add')
    await p.onHide()
    await p.onShow()
    assert.equal(mock.storage.has('aura_catalog_hint'), false, '提示标记读取后删除')
    assert.match(p.find('.add-hint').dom.textContent, /放入香水库/)
    assert.equal(p.data.gender, 'men', '筛选不变')
    await p.tap('.add-hint-close')
    assert.equal(p.find('.add-hint'), null)
    wx.setStorageSync('aura_catalog_hint', 'add')
    await p.onHide()
    await p.onShow()
    await p.onHide()
    await p.onShow()
    assert.equal(p.find('.add-hint'), null, '离开再回来不再显示')
  })

  test('onShow 读取一次性意图 aura_catalog_intent：整体替换筛选、删除该键、滚回顶部', async () => {
    const p = await L.mountPage(ROUTE)
    await tapGender(p, 'men')
    await p.onReachBottom()
    // 其他页面：写入意图后 switchTab 回香库
    wx.setStorageSync(INTENT_KEY, { a: 'rose' })
    await p.onHide()
    await p.onShow()
    assert.equal(mock.storage.has(INTENT_KEY), false, '意图读取后应删除')
    assert.equal(p.data.accord, 'rose')
    assert.equal(p.data.gender, 'all', '意图里没有的字段回到默认')
    assert.equal(p.data.list.length, 24)
    assert.deepEqual(filteredKeys(p), keysOf(reference({ accord: 'rose' })))
    assert.deepEqual(mock.scrolls[mock.scrolls.length - 1], { scrollTop: 0, selector: undefined })

    // 再次显示（没有新意图）不改变筛选
    await p.onHide()
    await tapSort(p, 'new')
    await p.onShow()
    assert.equal(p.data.accord, 'rose')
    assert.equal(p.data.sort, 'new')
  })

  test('意图也可以是 JSON 字符串；首次打开香库时同样生效；非法值被忽略', async () => {
    wx.setStorageSync(INTENT_KEY, JSON.stringify({ q: 'dior', g: 'men', a: 'nope', s: 'new' }))
    const p = await L.mountPage(ROUTE)
    assert.equal(mock.storage.has(INTENT_KEY), false)
    assert.equal(p.data.q, 'dior')
    assert.equal(p.data.gender, 'men')
    assert.equal(p.data.accord, '')
    assert.equal(p.data.sort, 'new')
    assert.deepEqual(filteredKeys(p), keysOf(reference({ q: 'dior', gender: 'men', sort: 'new' })))
  })

  test('意图会打断还没生效的搜索防抖', async () => {
    const p = await L.mountPage(ROUTE)
    await L.fire(p.comp, '.search-input', 'input', { value: 'chanel' })
    wx.setStorageSync(INTENT_KEY, { a: 'oud' })
    await p.onShow()
    await L.wait(320)
    await L.settle()
    assert.equal(p.data.q, '')
    assert.deepEqual(filteredKeys(p), keysOf(reference({ accord: 'oud' })))
  })

  test('分享带上当前筛选', async () => {
    const p = await L.mountPage(ROUTE)
    assert.equal(p.onShareAppMessage().path, '/pages/catalog/catalog')
    await tapGender(p, 'women')
    await tapAccord(p, 'warm spicy')
    await tapSort(p, 'rating')
    await search(p, '香奈儿')
    const share = p.onShareAppMessage()
    assert.equal(share.path, '/pages/catalog/catalog?q=' + encodeURIComponent('香奈儿') + '&g=women&a=warm%20spicy&s=rating')
    assert.ok(share.title && !/[a-z]{4,}/i.test(share.title.replace('AURA', '')))
  })
})

// ---------------------------------------------------------------- 其他交互
describe('香库 · 其他', () => {
  test('点卡片打开详情页', async () => {
    const p = await L.mountPage(ROUTE)
    const key = p.data.list[0].k
    await p.tap('.grid-card >>> .pcard')
    assert.deepEqual(mock.lastNavigation(), { type: 'navigateTo', url: '/pkg-perfume/pages/perfume/perfume?key=' + key })
  })

  test('下拉刷新不改筛选，只收起', async () => {
    const p = await L.mountPage(ROUTE)
    await tapGender(p, 'unisex')
    await p.onReachBottom()
    const before = listKeys(p)
    await p.onPullDownRefresh()
    assert.equal(mock.pullDownStops, 1)
    assert.equal(p.data.gender, 'unisex')
    assert.deepEqual(listKeys(p), before)
  })

  test('已在香水库的香水显示「已拥有」角标，并随香水库变化更新', async () => {
    const pre = engine.ITEMS.slice().sort((a, b) => b.rc - a.rc)[1].k
    m.store.setOwned(pre, true)
    const p = await L.mountPage(ROUTE)
    assert.equal(p.data.list[1].o, true)
    assert.equal(p.findAll('.grid-card >>> .powned').length, 1)
    const k0 = p.data.list[0].k
    m.store.setOwned(k0, true)
    await L.settle()
    assert.equal(p.data.list[0].o, true)
    assert.equal(p.findAll('.grid-card >>> .powned').length, 2)
    // 页面隐藏期间的变化，在 onShow 时补上
    await p.onHide()
    m.store.setOwned(k0, false)
    await L.settle()
    assert.equal(p.data.list[0].o, true)
    await p.onShow()
    assert.equal(p.data.list[0].o, false)
    await p.unmount()
  })

  test('1,000 款里反复筛选足够快', async () => {
    const p = await L.mountPage(ROUTE)
    const words = ['a', 'e', 'o', '香', '花', 'dior', 'chanel', 'wood', '柑', 'n']
    const t0 = Date.now()
    for (const w of words) {
      p.page.setData({ q: w })
      p.page.onConfirm()
      assert.deepEqual(filteredKeys(p), keysOf(reference({ q: w })))
    }
    const ms = Date.now() - t0
    assert.ok(ms < 3000, `10 次筛选用了 ${ms}ms`)
  })
})

// ---------------------------------------------------------------- 静态检查（界面规范）
describe('香库 · 界面规范', () => {
  const wxml = fs.readFileSync(path.join(PAGE_DIR, 'catalog.wxml'), 'utf8')
  const wxss = fs.readFileSync(path.join(PAGE_DIR, 'catalog.wxss'), 'utf8')
  const js = fs.readFileSync(path.join(PAGE_DIR, 'catalog.js'), 'utf8')
  const json = JSON.parse(fs.readFileSync(path.join(PAGE_DIR, 'catalog.json'), 'utf8'))

  test('页面配置：标题、下拉刷新、组件绝对路径', () => {
    assert.equal(json.navigationBarTitleText, '香库')
    assert.equal(json.enablePullDownRefresh, true)
    for (const [name, p] of Object.entries(json.usingComponents)) {
      assert.ok(p.startsWith('/components/'), name)
      assert.ok(fs.existsSync(path.join(L.MP_ROOT, p + '.js')), p)
    }
  })

  test('字号 ≥ 22rpx，只用 rpx，颜色只用变量', () => {
    for (const m of wxss.matchAll(/font-size:\s*(\d+)(rpx|px)/g)) {
      assert.equal(m[2], 'rpx')
      assert.ok(Number(m[1]) >= 22, 'font-size ' + m[0])
    }
    assert.ok(!/\b\d+px\b/.test(wxss.replace(/\/\*[\s\S]*?\*\//g, '')), '不应出现 px')
    assert.ok(!/#[0-9a-f]{3,6}\b/i.test(wxss), '颜色应使用 app.wxss 变量')
  })

  test('没有开发术语与拍照入口；没有原生 image（统一走 safe-image）', () => {
    const copy = wxml + js.replace(/\/\/.*$/gm, '')
    assert.ok(!/API|token|模型|密钥|云函数|openid|数据库|拍照|识图|相机/i.test(wxml))
    assert.ok(!/拍照|识图|camera|chooseMedia|chooseImage/i.test(copy))
    assert.ok(!/<image\b/.test(wxml))
    assert.ok(!/localStorage|window\.|document\.|fetch\(/.test(js))
  })
})
