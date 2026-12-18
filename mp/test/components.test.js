// 组件测试：safe-image、perfume-card、match-card、profile-sheet
'use strict'
const { test, describe, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { installWxMock } = require('./helpers/wx-mock')
const L = require('./helpers/load')

const CARD = {
  k: 'maison-rose-01', n: '玫瑰晨露', e: 'Rose Dew', b: 'Maison Test', g: 'women', gz: '女士',
  r: 4.3, rc: 120, y: 2019, a: ['花香', '木质', '果香'], f: '', img: '',
}

let mock
function setup(config) {
  mock = installWxMock()
  return L.freshModules({ config })
}

// 极简假后端：只实现 updateProfile，可指定失败码
function profileBackend(opts) {
  const o = opts || {}
  return {
    events: [],
    call(event) {
      this.events.push(event)
      if (event.action !== 'updateProfile') return Promise.resolve({ ok: false, code: 'unknown_action', message: '未知操作' })
      if (o.failCode) return Promise.resolve({ ok: false, code: o.failCode, message: '未通过' })
      return Promise.resolve({ ok: true, data: { nickname: event.nickname, avatar: event.avatar } })
    },
  }
}

// ---------------------------------------------------------------- safe-image
describe('safe-image', () => {
  beforeEach(() => setup())

  test('无图时显示首字占位与小字', async () => {
    const c = L.mount('components/safe-image/safe-image', { src: '', text: '玫瑰晨露', sub: '花香' })
    await L.settle()
    assert.equal(L.find(c, '.safe-img'), null)
    assert.equal(L.textOf(L.find(c, '.safe-letter')), '玫')
    assert.equal(L.textOf(L.find(c, '.safe-sub')), '花香')
  })

  test('没有文字时占位为「香」', async () => {
    const c = L.mount('components/safe-image/safe-image', {})
    await L.settle()
    assert.equal(L.textOf(c), '香')
    assert.equal(L.find(c, '.safe-sub'), null)
  })

  test('有图时显示图片，加载失败后回退到首字，换图后重新尝试', async () => {
    const c = L.mount('components/safe-image/safe-image', { src: 'cloud://env/images/a.webp', text: 'Aura', radius: 24 })
    await L.settle()
    assert.ok(L.find(c, '.safe-img'), '应渲染 image')
    assert.equal(c.data.mode, 'aspectFill')
    assert.equal(c.data.boxStyle, 'border-radius:24rpx;')
    await L.fire(c, '.safe-img', 'error')
    assert.equal(c.data.broken, true)
    assert.equal(L.find(c, '.safe-img'), null)
    assert.equal(L.textOf(c), 'A')
    c.setData({ src: 'cloud://env/images/b.webp' })
    await L.settle()
    assert.equal(c.data.broken, false)
    assert.ok(L.find(c, '.safe-img'))
  })
})

// ---------------------------------------------------------------- perfume-card
describe('perfume-card', () => {
  beforeEach(() => setup())

  test('显示品牌、名称、评分、前两个香调，图片交给 safe-image', async () => {
    const c = L.mount('components/perfume-card/perfume-card', { item: Object.assign({}, CARD, { img: 'cloud://env/images/maison-rose-01.webp' }) })
    await L.settle()
    assert.equal(L.textOf(L.find(c, '.pbrand')), 'Maison Test')
    assert.equal(L.textOf(L.find(c, '.pname')), '玫瑰晨露')
    assert.equal(L.textOf(L.find(c, '.paccords')), '花香 · 木质')
    assert.match(L.textOf(L.find(c, '.prating')), /★\s*4\.3/)
    assert.equal(L.find(c, '.powned'), null)
    const img = L.find(c, '.pimg')
    assert.equal(img.data.src, 'cloud://env/images/maison-rose-01.webp')
    assert.equal(img.data.sub, '花香')
  })

  test('点卡片只抛出一次 tap { key }，组件内部不跳转', async () => {
    const c = L.mount('components/perfume-card/perfume-card', { item: CARD })
    await L.settle()
    const taps = L.listen(c, 'tap')
    await L.tap(c, '.pcard')
    assert.deepEqual(taps, [{ key: 'maison-rose-01' }])
    assert.equal(mock.navigations.length, 0)
  })

  test('无评分不显示角标；owned 显示「已拥有」；item 更新后重新计算', async () => {
    const c = L.mount('components/perfume-card/perfume-card', { item: Object.assign({}, CARD, { r: 0 }), owned: true })
    await L.settle()
    assert.equal(L.find(c, '.prating'), null)
    assert.match(L.textOf(L.find(c, '.powned')), /已拥有/)
    c.setData({ item: Object.assign({}, CARD, { k: 'other', n: '雪松', a: [] }) })
    await L.settle()
    assert.equal(L.textOf(L.find(c, '.pname')), '雪松')
    assert.equal(c.data.sub, 'AURA')
    const taps = L.listen(c, 'tap')
    await L.tap(c, '.pcard')
    assert.deepEqual(taps, [{ key: 'other' }])
  })
})

// ---------------------------------------------------------------- match-card
describe('match-card', () => {
  beforeEach(() => setup())

  const props = (extra) => Object.assign({
    item: CARD, fit: { level: 'high', label: '高契合' }, reason: '玫瑰与木质的组合，正合你选的温柔气质。',
    explore: true, taste: true, owned: false, showAdd: true,
  }, extra || {})

  test('显示契合度、小众探索、合你口味、香调、理由、查看详情、放入香水库', async () => {
    const c = L.mount('components/match-card/match-card', props())
    await L.settle()
    const text = L.textOf(c)
    for (const s of ['高契合', '小众探索', '合你口味', '花香', '木质', '果香', '玫瑰与木质的组合', '查看详情', '＋ 放入香水库', 'Maison Test · 女士', '★ 4.3']) {
      assert.ok(text.includes(s), `缺少「${s}」：${text}`)
    }
    assert.ok(L.find(c, '.mbadge.mbadge-high'))
    assert.equal(L.find(c, '.mowned'), null)
  })

  test('open / add 事件带 key；点三处入口都抛 open', async () => {
    const c = L.mount('components/match-card/match-card', props())
    await L.settle()
    const opens = L.listen(c, 'open')
    const adds = L.listen(c, 'add')
    await L.tap(c, '.mmedia')
    await L.tap(c, '.mname')
    await L.tap(c, '.mlink')
    await L.tap(c, '.madd-hit')
    assert.equal(opens.length, 3)
    assert.ok(opens.every((d) => d.key === 'maison-rose-01'))
    assert.deepEqual(adds, [{ key: 'maison-rose-01' }])
    assert.equal(mock.navigations.length, 0)
  })

  test('已在香水库：显示「已在香水库」，不显示添加按钮', async () => {
    const c = L.mount('components/match-card/match-card', props({ owned: true }))
    await L.settle()
    assert.equal(L.find(c, '.madd-hit'), null)
    assert.match(L.textOf(L.find(c, '.mowned')), /已在香水库/)
  })

  test('不传可选项时不显示对应内容；契合度等级映射样式', async () => {
    const c = L.mount('components/match-card/match-card', { item: CARD, fit: { level: 'low', label: '可以一试' } })
    await L.settle()
    const text = L.textOf(c)
    assert.ok(!text.includes('小众探索'))
    assert.ok(!text.includes('合你口味'))
    assert.ok(!text.includes('放入香水库'))
    assert.ok(!text.includes('已在香水库'))
    assert.equal(L.find(c, '.mreason'), null)
    assert.ok(L.find(c, '.mbadge.mbadge-low'))
    c.setData({ fit: { level: 'mid', label: '较契合' } })
    await L.settle()
    assert.ok(L.find(c, '.mbadge.mbadge-mid'))
    c.setData({ fit: null })
    await L.settle()
    assert.equal(L.find(c, '.mbadge'), null)
  })
})

// ---------------------------------------------------------------- profile-sheet
describe('profile-sheet', () => {
  const SHEET = 'components/profile-sheet/profile-sheet'

  test('show=false 时不渲染；show=true 时显示标题、提示、建议昵称', async () => {
    setup()
    const c = L.mount(SHEET, { show: false })
    await L.settle()
    assert.equal(L.find(c, '.ps-sheet'), null)
    c.setData({ show: true, hint: '设置昵称后就能发表评论' })
    await L.settle()
    assert.ok(L.find(c, '.ps-sheet'))
    const text = L.textOf(c)
    assert.ok(text.includes('设置头像和昵称'))
    assert.ok(text.includes('设置昵称后就能发表评论'))
    assert.match(c.data.placeholder, /^香友\d{4}$/)
  })

  test('关闭：点遮罩或取消都抛 close', async () => {
    setup()
    const c = L.mount(SHEET, { show: true })
    await L.settle()
    const closes = L.listen(c, 'close')
    await L.tap(c, '.ps-mask')
    await L.tap(c, '.ps-cancel')
    assert.equal(closes.length, 2)
  })

  test('纯本机模式：不显示头像选择，只保存昵称', async () => {
    const { store } = setup({ CLOUD_ENV: '' })
    const c = L.mount(SHEET, { show: true, nickname: '', avatar: 'http://tmp/old.png' })
    await L.settle()
    assert.equal(L.find(c, '.ps-avatar-btn'), null)
    const saved = L.listen(c, 'saved')
    await L.fire(c, '.ps-input', 'input', { value: '  小雪松  ' })
    await L.tap(c, '.ps-save')
    assert.deepEqual(saved, [{ nickname: '小雪松', avatar: '' }])
    assert.deepEqual(store.getState().profile, { nickname: '小雪松', avatar: '' })
    assert.equal(mock.uploads.length, 0)
    assert.equal(mock.calls.length, 0)
    assert.equal(mock.lastToast(), '已保存')
    // 存进了本机
    assert.equal(mock.wx.getStorageSync('aura_mp_state_v1').profile.nickname, '小雪松')
  })

  test('昵称留空时使用建议昵称「香友xxxx」', async () => {
    const { store } = setup()
    const c = L.mount(SHEET, { show: true })
    await L.settle()
    const placeholder = c.data.placeholder
    await L.tap(c, '.ps-save')
    assert.equal(store.getState().profile.nickname, placeholder)
    assert.match(placeholder, /^香友\d{4}$/)
  })

  test('昵称超过 20 个字时提示，不保存', async () => {
    const { store } = setup()
    const c = L.mount(SHEET, { show: true })
    await L.settle()
    c.setData({ draftNick: '香'.repeat(21) })
    const saved = L.listen(c, 'saved')
    await L.tap(c, '.ps-save')
    assert.equal(saved.length, 0)
    assert.equal(c.data.error, '昵称最多 20 个字')
    assert.equal(store.getState().profile.nickname, '')
  })

  test('微信昵称校验未通过时清空并提示', async () => {
    setup()
    const c = L.mount(SHEET, { show: true, nickname: '旧名' })
    await L.settle()
    assert.equal(c.data.draftNick, '旧名')
    await L.fire(c, '.ps-input', 'nicknamereview', { pass: false, timeout: false })
    assert.equal(c.data.draftNick, '')
    assert.equal(c.data.error, '昵称未通过审核，换一个试试')
  })

  test('云同步模式：先上传临时头像，再保存资料', async () => {
    const { store } = setup({ cloud: true })
    const backend = profileBackend()
    mock.setBackend(backend)
    const c = L.mount(SHEET, { show: true, nickname: '香友0001', avatar: '' })
    await L.settle()
    assert.ok(L.find(c, '.ps-avatar-btn'), '云同步模式应显示头像选择')
    const saved = L.listen(c, 'saved')
    await L.fire(c, '.ps-avatar-btn', 'chooseavatar', { avatarUrl: 'http://tmp/wx123abc.PNG' })
    assert.equal(c.data.draftAvatar, 'http://tmp/wx123abc.PNG')
    await L.fire(c, '.ps-input', 'blur', { value: '晚香玉' })
    await L.tap(c, '.ps-save')
    assert.equal(mock.uploads.length, 1)
    const up = mock.uploads[0]
    assert.match(up.cloudPath, /^avatars\/[a-z0-9]+\.png$/)
    assert.equal(up.filePath, 'http://tmp/wx123abc.PNG')
    const ev = backend.events.find((e) => e.action === 'updateProfile')
    assert.deepEqual({ nickname: ev.nickname, avatar: ev.avatar }, { nickname: '晚香玉', avatar: up.fileID })
    assert.deepEqual(saved, [{ nickname: '晚香玉', avatar: up.fileID }])
    assert.deepEqual(store.getState().profile, { nickname: '晚香玉', avatar: up.fileID })
    assert.equal(mock.lastToast(), '已保存')
  })

  test('云同步模式：头像已是云端文件时不重复上传', async () => {
    const { store } = setup({ cloud: true })
    mock.setBackend(profileBackend())
    const c = L.mount(SHEET, { show: true, nickname: '香友0002', avatar: 'cloud://test-env/avatars/old.jpg' })
    await L.settle()
    await L.tap(c, '.ps-save')
    assert.equal(mock.uploads.length, 0)
    assert.equal(store.getState().profile.avatar, 'cloud://test-env/avatars/old.jpg')
  })

  test('昵称未通过审核：提示并恢复原资料，不抛 saved', async () => {
    const { store } = setup({ cloud: true })
    mock.setBackend(profileBackend({ failCode: 'content_risky' }))
    const c = L.mount(SHEET, { show: true })
    await L.settle()
    const saved = L.listen(c, 'saved')
    await L.fire(c, '.ps-input', 'input', { value: '违规昵称' })
    await L.tap(c, '.ps-save')
    assert.equal(saved.length, 0)
    assert.equal(c.data.error, '昵称未通过审核，换一个试试')
    assert.equal(mock.lastToast(), '昵称未通过审核，换一个试试')
    assert.equal(c.data.saving, false)
    assert.equal(store.getState().profile.nickname, '')
  })

  test('断网：上传失败时提示网络不稳', async () => {
    const { store } = setup({ cloud: true })
    mock.setBackend(profileBackend())
    mock.setOffline(true)
    const c = L.mount(SHEET, { show: true })
    await L.settle()
    await L.fire(c, '.ps-avatar-btn', 'chooseavatar', { avatarUrl: 'wxfile://tmp_abc.jpg' })
    await L.tap(c, '.ps-save')
    assert.equal(c.data.error, '网络不稳，稍后再试')
    assert.equal(mock.lastToast(), '网络不稳，稍后再试')
    assert.equal(store.getState().profile.nickname, '')
    // 恢复网络后可以保存
    mock.setOffline(false)
    await L.tap(c, '.ps-save')
    assert.equal(mock.uploads.length, 1)
    assert.match(store.getState().profile.avatar, /^cloud:\/\/.*avatars\/[a-z0-9]+\.jpg$/)
  })
})

// ---------------------------------------------------------------- 界面规范静态检查
describe('组件界面规范', () => {
  const dir = path.join(L.MP_ROOT, 'components')
  const comps = fs.readdirSync(dir).filter((n) => fs.statSync(path.join(dir, n)).isDirectory())

  test('四个组件文件齐全', () => {
    for (const name of ['safe-image', 'perfume-card', 'match-card', 'profile-sheet']) {
      for (const ext of ['js', 'json', 'wxml', 'wxss']) {
        assert.ok(fs.existsSync(path.join(dir, name, `${name}.${ext}`)), `缺少 ${name}.${ext}`)
      }
    }
  })

  test('字号 ≥ 22rpx、只用 rpx / em、颜色只用变量（阴影除外）', () => {
    for (const name of comps) {
      const css = fs.readFileSync(path.join(dir, name, `${name}.wxss`), 'utf8')
      for (const m of css.matchAll(/font-size:\s*([\d.]+)(rpx|px|em)/g)) {
        if (m[2] === 'px') assert.fail(`${name}: 字号不要用 px（${m[0]}）`)
        if (m[2] === 'rpx') assert.ok(Number(m[1]) >= 22, `${name}: 字号 ${m[0]} 小于 22rpx`)
      }
      const noShadow = css.replace(/box-shadow:[^;]+;/g, '')
      const hex = noShadow.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g)
      assert.equal(hex, null, `${name}: 颜色请用 app.wxss 变量（${hex}）`)
    }
  })

  test('文案里没有技术用语', () => {
    const banned = /API|token|模型|密钥|云函数|openid|数据库|云开发/i
    for (const name of comps) {
      for (const ext of ['wxml', 'js']) {
        const src = fs.readFileSync(path.join(dir, name, `${name}.${ext}`), 'utf8')
        // 只检查会显示给用户的中文字符串字面量与模板文字
        const visible = ext === 'wxml'
          ? src.replace(/<[^>]*>/g, ' ')
          : (src.match(/'[^'\n]*[\u4e00-\u9fa5][^'\n]*'/g) || []).join(' ')
        assert.ok(!banned.test(visible), `${name}.${ext} 出现技术用语`)
      }
    }
  })
})

