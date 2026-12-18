// 我的页（pages/me/me）：昵称头像、计数、同步状态卡片（本机 / 已同步 / 同步中 / 网络不稳 + 重试）、最近浏览、
// 关于（版本、收录数量、隐私承诺、无技术术语）、清除浏览记录、资料弹层、下拉刷新、静态规范
'use strict'
const { test, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { installWxMock } = require('../helpers/wx-mock')
const { createBackend } = require('../helpers/cloud-backend')
const L = require('../helpers/load')

const engine = require('../../miniprogram/lib/engine')
const ROUTE = 'pages/me/me'
const PAGE_DIR = path.join(L.MP_ROOT, 'pages', 'me')
const DETAIL = '/pkg-perfume/pages/perfume/perfume?key='
const JARGON = /\bAPI\b|token|模型|密钥|云函数|openid|数据库|服务器|登录|注册|拍照|识图/i

const K = engine.ITEMS.slice(0, 12).map((x) => x.k)

let mock, m
beforeEach(() => {
  mock = installWxMock({ backend: createBackend() })
  m = L.freshModules({ config: { CLOUD_ENV: '' } })
})

function useCloud() {
  mock = installWxMock({ backend: createBackend() })
  m = L.freshModules({ config: { cloud: true, FEATURES: { comments: true } } })
}

const aboutText = (p) => p.findAll('.about-row').map((n) => n.dom.textContent.replace(/\s+/g, ' ').trim())
const syncText = (p) => p.find('.sync-card').dom.textContent.replace(/\s+/g, ' ').trim()

test('默认昵称显示「香友」，有编辑资料入口', async () => {
  const p = await L.mountPage(ROUTE)
  assert.equal(p.data.nickname, '香友')
  assert.equal(p.data.hasNickname, false)
  assert.ok(p.find('.me-name').dom.textContent.includes('香友'))
  assert.ok(p.find('.edit-btn').dom.textContent.includes('编辑资料'))
  // 头像走 safe-image：没有头像时显示首字占位
  assert.ok(p.find('.me-avatar-img >>> .safe-fallback'))
})

test('已设置昵称：显示昵称；资料变化后实时更新', async () => {
  await m.store.setProfile({ nickname: '晚香玉', avatar: '' })
  const p = await L.mountPage(ROUTE)
  assert.equal(p.data.nickname, '晚香玉')
  assert.ok(p.text().includes('晚香玉'))
  await m.store.setProfile({ nickname: '雪松', avatar: '' })
  await L.settle()
  assert.equal(p.data.nickname, '雪松')
  assert.equal(p.data.rawNickname, '雪松')
})

test('编辑资料：打开资料弹层，保存后关闭并刷新昵称；取消可关闭', async () => {
  const p = await L.mountPage(ROUTE)
  assert.equal(p.find('.profile-sheet >>> .ps-root'), null)
  await p.tap('.edit-btn')
  assert.equal(p.data.sheetShow, true)
  assert.ok(p.find('.profile-sheet >>> .ps-root'))
  // 纯本机模式：弹层提示昵称保存在本机，不出现头像选择
  assert.ok(p.find('.profile-sheet >>> .ps-hint').dom.textContent.includes('保存在这台手机上'))
  assert.equal(p.find('.profile-sheet >>> .ps-avatar-btn'), null)

  await L.fire(p.comp, '.profile-sheet >>> .ps-input', 'input', { value: '琥珀' })
  await p.tap('.profile-sheet >>> .ps-save')
  assert.equal(p.data.sheetShow, false)
  assert.equal(p.data.nickname, '琥珀')
  assert.equal(m.store.getState().profile.nickname, '琥珀')

  await p.tap('.me-head')
  assert.equal(p.data.sheetShow, true)
  await p.tap('.profile-sheet >>> .ps-cancel')
  assert.equal(p.data.sheetShow, false)
})

test('云端模式：头像显示、资料弹层可选头像，提示评论区展示', async () => {
  useCloud()
  await m.store.setProfile({ nickname: '香根草', avatar: 'cloud://test-env.7465-test-env/avatars/a.jpg' })
  const p = await L.mountPage(ROUTE)
  assert.equal(p.data.avatar, 'cloud://test-env.7465-test-env/avatars/a.jpg')
  assert.ok(p.find('.me-avatar-img >>> .safe-img'))
  assert.ok(p.data.profileSub.includes('评论区'))
  await p.tap('.edit-btn')
  assert.ok(p.find('.profile-sheet >>> .ps-avatar-btn'))
  assert.ok(p.find('.profile-sheet >>> .ps-hint').dom.textContent.includes('评论区'))
})

test('计数跟随 store 变化：香水库 / 喜欢 / 不喜欢', async () => {
  const p = await L.mountPage(ROUTE)
  assert.deepEqual([p.data.ownedCount, p.data.likedCount, p.data.dislikedCount], [0, 0, 0])
  m.store.setOwned(K[0], true)
  m.store.setOwned(K[1], true)
  m.store.setLiked(K[2], true)
  m.store.setDisliked(K[3], true)
  await L.settle()
  assert.deepEqual([p.data.ownedCount, p.data.likedCount, p.data.dislikedCount], [2, 1, 1])
  assert.equal(p.find('.stat-owned .stat-num').dom.textContent.trim(), '2')
  assert.equal(p.find('.stat-liked .stat-num').dom.textContent.trim(), '1')
  assert.equal(p.find('.stat-disliked .stat-num').dom.textContent.trim(), '1')
  // 香水库与不喜欢互斥
  m.store.setDisliked(K[0], true)
  await L.settle()
  assert.deepEqual([p.data.ownedCount, p.data.likedCount, p.data.dislikedCount], [1, 1, 2])
})

test('隐藏期间不订阅，回到页面时按最新状态刷新', async () => {
  const p = await L.mountPage(ROUTE)
  await p.onHide()
  m.store.setOwned(K[0], true)
  await L.settle()
  assert.equal(p.data.ownedCount, 0)
  await p.onShow()
  assert.equal(p.data.ownedCount, 1)
  await p.unmount()
  m.store.setOwned(K[1], true) // 卸载后再改不应报错
  await L.settle()
})

test('点「香水库」切到香水库 Tab', async () => {
  const p = await L.mountPage(ROUTE)
  await p.tap('.stat-owned')
  assert.deepEqual(mock.lastNavigation(), { type: 'switchTab', url: '/pages/wardrobe/wardrobe' })
})

test('同步卡片 · 纯本机模式：说明数据保存在本机，没有重试按钮', async () => {
  const p = await L.mountPage(ROUTE)
  assert.equal(p.data.syncMode, 'local')
  const t = syncText(p)
  assert.ok(t.includes('数据保存在本机'))
  assert.ok(t.includes('这台手机'))
  assert.doesNotMatch(t, /云|开通|风险|丢失|失败/)
  assert.equal(p.find('.sync-retry'), null)
})

test('同步卡片 · 云端模式：已同步 + 上次同步时间；改动时显示同步中…', async () => {
  useCloud()
  await m.store.pull()
  const p = await L.mountPage(ROUTE)
  assert.equal(p.data.syncMode, 'idle')
  let t = syncText(p)
  assert.ok(t.includes('已同步'))
  assert.ok(t.includes('上次同步：刚刚'))
  assert.equal(p.find('.sync-retry'), null)

  m.store.setOwned(K[0], true)
  await L.settle()
  assert.equal(p.data.syncMode, 'syncing')
  assert.ok(syncText(p).includes('同步中…'))

  await m.store.flush()
  await L.settle()
  assert.equal(p.data.syncMode, 'idle')
  t = syncText(p)
  assert.ok(t.includes('已同步'))
  assert.ok(mock.actions().includes('applyOps'))
})

test('同步卡片 · 网络不稳：显示待同步数量，立即重试会推送队列', async () => {
  useCloud()
  await m.store.pull()
  const p = await L.mountPage(ROUTE)
  mock.setOffline(true)
  m.store.setOwned(K[0], true)
  m.store.setLiked(K[1], true)
  await m.store.flush()
  await L.settle()
  assert.equal(p.data.syncMode, 'offline')
  assert.ok(syncText(p).includes('网络不稳，有 2 项操作待同步'))
  assert.ok(p.find('.sync-retry'))

  // 仍然断网时重试：保持待同步，提示稍后自动重试
  mock.clearRecords()
  await p.tap('.sync-retry')
  assert.ok(mock.actions().includes('applyOps'))
  assert.equal(p.data.syncMode, 'offline')
  assert.match(mock.lastToast(), /稍后会自动重试/)

  // 网络恢复（不触发联网事件，只靠手动重试）
  mock.setOffline(false, { emit: false })
  mock.clearRecords()
  await p.tap('.sync-retry')
  assert.deepEqual(mock.actions(), ['applyOps'])
  assert.equal(m.store.getState().pendingCount, 0)
  assert.equal(p.data.syncMode, 'idle')
  assert.ok(syncText(p).includes('已同步'))
  assert.equal(p.find('.sync-retry'), null)
  assert.equal(mock.lastToast(), '已同步')
  // 云端确实收到了
  const remote = await mock.backend.call({ action: 'getState' })
  assert.ok(remote.data.owned.includes(K[0]))
  assert.ok(remote.data.liked.includes(K[1]))
})

test('同步卡片 · 拉取失败（没有待同步操作）时重试会重新拉取', async () => {
  useCloud()
  mock.setOffline(true)
  await m.store.pull().catch(() => {})
  const p = await L.mountPage(ROUTE)
  assert.equal(p.data.syncMode, 'offline')
  assert.ok(syncText(p).includes('网络不稳'))
  mock.setOffline(false, { emit: false })
  mock.clearRecords()
  await p.call('onRetry')
  assert.ok(mock.actions().includes('getState'))
  assert.equal(p.data.syncMode, 'idle')
})

test('最近浏览：横向卡片，点卡片进详情', async () => {
  const p = await L.mountPage(ROUTE)
  assert.equal(p.find('.recent-section'), null)
  m.store.addRecent(K[0])
  m.store.addRecent(K[1])
  m.store.addRecent('no-such-perfume')
  await L.settle()
  assert.ok(p.find('.recent-section'))
  assert.equal(p.findAll('.recent-card').length, 2)
  assert.deepEqual(p.data.recent.map((c) => c.k), [K[1], K[0]])
  // setData 只放 cardOf 精简字段
  assert.deepEqual(Object.keys(p.data.recent[0]).sort(), Object.keys(m.util.cardOf(engine.ITEMS[0])).sort())
  await p.tap('.recent-card >>> .pcard')
  assert.deepEqual(mock.lastNavigation(), { type: 'navigateTo', url: DETAIL + K[1] })
})

test('最近浏览最多显示 10 款', async () => {
  for (const k of K) m.store.addRecent(k)
  const p = await L.mountPage(ROUTE)
  assert.equal(p.findAll('.recent-card').length, 10)
})

test('清除浏览记录：先确认；取消不清除；确认后清空，之后新浏览的照常显示', async () => {
  m.store.addRecent(K[0])
  m.store.addRecent(K[1])
  m.store.addRecent(K[2])
  const p = await L.mountPage(ROUTE)
  assert.equal(p.findAll('.recent-card').length, 3)

  mock.setModalConfirm(false)
  await p.tap('.clear-btn')
  assert.equal(mock.modals.length, 1)
  assert.match(mock.modals[0].content, /3 款/)
  assert.equal(p.findAll('.recent-card').length, 3)

  mock.setModalConfirm(true)
  assert.equal(await p.call('onClearRecent'), true)
  assert.equal(mock.lastToast(), '已清除浏览记录')
  assert.equal(p.find('.recent-section'), null)
  assert.equal(p.data.recentCount, 0)
  // 香水库等不受影响
  assert.equal(m.store.getState().owned.length, 0)

  // 清除后再看：新看的、以及重新看过的旧香都显示
  m.store.addRecent(K[5])
  m.store.addRecent(K[1])
  await L.settle()
  assert.deepEqual(p.data.recent.map((c) => c.k), [K[1], K[5]])

  // 重新进入页面（含重启后）同样保持清除
  await p.unmount()
  const p2 = await L.mountPage(ROUTE)
  assert.deepEqual(p2.data.recent.map((c) => c.k), [K[1], K[5]])
})

test('清除浏览记录：没有记录时直接提示，不弹确认', async () => {
  const p = await L.mountPage(ROUTE)
  await p.tap('.clear-btn')
  assert.equal(mock.modals.length, 0)
  assert.equal(mock.lastToast(), '还没有浏览记录')
})

test('清除浏览记录：store 提供 clearRecent 时直接调用它', async () => {
  let called = 0
  m.store.clearRecent = () => { called++ } // 模拟 store 新增的接口
  m.store.addRecent(K[0])
  const p = await L.mountPage(ROUTE)
  await p.call('onClearRecent')
  assert.equal(called, 1)
  assert.equal(mock.storage.has('aura_mp_me_recent_cleared_v1'), false)
})

test('关于：版本 261218V1.0、数据来源、收录数量、隐私承诺（纯本机）', async () => {
  const p = await L.mountPage(ROUTE)
  const rows = aboutText(p)
  assert.equal(rows.length, 4)
  assert.deepEqual(p.data.about.map((r) => r.label), ['数据来源', '收录数量', '版本', '隐私承诺'])
  assert.ok(rows[0].includes('香水时代'))
  assert.ok(rows[1].includes('1,000'))
  assert.ok(rows[1].includes(engine.DATA.total_library.toLocaleString('en-US')))
  assert.ok(rows[2].includes('261218V1.0'))
  assert.ok(rows[3].includes('只保存在这台手机上'))
  assert.ok(rows[3].includes('不出售'))
  for (const r of rows) assert.doesNotMatch(r, JARGON)
})

test('关于：云端模式的隐私承诺列出保存内容；关闭评论时不提评论', async () => {
  useCloud()
  let p = await L.mountPage(ROUTE)
  let privacy = aboutText(p)[3]
  for (const w of ['香水库', '喜欢', '不喜欢', '评论', '昵称头像', '推荐', '不出售']) assert.ok(privacy.includes(w), w)
  assert.ok(!privacy.includes('这台手机'))
  for (const r of aboutText(p)) assert.doesNotMatch(r, JARGON)
  await p.unmount()

  mock = installWxMock({ backend: createBackend() })
  m = L.freshModules({ config: { cloud: true, FEATURES: { comments: false } } })
  p = await L.mountPage(ROUTE)
  privacy = aboutText(p)[3]
  assert.ok(!privacy.includes('评论'))
})

test('整页文案没有技术术语、没有拍照识图相关内容（本机 / 云端 / 断网）', async () => {
  m.store.addRecent(K[0])
  let p = await L.mountPage(ROUTE)
  assert.doesNotMatch(p.text(), JARGON)
  useCloud()
  mock.setOffline(true)
  m.store.setOwned(K[0], true)
  await m.store.flush()
  p = await L.mountPage(ROUTE)
  assert.doesNotMatch(p.text(), JARGON)
})

test('下拉刷新：纯本机直接收起；云端拉取最新；断网提示', async () => {
  let p = await L.mountPage(ROUTE)
  await p.onPullDownRefresh()
  assert.equal(mock.pullDownStops, 1)
  assert.deepEqual(mock.actions(), [])

  useCloud()
  await mock.backend.call({ action: 'applyOps', ops: [{ type: 'owned', key: K[4], on: true }] })
  p = await L.mountPage(ROUTE)
  await p.onPullDownRefresh()
  assert.equal(mock.pullDownStops, 1)
  assert.equal(p.data.ownedCount, 1)

  mock.setOffline(true)
  await p.onPullDownRefresh()
  assert.equal(mock.pullDownStops, 2)
  assert.match(mock.lastToast(), /网络不稳/)
})

test('分享指向首页，标题为中文', async () => {
  const p = await L.mountPage(ROUTE)
  const share = p.onShareAppMessage()
  assert.match(share.title, /[\u4e00-\u9fa5]/)
  assert.equal(share.path, '/pages/home/home')
})

test('静态检查：页面配置、文案与界面规范', () => {
  const json = JSON.parse(fs.readFileSync(path.join(PAGE_DIR, 'me.json'), 'utf8'))
  assert.equal(json.navigationBarTitleText, '我的')
  assert.equal(json.enablePullDownRefresh, true)
  for (const name of ['safe-image', 'perfume-card', 'profile-sheet']) assert.ok(json.usingComponents[name], name)
  for (const [name, p] of Object.entries(json.usingComponents)) {
    assert.ok(p.startsWith('/components/'), `${name} 应使用绝对路径`)
    assert.ok(fs.existsSync(path.join(L.MP_ROOT, p + '.js')), p)
  }
  const wxml = fs.readFileSync(path.join(PAGE_DIR, 'me.wxml'), 'utf8')
  const js = fs.readFileSync(path.join(PAGE_DIR, 'me.js'), 'utf8')
  const wxss = fs.readFileSync(path.join(PAGE_DIR, 'me.wxss'), 'utf8')
  const all = wxml + js
  assert.match(js, /^\s*Component\(/m)
  assert.doesNotMatch(all, /拍照|识图|相机|chooseMedia|chooseImage|vision/i)
  assert.doesNotMatch(all, /\bAPI\b|token|模型|密钥|云函数|openid|数据库|登录|注册/i)
  assert.doesNotMatch(js, /\b(window|document|localStorage|fetch)\b/)
  assert.doesNotMatch(wxml, /<image\b/)
  assert.doesNotMatch(all, /https?:\/\//)
  for (const mm of js.matchAll(/require\(([^)]*)\)/g)) assert.match(mm[1], /^'[^']+'$/, '只用静态 require 路径')
  for (const mm of wxss.matchAll(/font-size:\s*(\d+)rpx/g)) assert.ok(Number(mm[1]) >= 22, `字号 ${mm[1]}rpx 过小`)
  assert.doesNotMatch(wxss, /\d+px\b/)
  assert.doesNotMatch(wxss, /#[0-9a-fA-F]{3,6}\b|rgba?\(/)
  // 可点元素的热区 ≥ 88rpx
  for (const cls of ['edit-btn', 'stat', 'sync-retry', 'clear-btn', 'me-head']) {
    const rule = new RegExp(`\\.${cls}\\s*\\{[^}]*min-height:\\s*(\\d+)rpx`).exec(wxss)
    assert.ok(rule && Number(rule[1]) >= 88, `.${cls} 热区应 ≥ 88rpx`)
  }
  for (const cls of ['edit-btn', 'sync-retry']) {
    const rule = new RegExp(`\\.${cls}\\s*\\{[^}]*min-width:\\s*(\\d+)rpx`).exec(wxss)
    assert.ok(rule && Number(rule[1]) >= 88, `.${cls} 宽度热区应 ≥ 88rpx`)
  }
})

test('「喜欢」计数可点：滚到「我喜欢的」；「不喜欢」计数去香水库页', async () => {
  const p = await L.mountPage(ROUTE)
  await p.tap('.stat-liked')
  assert.match(mock.lastToast(), /喜欢/)
  assert.equal(p.find('.liked-section'), null)
  m.store.setLiked(K[0], true)
  m.store.setLiked(K[1], true)
  await L.settle()
  assert.equal(p.findAll('.liked-card').length, 2)
  await p.tap('.stat-liked')
  assert.equal(mock.scrolls[mock.scrolls.length - 1].selector, '#liked')
  await p.tap('.stat-disliked')
  assert.deepEqual(mock.lastNavigation(), { type: 'switchTab', url: '/pages/wardrobe/wardrobe' })
})

test('关于里有「隐私保护指引」入口（基础库支持时）', async () => {
  let opened = 0
  mock.wx.openPrivacyContract = (o) => { opened++; if (o && o.success) o.success({}) }
  const p = await L.mountPage(ROUTE)
  assert.match(p.find('.privacy-row').dom.textContent, /隐私保护指引/)
  await p.tap('.privacy-row')
  assert.equal(opened, 1)
})

test('纯本机模式下，没有昵称时的提示不提评论区', async () => {
  const p = await L.mountPage(ROUTE)
  assert.doesNotMatch(p.data.profileSub, /香友认识|评论/)
})
