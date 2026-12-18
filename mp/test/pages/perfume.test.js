// 香水详情页（pkg-perfume/pages/perfume/perfume）：档案 / 金字塔 / 相似 / 标记 / 评论（本机与云端）/ 深链 / 复制链接
'use strict'
const { test, describe, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { installWxMock } = require('../helpers/wx-mock')
const { createBackend } = require('../helpers/cloud-backend')
const L = require('../helpers/load')
const engine = require('../../miniprogram/lib/engine')
const { loadDetail } = require('../../miniprogram/pkg-perfume/data/detail.js')

const ROUTE = 'pkg-perfume/pages/perfume/perfume'
const PAGE_DIR = path.join(L.MP_ROOT, 'pkg-perfume', 'pages', 'perfume')
const INTENT_KEY = 'aura_catalog_intent'

// 有金字塔、简介较长的一款
const ITEM = engine.ITEMS.find((x) => {
  const d = loadDetail(x.k)
  return d.t && d.m && d.ba && d.i && d.i.length > 120 && (x.ae || []).length >= 2
})
const KEY = ITEM.k
const DETAIL = loadDetail(KEY)

let mock, m, backend

function setup({ cloud = false, features, offline = false } = {}) {
  backend = createBackend({ openid: 'user-a' })
  mock = installWxMock({ backend })
  // 评论区默认关闭（个人主体）；这里默认打开，测评论功能本身。默认关闭的行为单独测
  const config = { cloud, FEATURES: features || { comments: true } }
  m = L.freshModules({ config })
  if (offline) mock.setOffline(true, { emit: false })
}

const open = (key = KEY) => L.mountPage(ROUTE, { query: { key } })

// 直接在「云端」放一条别人的评论
async function seedComment(content, openid = 'user-b', nickname = '小林') {
  backend.setOpenid(openid)
  await backend.call({ action: 'updateProfile', nickname, avatar: '' })
  const r = await backend.call({ action: 'createComment', key: KEY, content })
  backend.setOpenid('user-a')
  assert.equal(r.ok, true, JSON.stringify(r))
  return r.data.item
}

describe('档案', () => {
  beforeEach(() => setup())

  test('渲染真实香水：名称 / 品牌 · 性别 / 年份 / 评分 / 香调 / 金字塔 / 代表香料 / 相似香水', async () => {
    const p = await open()
    assert.equal(p.data.state, 'ok')
    const text = p.text()
    assert.ok(text.includes(ITEM.n))
    assert.ok(text.includes(ITEM.e))
    assert.ok(text.includes(ITEM.b))
    assert.ok(text.includes(m.util.genderZh(ITEM.g)))
    if (ITEM.y) assert.ok(text.includes(`${ITEM.y} 年`))
    if (ITEM.r) assert.equal(p.find('.drating-num').dom.textContent, String(ITEM.r))
    assert.deepEqual(mock.titles, [ITEM.n])

    // 香调
    assert.equal(p.findAll('.accord-hit').length, ITEM.a.length)
    assert.ok(p.find('.accord-chip.first').dom.textContent.includes(ITEM.a[0]))

    // 金字塔
    const rows = p.findAll('.pyramid-row')
    assert.equal(rows.length, 3)
    assert.match(rows[0].dom.textContent, /前调/)
    assert.match(rows[1].dom.textContent, /中调/)
    assert.match(rows[2].dom.textContent, /后调/)
    const firstTop = DETAIL.t.split(',')[0]
    assert.ok(rows[0].dom.textContent.includes(firstTop))
    assert.ok(text.includes('香调金字塔'))

    // 代表香料
    const sig = engine.signatureNotes(ITEM, 3)
    assert.ok(sig.length > 0)
    assert.ok(p.find('.sig-text').dom.textContent.includes(sig[0]))

    // 相似香水
    const sim = engine.similarPerfumes(ITEM, 6).map((x) => x.k)
    assert.equal(sim.length, 6)
    assert.deepEqual(p.data.similar.map((c) => c.k), sim)
    assert.equal(p.findAll('.sim-card').length, 6)
    // 列表项是精简字段
    assert.deepEqual(Object.keys(p.data.similar[0]).sort(), Object.keys(m.util.cardOf(ITEM)).concat('o').sort())

    // 最近浏览
    assert.equal(m.store.getState().recent[0], KEY)
  })

  test('相似香水点按打开详情；页面栈快满时改用 redirectTo', async () => {
    const p = await open()
    const target = p.data.similar[1].k
    const cards = p.findAll('.sim-card')
    await L.tap(cards[1], '.pcard')
    assert.deepEqual(mock.lastNavigation(), { type: 'navigateTo', url: '/pkg-perfume/pages/perfume/perfume?key=' + target })

    for (let i = 0; i < 9; i++) mock.pages.push({})
    await L.tap(cards[2], '.pcard')
    assert.equal(mock.lastNavigation().type, 'redirectTo')
  })

  test('相似香水卡片显示「已拥有」角标并随香水库变化', async () => {
    const p = await open()
    const k = p.data.similar[0].k
    assert.equal(p.data.similar[0].o, false)
    m.store.setOwned(k, true)
    await L.settle()
    assert.equal(p.data.similar[0].o, true)
  })

  test('简介默认折叠，可展开 / 收起', async () => {
    const p = await open()
    assert.equal(p.data.introLong, true)
    const intro = () => p.find('.intro').dom.textContent
    assert.ok(intro().endsWith('…'))
    assert.ok(intro().length < DETAIL.i.length)
    assert.match(p.find('.intro-toggle').dom.textContent, /展开/)
    await p.tap('.intro-toggle')
    assert.equal(intro(), DETAIL.i.trim())
    assert.match(p.find('.intro-toggle').dom.textContent, /收起/)
    await p.tap('.intro-toggle')
    assert.ok(intro().endsWith('…'))
  })

  test('未知 key：友好空状态，可去香库或返回', async () => {
    const p = await open('no-such-perfume-xyz')
    assert.equal(p.data.state, 'missing')
    assert.match(p.text(), /没有找到这瓶香水/)
    assert.equal(p.find('.dbar'), null)
    assert.equal(mock.calls.length, 0)
    assert.equal(m.store.getState().recent.length, 0)
    await p.tap('.missing-btn')
    assert.deepEqual(mock.lastNavigation(), { type: 'switchTab', url: '/pages/catalog/catalog' })
    await p.tap('.missing-back')
    assert.equal(mock.lastNavigation().type, 'switchTab') // 只有一层页面时回首页
    mock.pages.unshift({})
    await p.tap('.missing-back')
    assert.deepEqual(mock.lastNavigation(), { type: 'navigateBack', delta: 1 })
  })

  test('没有 key 参数也不报错', async () => {
    const p = await L.mountPage(ROUTE, { query: {} })
    assert.equal(p.data.state, 'missing')
  })

  test('点香调：写入香库意图并切到香库 Tab', async () => {
    const p = await open()
    const hits = p.findAll('.accord-hit')
    await L.tap(hits[1])
    assert.deepEqual(mock.storage.get(INTENT_KEY), { a: ITEM.ae[1] })
    assert.ok(engine.ACCORD_LIST.includes(ITEM.ae[1]))
    assert.deepEqual(mock.lastNavigation(), { type: 'switchTab', url: '/pages/catalog/catalog' })
  })

  test('不放购买 / 导购链接（个人主体审核要求），也不写剪贴板', async () => {
    const p = await open()
    assert.equal(DETAIL.p, undefined, '小程序包里的详情数据不带购买链接')
    assert.doesNotMatch(p.text(), /京东|购买|复制/)
    assert.equal(p.find('.dbuy-btn'), null)
    assert.deepEqual(mock.clipboard || [], [])
  })

  test('默认配置下评论区整体隐藏，不请求评论', async () => {
    backend = createBackend({ openid: 'user-a' })
    mock = installWxMock({ backend })
    m = L.freshModules({ config: { cloud: true } })
    const p = await open()
    assert.equal(p.data.commentsOn, false)
    assert.equal(p.find('.comments'), null)
    assert.ok(!mock.actions().includes('listComments'))
  })

  test('分享卡片带香水名与详情路径', async () => {
    const p = await open()
    const share = p.onShareAppMessage()
    assert.ok(share.title.includes(ITEM.n))
    assert.equal(share.path, '/pkg-perfume/pages/perfume/perfume?key=' + encodeURIComponent(KEY))
  })
})

describe('标记：喜欢 / 香水库 / 不喜欢', () => {
  beforeEach(() => setup())

  test('移出香水库前先确认；取消则不移出', async () => {
    m.store.setOwned(KEY, true)
    const p = await open()
    mock.setModalConfirm(false)
    await p.tap('.downed')
    await L.settle()
    assert.ok(m.store.isOwned(KEY))
    assert.match(mock.modals[mock.modals.length - 1].title, /移出香水库/)
    mock.setModalConfirm(true)
    await p.tap('.downed')
    await L.settle()
    assert.equal(m.store.isOwned(KEY), false)
    assert.equal(mock.lastToast(), '已移出香水库')
  })

  test('三个按钮切换 store 与界面，香水库与不喜欢互斥', async () => {
    const p = await open()
    const barText = () => p.find('.dbar').dom.textContent

    // 喜欢
    assert.equal(p.data.liked, false)
    await p.tap('.dlike')
    assert.equal(m.store.isLiked(KEY), true)
    assert.equal(p.data.liked, true)
    assert.ok(p.find('.dlike.on'))
    assert.equal(mock.lastToast(), '已喜欢这瓶香')
    await p.tap('.dlike')
    assert.equal(m.store.isLiked(KEY), false)
    assert.equal(p.find('.dlike.on'), null)

    // 放入香水库
    assert.match(barText(), /放入香水库/)
    await p.tap('.downed')
    assert.equal(m.store.isOwned(KEY), true)
    assert.match(barText(), /已在香水库/)

    // 标记不喜欢：自动移出香水库
    await p.tap('.ddislike')
    assert.equal(m.store.isDisliked(KEY), true)
    assert.equal(m.store.isOwned(KEY), false)
    assert.match(barText(), /已标记不喜欢/)
    assert.match(barText(), /放入香水库/)
    assert.match(p.text(), /香调相近的香也会排得更靠后/)
    assert.ok(p.find('.dislike-note'))

    // 再放入香水库：自动取消不喜欢
    await p.tap('.downed')
    assert.equal(m.store.isOwned(KEY), true)
    assert.equal(m.store.isDisliked(KEY), false)
    assert.equal(p.find('.dislike-note'), null)
    assert.match(barText(), /已在香水库/)
    assert.doesNotMatch(barText(), /已标记不喜欢/)

    // 取消不喜欢的入口
    await p.tap('.ddislike')
    assert.equal(m.store.isDisliked(KEY), true)
    await p.tap('.dislike-undo')
    assert.equal(m.store.isDisliked(KEY), false)
  })

  test('首次标记不喜欢时提示会减少相似香调的推荐', async () => {
    const p = await open()
    await p.tap('.ddislike')
    assert.match(mock.lastToast(), /减少相似香调的推荐/)
  })

  test('其他页面改了状态，回到详情页时界面同步', async () => {
    const p = await open()
    await p.onHide()
    m.store.setOwned(KEY, true)
    await L.settle()
    await p.onShow()
    assert.equal(p.data.owned, true)
    // 订阅中：实时同步
    m.store.setDisliked(KEY, true)
    await L.settle()
    assert.equal(p.data.disliked, true)
    assert.equal(p.data.owned, false)
  })

  test('纯本机模式不显示喜欢数，也不调用云端', async () => {
    const p = await open()
    await p.tap('.dlike')
    assert.equal(p.data.likeText, '喜欢')
    assert.equal(mock.calls.length, 0)
  })
})

describe('评论：纯本机模式', () => {
  beforeEach(() => setup({ cloud: false }))

  test('显示「评论功能即将开放」，没有输入框，不请求评论', async () => {
    const p = await open()
    assert.match(p.text(), /评论功能即将开放/)
    assert.equal(p.find('.composer-input'), null)
    assert.equal(p.find('.comment-list'), null)
    assert.equal(mock.calls.length, 0)
    await p.onPullDownRefresh()
    assert.equal(mock.calls.length, 0)
    assert.equal(mock.pullDownStops, 1)
  })

  test('评论开关关闭时整个评论区隐藏', async () => {
    setup({ cloud: true, features: { comments: false } })
    const p = await open()
    assert.equal(p.find('.comments'), null)
    assert.doesNotMatch(p.text(), /香友评论/)
    assert.ok(!mock.actions().includes('listComments'))
  })
})

describe('评论：云端', () => {
  beforeEach(() => setup({ cloud: true }))

  test('列出评论：头像昵称 / 时间 / 内容 / 点赞数，只有自己的能删', async () => {
    await seedComment('前调很亮，后面变得很温柔')
    await backend.call({ action: 'updateProfile', nickname: '阿青', avatar: '' })
    await backend.call({ action: 'createComment', key: KEY, content: '我自己的评论' })
    const p = await open()
    assert.ok(mock.actions().includes('listComments'))
    const call = mock.calls.find((c) => c.action === 'listComments')
    assert.equal(call.key, KEY)
    assert.equal(call.cursor, undefined, '第一页不带游标')
    assert.equal(call.limit, 20)
    assert.equal(p.findAll('.comment-item').length, 2)
    assert.match(p.text(), /2 条/)
    const items = p.findAll('.comment-item')
    assert.match(items[0].dom.textContent, /我自己的评论/)
    assert.match(items[0].dom.textContent, /刚刚/)
    assert.match(items[0].dom.textContent, /删除/)
    assert.match(items[1].dom.textContent, /小林/)
    assert.doesNotMatch(items[1].dom.textContent, /删除/)
    assert.equal(p.findAll('.comment-del').length, 1)
    assert.equal(p.findAll('.comment-avatar-img').length, 2) // 头像走 safe-image
  })

  test('没有评论时的引导文案；不显示「0 条」', async () => {
    const p = await open()
    assert.match(p.text(), /还没有人评论这瓶香/)
    assert.doesNotMatch(p.text(), /0 条/)
  })

  test('发评论：没有昵称时先弹出昵称设置，保存后自动发布并刷新统计', async () => {
    const p = await open()
    assert.equal(m.store.getState().profile.nickname, '')
    await L.fire(p.comp, '.composer-input', 'input', { value: '  木质调很干净，适合通勤  ' })
    assert.equal(p.data.canPost, true)
    assert.match(p.find('.composer-count').dom.textContent, /\/300/)
    await p.tap('.composer-btn')
    assert.equal(p.data.showProfile, true)
    assert.ok(!mock.actions().includes('createComment'))
    assert.match(p.find('.profile-sheet >>> .ps-hint').dom.textContent, /发评论前，先给自己取个昵称/)

    // 在弹层里填昵称并保存
    await L.fire(p.comp, '.profile-sheet >>> .ps-input', 'input', { value: '木木' })
    mock.clearRecords()
    await p.tap('.profile-sheet >>> .ps-save')
    await L.settle()
    assert.equal(m.store.getState().profile.nickname, '木木')
    assert.equal(p.data.showProfile, false)
    const acts = mock.actions()
    assert.ok(acts.indexOf('updateProfile') < acts.indexOf('createComment'))
    const created = mock.calls.find((c) => c.action === 'createComment')
    assert.equal(created.content, '木质调很干净，适合通勤')
    assert.ok(acts.lastIndexOf('perfumeStats') > acts.indexOf('createComment'))

    assert.equal(p.data.draft, '')
    assert.equal(p.findAll('.comment-item').length, 1)
    assert.match(p.find('.comment-item').dom.textContent, /木木/)
    assert.match(p.text(), /1 条/)
    assert.equal(mock.lastToast(), '评论发布成功')
  })

  test('关闭昵称弹层则不发布，草稿保留', async () => {
    const p = await open()
    await L.fire(p.comp, '.composer-input', 'input', { value: '先存着' })
    await p.tap('.composer-btn')
    await p.tap('.profile-sheet >>> .ps-cancel')
    assert.equal(p.data.showProfile, false)
    assert.ok(!mock.actions().includes('createComment'))
    assert.equal(p.data.draft, '先存着')
  })

  test('已有昵称直接发布；显示身份并可修改', async () => {
    await m.store.setProfile({ nickname: '阿青', avatar: '' })
    const p = await open()
    assert.match(p.text(), /以「阿青」的身份发表/)
    await L.fire(p.comp, '.composer-input', 'input', { value: '很好闻' })
    await p.tap('.composer-btn')
    assert.equal(p.data.showProfile, false)
    assert.equal(p.findAll('.comment-item').length, 1)
    await p.tap('.composer-edit')
    assert.equal(p.data.showProfile, true)
    assert.equal(p.data.profileHint, '')
  })

  test('少于 2 个字不发', async () => {
    await m.store.setProfile({ nickname: '阿青', avatar: '' })
    const p = await open()
    await L.fire(p.comp, '.composer-input', 'input', { value: '好' })
    await p.tap('.composer-btn')
    assert.ok(!mock.actions().includes('createComment'))
    assert.match(mock.lastToast(), /至少写 2 个字/)
  })

  test('发得太快：提示稍后再试，草稿保留', async () => {
    await m.store.setProfile({ nickname: '阿青', avatar: '' })
    const p = await open()
    for (let i = 0; i < 5; i++) {
      await L.fire(p.comp, '.composer-input', 'input', { value: '第 ' + i + ' 条评论' })
      await p.tap('.composer-btn')
    }
    assert.equal(p.findAll('.comment-item').length, 5)
    await L.fire(p.comp, '.composer-input', 'input', { value: '第六条评论' })
    await p.tap('.composer-btn')
    // 直接用服务端给的「多久后再试」
    assert.match(mock.lastToast(), /发得太快啦，请 \d+ 秒后再试/)
    assert.equal(p.data.draft, '第六条评论')
    assert.match(p.find('.composer-error').dom.textContent, /发得太快/)
    assert.equal(p.findAll('.comment-item').length, 5)
    assert.equal(p.data.posting, false)
  })

  test('内容未通过审核：提示修改', async () => {
    await m.store.setProfile({ nickname: '阿青', avatar: '' })
    const p = await open()
    backend.setSecCheck('risky')
    await L.fire(p.comp, '.composer-input', 'input', { value: '不太合适的内容' })
    await p.tap('.composer-btn')
    assert.equal(mock.lastToast(), '内容未通过审核，请修改后再发')
    assert.equal(p.data.draft, '不太合适的内容')
  })

  test('断网：评论没发出去，内容保留；恢复后再发成功', async () => {
    await m.store.setProfile({ nickname: '阿青', avatar: '' })
    const p = await open()
    await L.fire(p.comp, '.composer-input', 'input', { value: '断网时写的评论' })
    mock.setOffline(true, { emit: false })
    await p.tap('.composer-btn')
    assert.equal(mock.lastToast(), '网络不稳，评论没发出去，内容已保留')
    assert.equal(p.data.draft, '断网时写的评论')
    assert.equal(p.find('.composer-input').dom.getAttribute('value') || p.data.draft, '断网时写的评论')
    assert.equal(p.findAll('.comment-item').length, 0)
    mock.setOffline(false, { emit: false })
    await p.tap('.composer-btn')
    assert.equal(p.findAll('.comment-item').length, 1)
    assert.equal(p.data.draft, '')
  })

  test('点赞评论：本机立即生效，同步后计数一致；再点取消', async () => {
    const c = await seedComment('很适合秋天')
    const p = await open()
    const likeText = () => p.find('.comment-like-text').dom.textContent
    assert.equal(likeText(), '赞')
    await p.tap('.comment-like')
    assert.equal(m.store.isCommentLiked(c.id), true)
    assert.equal(likeText(), '1')
    assert.ok(p.find('.comment-like.on'))
    await m.store.flush()
    await L.settle()
    assert.equal(backend.data.comments[c.id].likes, 1)
    assert.equal(likeText(), '1') // 同步完成后不回跳
    await p.tap('.comment-like')
    assert.equal(likeText(), '赞')
    await m.store.flush()
    await L.settle()
    assert.equal(backend.data.comments[c.id].likes, 0)
    assert.equal(likeText(), '赞')
  })

  test('服务端记着我点过赞、本机没有记录时，也能取消', async () => {
    const c = await seedComment('很适合秋天')
    await backend.call({ action: 'applyOps', ops: [{ type: 'commentLiked', key: c.id, on: true }] })
    const p = await open()
    assert.equal(p.data.comments[0].liked, true)
    assert.equal(m.store.isCommentLiked(c.id), false)
    await p.tap('.comment-like')
    assert.equal(p.data.comments[0].liked, false)
    assert.equal(p.data.comments[0].likeText, '赞')
    await m.store.flush()
    assert.equal(backend.data.comments[c.id].likes, 0)
  })

  test('还没同步上去的评论点赞，刷新列表后仍然叠加', async () => {
    const c = await seedComment('很适合秋天')
    mock.setOffline(true, { emit: false })
    m.store.setCommentLiked(c.id, true)
    await m.store.flush()
    mock.setOffline(false, { emit: false })
    const p = await open()
    assert.equal(p.data.comments[0].liked, true)
    assert.equal(p.data.comments[0].likeText, '1')
  })

  test('删除自己的评论：先确认；取消则不删', async () => {
    await m.store.setProfile({ nickname: '阿青', avatar: '' })
    await seedComment('别人的评论')
    const p = await open()
    await L.fire(p.comp, '.composer-input', 'input', { value: '要删除的评论' })
    await p.tap('.composer-btn')
    assert.equal(p.findAll('.comment-item').length, 2)

    mock.setModalConfirm(false)
    await p.tap('.comment-del')
    assert.equal(mock.modals.length, 1)
    assert.match(mock.modals[0].content, /删除/)
    assert.ok(!mock.actions().includes('deleteComment'))
    assert.equal(p.findAll('.comment-item').length, 2)

    mock.setModalConfirm(true)
    await p.tap('.comment-del')
    assert.ok(mock.actions().includes('deleteComment'))
    assert.equal(p.findAll('.comment-item').length, 1)
    assert.doesNotMatch(p.text(), /要删除的评论/)
    assert.match(p.text(), /1 条/)
    assert.equal(mock.lastToast(), '评论已删除')
  })

  test('分页：查看更早的评论（游标翻页，去重）', async () => {
    // 直接写库，避开限频
    const now = Date.now()
    for (let i = 0; i < 25; i++) { // 每条换一个用户发，避开限频
      backend.setOpenid('u' + i)
      const r = await backend.call({ action: 'createComment', key: KEY, content: '评论 ' + i })
      assert.equal(r.ok, true)
      backend.data.comments[r.data.item.id].createdAt = now - (25 - i) * 60000
    }
    backend.setOpenid('user-a')
    const p = await open()
    assert.equal(p.findAll('.comment-item').length, 20)
    assert.equal(p.data.commentsHasMore, true)
    assert.match(p.find('.more-comments').dom.textContent, /查看更早的评论（还有 5 条）/)
    await p.tap('.more-comments')
    const call = mock.calls.filter((c) => c.action === 'listComments').pop()
    assert.ok(call.cursor && call.cursor.t > 0 && call.cursor.id, '带上一页最后一条的游标')
    assert.equal(p.findAll('.comment-item').length, 25)
    assert.equal(p.data.commentsHasMore, false)
    assert.equal(p.find('.more-comments'), null)
    assert.equal(new Set(p.data.comments.map((x) => x.id)).size, 25)
  })

  test('喜欢数 = 服务端计数 + 本机未同步的喜欢', async () => {
    backend.setOpenid('user-b')
    await backend.call({ action: 'applyOps', ops: [{ type: 'liked', key: KEY, on: true }] })
    backend.setOpenid('user-a')
    const p = await open()
    assert.equal(p.data.likeText, '喜欢 1')
    await p.tap('.dlike')
    assert.equal(p.data.likeText, '喜欢 2')
    await m.store.flush()
    await L.settle()
    assert.equal(p.data.likeText, '喜欢 2')
    await p.tap('.dlike')
    assert.equal(p.data.likeText, '喜欢 1')
    await m.store.flush()
    await L.settle()
    assert.equal(p.data.likeText, '喜欢 1')
  })

  test('打开页面时还有没同步上去的喜欢：计数叠加', async () => {
    backend.setOpenid('user-b')
    await backend.call({ action: 'applyOps', ops: [{ type: 'liked', key: KEY, on: true }] })
    backend.setOpenid('user-a')
    mock.setOffline(true, { emit: false })
    m.store.setLiked(KEY, true)
    await m.store.flush()
    mock.setOffline(false, { emit: false })
    const p = await open()
    assert.equal(p.data.liked, true)
    assert.equal(p.data.likeText, '喜欢 2')
  })

  test('统计与评论加载失败不影响页面，提供重试', async () => {
    mock.setOffline(true, { emit: false })
    const p = await open()
    assert.equal(p.data.state, 'ok')
    assert.ok(p.text().includes(ITEM.n))
    assert.ok(p.find('.stats-retry'))
    assert.match(p.text(), /评论没加载出来/)
    assert.ok(p.find('.comments-retry'))
    // 标记照常可用
    await p.tap('.downed')
    assert.equal(m.store.isOwned(KEY), true)

    await seedComment('网络恢复后能看到')
    mock.setOffline(false, { emit: false })
    await p.tap('.comments-retry')
    assert.equal(p.findAll('.comment-item').length, 1)
    await p.tap('.stats-retry')
    assert.equal(p.find('.stats-retry'), null)
  })

  test('翻页失败时按钮变成重试', async () => {
    const now = Date.now()
    for (let i = 0; i < 21; i++) {
      backend.setOpenid('u' + i)
      const r = await backend.call({ action: 'createComment', key: KEY, content: '评论 ' + i })
      backend.data.comments[r.data.item.id].createdAt = now - (30 - i) * 60000
    }
    backend.setOpenid('user-a')
    const p = await open()
    mock.setOffline(true, { emit: false })
    await p.tap('.more-comments')
    assert.match(p.find('.more-comments').dom.textContent, /加载失败，点击重试/)
    assert.equal(p.findAll('.comment-item').length, 20)
    mock.setOffline(false, { emit: false })
    await p.tap('.more-comments')
    assert.equal(p.findAll('.comment-item').length, 21)
  })

  test('下拉刷新重新拉统计与评论并收起', async () => {
    const p = await open()
    await seedComment('新来的评论')
    mock.clearRecords()
    await p.onPullDownRefresh()
    assert.ok(mock.actions().includes('perfumeStats'))
    assert.ok(mock.actions().includes('listComments'))
    assert.equal(mock.pullDownStops, 1)
    assert.equal(p.findAll('.comment-item').length, 1)
  })
})

describe('页面文件规范', () => {
  test('json 声明组件（绝对路径）与下拉刷新', () => {
    const json = JSON.parse(fs.readFileSync(path.join(PAGE_DIR, 'perfume.json'), 'utf8'))
    assert.equal(json.enablePullDownRefresh, true)
    for (const [name, p] of Object.entries(json.usingComponents)) {
      assert.ok(p.startsWith('/components/'), name)
      assert.ok(fs.existsSync(path.join(L.MP_ROOT, p + '.js')), p)
    }
    assert.ok(json.usingComponents['safe-image'])
    assert.ok(json.usingComponents['perfume-card'])
    assert.ok(json.usingComponents['profile-sheet'])
  })

  test('wxss：字号不小于 22rpx、只用 rpx、颜色只用变量', () => {
    const css = fs.readFileSync(path.join(PAGE_DIR, 'perfume.wxss'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    for (const mm of css.matchAll(/font-size:\s*(\d+)rpx/g)) assert.ok(Number(mm[1]) >= 22, mm[0])
    assert.doesNotMatch(css, /\d+px/)
    assert.doesNotMatch(css, /#[0-9a-fA-F]{3,6}\b/)
  })

  test('wxml / js 不出现开发术语、外链与拍照入口', () => {
    const wxml = fs.readFileSync(path.join(PAGE_DIR, 'perfume.wxml'), 'utf8')
    const js = fs.readFileSync(path.join(PAGE_DIR, 'perfume.js'), 'utf8')
    const visible = wxml.replace(/<!--[\s\S]*?-->/g, '') + js.replace(/\/\/.*$/gm, '').match(/'[^']*'|`[^`]*`/g).join(' ')
    assert.doesNotMatch(visible, /API|token|模型|密钥|云函数|openid|数据库/i)
    assert.doesNotMatch(wxml, /<navigator|<web-view|<image /)
    assert.doesNotMatch(visible, /拍照|识图|相机/)
  })
})