// ---------------------------------------------------------------- 测试工具自检（wx-mock / load）
describe('测试工具', () => {
  const os = require('node:os')
  let tmpDir
  // 在临时目录里生成一个最小页面（Component 构造 + methods 里的页面生命周期 + 引用共享组件）
  function writeDemoPage() {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aura-demo-page-'))
    const base = path.join(tmpDir, 'demo')
    const lib = (n) => JSON.stringify(path.join(L.MP_ROOT, 'lib', n))
    fs.writeFileSync(base + '.json', JSON.stringify({ usingComponents: { 'perfume-card': '/components/perfume-card/perfume-card' } }))
    fs.writeFileSync(base + '.wxml', [
      '<view class="title">{{title}}</view>',
      '<perfume-card wx:for="{{cards}}" wx:key="k" class="card-{{index}}" item="{{item}}" bindtap="onCard" />',
      '<view class="count">{{pages}}</view>',
    ].join('\n'))
    fs.writeFileSync(base + '.js', `
      const store = require(${lib('store.js')})
      const util = require(${lib('util.js')})
      Component({
        data: { title: '', cards: [], pages: 0, owned: 0 },
        methods: {
          onLoad(q) { this.setData({ title: q.title || '香库', cards: [util.cardOf({ k: 'a1', n: '鸢尾', b: 'B', a: ['粉香'] })] }) },
          onShow() { this.off = store.subscribe((s) => this.setData({ owned: s.owned.length })) },
          onHide() { this.off && this.off() },
          onReachBottom() { this.setData({ pages: this.data.pages + 1 }) },
          onPullDownRefresh() { return store.pull().catch(() => {}).then(() => wx.stopPullDownRefresh()) },
          onCard(e) { wx.navigateTo({ url: '/pkg-perfume/pages/perfume/perfume?key=' + e.detail.key }) },
        },
      })`)
    return base
  }

  test('mountPage：生命周期、子组件事件、跳转记录、getCurrentPages', async () => {
    const { store } = setup()
    const base = writeDemoPage()
    try {
      const p = await L.mountPage(base, { query: { title: '测试页' } })
      assert.equal(p.data.title, '测试页')
      assert.equal(L.textOf(p.find('.title')), '测试页')
      assert.equal(getCurrentPages().length, 1)
      assert.equal(getCurrentPages()[0], p.page)
      await p.tap('.card-0 >>> .pcard')
      assert.deepEqual(mock.lastNavigation(), { type: 'navigateTo', url: '/pkg-perfume/pages/perfume/perfume?key=a1' })
      store.setOwned('a1', true)
      await L.settle()
      assert.equal(p.data.owned, 1)
      await p.onHide()
      store.setOwned('a2', true)
      await L.settle()
      assert.equal(p.data.owned, 1, 'onHide 后不再收到更新')
      await p.onReachBottom()
      await p.onReachBottom()
      assert.equal(p.data.pages, 2)
      await p.onPullDownRefresh()
      assert.equal(mock.pullDownStops, 1)
      await p.unmount()
      assert.equal(getCurrentPages().length, 0)
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  test('freshModules：每次都是干净的 store，可覆盖 config', () => {
    let m = setup({ IMAGE_BASE: 'cloud://env.b/images/', FEATURES: { comments: false } })
    assert.equal(m.util.imgUrl('abc'), 'cloud://env.b/images/abc.webp')
    assert.equal(m.config.FEATURES.comments, false)
    assert.equal(m.cloud.isEnabled(), false)
    m.store.setOwned('x', true)
    assert.equal(m.store.isOwned('x'), true)
    m = setup({ cloud: true })
    assert.equal(m.cloud.isEnabled(), true)
    assert.equal(mock.cloudInits[0].env, 'test-env')
    assert.equal(m.store.isOwned('x'), false, '新的 mock 存储 + 新 store')
    assert.equal(m.config.IMAGE_BASE, '', '上一次的 config 覆盖不残留')
    assert.equal(m.config.FEATURES.comments, false, '评论区默认关闭（个人主体不开放 UGC）')
  })

  test('wx-mock：存储、弹窗、操作菜单、剪贴板', async () => {
    setup()
    const wx = mock.wx
    const obj = { a: [1, 2] }
    wx.setStorageSync('k', obj)
    obj.a.push(3)
    assert.deepEqual(wx.getStorageSync('k'), { a: [1, 2] }, '存储做序列化，不共享引用')
    assert.equal(wx.getStorageSync('missing'), '')
    wx.removeStorageSync('k')
    assert.equal(wx.getStorageSync('k'), '')

    let r = await wx.showModal({ title: '确定删除？' })
    assert.equal(r.confirm, true)
    mock.setModalConfirm(false)
    r = await new Promise((resolve) => wx.showModal({ title: '再确认', success: resolve }))
    assert.equal(r.confirm, false)
    assert.equal(mock.modals.length, 2)

    mock.setActionSheetIndex(1)
    r = await wx.showActionSheet({ itemList: ['复制', '删除'] })
    assert.equal(r.tapIndex, 1)
    mock.setActionSheetIndex(null)
    await assert.rejects(wx.showActionSheet({ itemList: ['复制'] }))

    await wx.setClipboardData({ data: 'https://example.com' })
    assert.deepEqual(mock.clipboard, ['https://example.com'])
    wx.showToast({ title: '已复制', icon: 'none' })
    await L.settle()
    assert.equal(mock.lastToast(), '已复制')
  })

  test('wx-mock：云调用转发到后端；断网时以网络错误失败，恢复后 store 自动重试', async () => {
    const { cloud, store } = setup({ cloud: true })
    const seen = []
    mock.setBackend({ call: async (event) => { seen.push(event); return { ok: true, data: { applied: (event.ops || []).length, likeCounts: {} } } } })
    const data = await cloud.call('applyOps', { ops: [] })
    assert.deepEqual(data, { applied: 0, likeCounts: {} })
    assert.equal(seen[0].action, 'applyOps')
    assert.deepEqual(mock.actions(), ['applyOps'])

    mock.setOffline(true)
    await assert.rejects(cloud.call('getState', {}), (err) => err.code === 'network' && err.retryable === true)
    await assert.rejects(cloud.uploadFile('avatars/a.jpg', 'http://tmp/a.jpg'), (err) => err.code === 'network')

    store.setLiked('p1', true)
    await store.flush()
    assert.equal(store.getState().syncState, 'offline')
    assert.equal(store.getState().pendingCount, 1)
    mock.setOffline(false) // 通知 onNetworkStatusChange → store.retryNow()
    await L.settle()
    assert.equal(store.getState().pendingCount, 0)
    assert.equal(store.getState().syncState, 'idle')
    assert.deepEqual(seen[seen.length - 1].ops, [{ type: 'liked', key: 'p1', on: true }])

    mock.setBackend({ call: async () => ({ ok: false, code: 'rate_limited', message: '太快了', retryAfter: 30 }) })
    await assert.rejects(cloud.call('createComment', { key: 'p1', content: 'hi' }), (err) => err.code === 'rate_limited' && err.retryAfter === 30)
  })

  test('launchApp：执行 app.js 的 onLaunch（拉取云端状态）', async () => {
    mock = installWxMock()
    mock.setBackend({ call: async (e) => (e.action === 'getState' ? { ok: true, data: { owned: ['o1'], disliked: [], liked: [], profile: { nickname: '云端名', avatar: '' }, isNew: false } } : { ok: true, data: { applied: 0, likeCounts: {} } }) })
    const { store, app } = L.freshModules({ config: { cloud: true }, app: true })
    assert.equal(getApp(), app)
    await L.settle()
    assert.deepEqual(store.getState().owned, ['o1'])
    assert.equal(store.getState().profile.nickname, '云端名')
  })
})
