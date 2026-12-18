// 云函数 aura 的单元测试：用内存版 wx-server-sdk 跑真实的 cloudfunctions/aura/index.js。
// 运行：node --test test/cloud.test.js
'use strict'

const test = require('node:test')
const { describe, it, beforeEach } = test
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const { createBackend } = require('./helpers/cloud-backend')

const A = 'oA-user-aaaaaaaaaaaaaaaaaaaaa'
const B = 'oB-user-bbbbbbbbbbbbbbbbbbbbb'
const KEY = 'chanel-no-5'
const KEY2 = 'dior-sauvage'
const JARGON = /API|token|openid|云函数|数据库|模型|密钥|collection|server/i
const HAS_ZH = /[\u4e00-\u9fa5]/

let be
beforeEach(() => {
  be = createBackend({ openid: A })
})

async function ok(event) {
  const res = await be.call(event)
  assert.equal(res.ok, true, `expected ok for ${JSON.stringify(event)}, got ${JSON.stringify(res)}`)
  return res.data
}

async function err(event, code) {
  const res = await be.call(event)
  assert.equal(res.ok, false, `expected failure for ${JSON.stringify(event)}, got ${JSON.stringify(res)}`)
  assert.equal(res.code, code, `code for ${JSON.stringify(event)}: ${JSON.stringify(res)}`)
  assert.equal(typeof res.message, 'string')
  assert.match(res.message, HAS_ZH, 'message must be Chinese')
  assert.doesNotMatch(res.message, JARGON, 'message must not contain jargon')
  return res
}

const ops = (...list) => ({ action: 'applyOps', ops: list.map(([type, key, on]) => ({ type, key, on })) })
const stat = (key) => (be.data.perfume_stats || {})[key]
const commentsOf = () => Object.values(be.data.comments || {})

// 直接往集合里塞评论（绕过限频，用于分页测试）
function seedComments(key, n, { openid = B, start = Date.now() - 10 * 60 * 1000, step = 1000 } = {}) {
  be.data.comments = be.data.comments || {}
  const ids = []
  for (let i = 0; i < n; i++) {
    const id = `${key.replace(/[^a-z0-9]/g, '')}${String(i).padStart(4, '0')}`
    be.data.comments[id] = {
      _id: id, perfumeKey: key, openid, nickname: `香友${i}`, avatar: '', content: `第 ${i} 条`, likes: 0,
      createdAt: start + i * step,
    }
    ids.push(id)
  }
  return ids // 按时间升序
}

// 把某个用户已有评论的时间整体往前挪
function ageComments(openid, ms) {
  for (const c of commentsOf()) if (c.openid === openid) c.createdAt -= ms
}

describe('部署配置', () => {
  it('config.json 声明了 msgSecCheck 权限', () => {
    const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, '../cloudfunctions/aura/config.json'), 'utf8'))
    assert.deepEqual(cfg.permissions.openapi, ['security.msgSecCheck'])
  })
  it('package.json 依赖 wx-server-sdk', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../cloudfunctions/aura/package.json'), 'utf8'))
    assert.match(pkg.dependencies['wx-server-sdk'], /^[~^]?\d+\.\d+\.\d+$/)
    assert.equal(pkg.main, 'index.js')
  })
  it('cloud.init 使用 DYNAMIC_CURRENT_ENV', async () => {
    await ok({ action: 'getState' })
    assert.equal(be.initConfig.env, be.sdk.DYNAMIC_CURRENT_ENV)
  })
})

describe('通用', () => {
  it('未知 action / 缺少 action', async () => {
    await err({ action: 'dropDatabase' }, 'unknown_action')
    await err({}, 'unknown_action')
    await err({ action: 'constructor' }, 'unknown_action')
    await err({ action: '__proto__' }, 'unknown_action')
  })
  it('拿不到微信身份时拒绝', async () => {
    be.setOpenid('')
    await err({ action: 'getState' }, 'invalid')
    be.setOpenid(undefined)
    await err({ action: 'applyOps', ops: [] }, 'invalid')
    assert.equal(be.data.users, undefined, '不应写入任何数据')
  })
  it('event 里伪造的身份字段被忽略', async () => {
    await ok({ action: 'applyOps', ops: [{ type: 'liked', key: KEY, on: true }], openid: B, userInfo: { openId: B } })
    assert.ok(be.data.users[A])
    assert.equal(be.data.users[B], undefined)
  })
  it('意外异常返回 server_error 并记录日志', async (t) => {
    const errors = []
    t.mock.method(console, 'error', (...args) => { errors.push(args) })
    const db = be.sdk.database()
    t.mock.method(db, 'collection', () => { throw new Error('boom') })
    const res = await err({ action: 'getState' }, 'server_error')
    assert.equal(res.message, '服务开小差了，请稍后再试')
    assert.ok(errors.length >= 1)
  })
  it('集合首次使用时自动创建，之后不再重复创建', async () => {
    assert.deepEqual(Object.keys(be.data), [])
    await ok({ action: 'getState' })
    assert.deepEqual(be.createCollectionCalls, ['users'])
    assert.ok(be.data.users[A])
    await ok({ action: 'getState' })
    assert.deepEqual(be.createCollectionCalls, ['users'])
    await ok(ops(['liked', KEY, true], ['owned', KEY, true]))
    await ok({ action: 'createComment', key: KEY, content: '好闻' })
    await ok({ action: 'listComments', key: KEY })
    for (const name of ['users', 'marks', 'perfume_stats', 'comments', 'comment_likes']) {
      assert.ok(be.data[name], `${name} 应被创建`)
    }
    const before = be.createCollectionCalls.length
    await ok(ops(['liked', KEY2, true]))
    await ok({ action: 'listComments', key: KEY })
    assert.equal(be.createCollectionCalls.length, before)
  })
  it('只读接口在集合不存在时也能正常返回', async () => {
    const s = await ok({ action: 'perfumeStats', key: KEY })
    assert.deepEqual(s, { likes: 0, owned: 0, comments: 0, mine: { liked: false, owned: false, disliked: false } })
    const l = await ok({ action: 'listComments', key: KEY })
    assert.deepEqual(l.items, [])
    assert.equal(l.total, 0)
    assert.equal(l.hasMore, false)
  })
})

describe('getState', () => {
  it('新用户 isNew=true，之后为 false', async () => {
    const first = await ok({ action: 'getState' })
    assert.deepEqual(first, { owned: [], disliked: [], liked: [], profile: { nickname: '', avatar: '' }, isNew: true })
    const second = await ok({ action: 'getState' })
    assert.equal(second.isNew, false)
    const u = be.data.users[A]
    assert.equal(typeof u.createdAt, 'number')
    assert.equal(typeof u.updatedAt, 'number')
  })
  it('反映 applyOps 与 updateProfile 的结果', async () => {
    await ok(ops(['owned', KEY, true], ['disliked', KEY2, true], ['liked', KEY, true]))
    await ok({ action: 'updateProfile', nickname: '小香', avatar: 'cloud://env.bucket/avatars/a.png' })
    const s = await ok({ action: 'getState' })
    assert.deepEqual(s.owned, [KEY])
    assert.deepEqual(s.disliked, [KEY2])
    assert.deepEqual(s.liked, [KEY])
    assert.deepEqual(s.profile, { nickname: '小香', avatar: 'cloud://env.bucket/avatars/a.png' })
    assert.equal(s.isNew, false)
  })
})

describe('applyOps', () => {
  it('参数校验', async () => {
    await err({ action: 'applyOps' }, 'invalid')
    await err({ action: 'applyOps', ops: 'x' }, 'invalid')
    await err({ action: 'applyOps', ops: { type: 'liked' } }, 'invalid')
    const many = Array.from({ length: 51 }, (_, i) => ({ type: 'liked', key: `p-${i}`, on: true }))
    await err({ action: 'applyOps', ops: many }, 'invalid')
    const fifty = many.slice(0, 50)
    const r = await ok({ action: 'applyOps', ops: fifty })
    assert.equal(r.applied, 50)
    assert.equal(Object.keys(r.likeCounts).length, 50)
  })
  it('空数组合法', async () => {
    assert.deepEqual(await ok({ action: 'applyOps', ops: [] }), { applied: 0, likeCounts: {} })
  })
  it('格式不对的单条被跳过，不影响其他条', async () => {
    const r = await ok({
      action: 'applyOps',
      ops: [
        null, 'x', { type: 'hacked', key: KEY, on: true }, { type: 'liked', key: 'Bad Key', on: true },
        { type: 'liked', key: 'a'.repeat(81), on: true }, { type: 'liked', key: KEY, on: 'yes' },
        { type: 'liked', key: { $gt: '' }, on: true }, { type: 'commentLiked', key: 'bad id!', on: true },
        { type: 'liked', key: KEY, on: true },
      ],
    })
    assert.equal(r.applied, 1)
    assert.deepEqual(r.likeCounts, { [KEY]: 1 })
    assert.deepEqual(be.data.users[A].liked, [KEY])
  })
  it('喜欢：幂等，重复同一操作不重复计数', async () => {
    let r = await ok(ops(['liked', KEY, true]))
    assert.deepEqual(r, { applied: 1, likeCounts: { [KEY]: 1 } })
    r = await ok(ops(['liked', KEY, true]))
    assert.deepEqual(r.likeCounts, { [KEY]: 1 })
    assert.equal(stat(KEY).likes, 1)
    assert.deepEqual(be.data.users[A].liked, [KEY])
    assert.ok(be.data.marks[`like:${KEY}:${A}`])
  })
  it('喜欢：开 / 关 / 开 计数正确，关两次不为负', async () => {
    await ok(ops(['liked', KEY, true]))
    let r = await ok(ops(['liked', KEY, false]))
    assert.deepEqual(r.likeCounts, { [KEY]: 0 })
    assert.equal(be.data.marks[`like:${KEY}:${A}`], undefined)
    r = await ok(ops(['liked', KEY, false]))
    assert.deepEqual(r.likeCounts, { [KEY]: 0 })
    assert.equal(stat(KEY).likes, 0)
    r = await ok(ops(['liked', KEY, true]))
    assert.deepEqual(r.likeCounts, { [KEY]: 1 })
  })
  it('从未喜欢过就取消：计数保持 0，不建统计记录也不为负', async () => {
    const r = await ok(ops(['liked', KEY, false], ['owned', KEY, false]))
    assert.deepEqual(r.likeCounts, { [KEY]: 0 })
    const s = stat(KEY)
    if (s) { assert.equal(s.likes, 0); assert.equal(s.owned, 0) }
  })
  it('计数被外部改成 0 后再取消也不会变负', async () => {
    await ok(ops(['liked', KEY, true]))
    be.data.perfume_stats[KEY].likes = 0
    await ok(ops(['liked', KEY, false]))
    assert.equal(stat(KEY).likes, 0)
  })
  it('同一批里同一对象多次出现，以最后一次为准', async () => {
    const r = await ok(ops(['liked', KEY, true], ['liked', KEY, false], ['liked', KEY, true]))
    assert.equal(r.applied, 1)
    assert.equal(stat(KEY).likes, 1)
  })
  it('两个用户：计数叠加，状态互不影响', async () => {
    await ok(ops(['liked', KEY, true], ['owned', KEY, true]))
    be.setOpenid(B)
    let r = await ok(ops(['liked', KEY, true]))
    assert.deepEqual(r.likeCounts, { [KEY]: 2 })
    let s = await ok({ action: 'perfumeStats', key: KEY })
    assert.equal(s.likes, 2)
    assert.equal(s.owned, 1)
    assert.deepEqual(s.mine, { liked: true, owned: false, disliked: false })
    r = await ok(ops(['liked', KEY, false]))
    assert.deepEqual(r.likeCounts, { [KEY]: 1 })
    be.setOpenid(A)
    s = await ok({ action: 'perfumeStats', key: KEY })
    assert.equal(s.likes, 1)
    assert.deepEqual(s.mine, { liked: true, owned: true, disliked: false })
  })
  it('香水库：幂等计数 + 与不喜欢互斥', async () => {
    await ok(ops(['owned', KEY, true]))
    await ok(ops(['owned', KEY, true]))
    assert.equal(stat(KEY).owned, 1)
    // 标记不喜欢 → 自动移出香水库，拥有数 -1
    await ok(ops(['disliked', KEY, true]))
    let s = await ok({ action: 'getState' })
    assert.deepEqual(s.owned, [])
    assert.deepEqual(s.disliked, [KEY])
    assert.equal(stat(KEY).owned, 0)
    assert.equal(be.data.marks[`owned:${KEY}:${A}`], undefined)
    // 再加入香水库 → 自动取消不喜欢
    await ok(ops(['owned', KEY, true]))
    s = await ok({ action: 'getState' })
    assert.deepEqual(s.owned, [KEY])
    assert.deepEqual(s.disliked, [])
    assert.equal(stat(KEY).owned, 1)
    // store 实际发送的组合：owned on + disliked off
    await ok(ops(['owned', KEY2, true], ['disliked', KEY2, false]))
    assert.equal(stat(KEY2).owned, 1)
    // 取消
    await ok(ops(['owned', KEY, false]))
    assert.equal(stat(KEY).owned, 0)
    await ok(ops(['owned', KEY, false]))
    assert.equal(stat(KEY).owned, 0)
  })
  it('不喜欢没有公开计数，也不进 marks', async () => {
    await ok(ops(['disliked', KEY, true]))
    await ok(ops(['disliked', KEY, true]))
    assert.deepEqual(be.data.users[A].disliked, [KEY])
    assert.equal(Object.keys(be.data.marks || {}).filter((id) => id.includes(KEY) && !id.startsWith('owned:')).length, 0)
    await ok(ops(['disliked', KEY, false]))
    assert.deepEqual(be.data.users[A].disliked, [])
  })
  it('用户文档与标记不一致时以目标状态自愈', async () => {
    await ok(ops(['liked', KEY, true]))
    // 模拟上次写到一半：用户文档里有，但标记丢了
    delete be.data.marks[`like:${KEY}:${A}`]
    be.data.perfume_stats[KEY].likes = 0
    await ok(ops(['liked', KEY, true]))
    assert.equal(stat(KEY).likes, 1)
    assert.deepEqual(be.data.users[A].liked, [KEY])
  })
  it('likeCounts 只包含本批涉及「喜欢」的香水', async () => {
    const r = await ok(ops(['liked', KEY, true], ['owned', KEY2, true], ['disliked', 'x-1', true]))
    assert.deepEqual(r, { applied: 3, likeCounts: { [KEY]: 1 } })
  })
  it('评论点赞：幂等、开关开、两个用户、不为负', async () => {
    const { item } = await ok({ action: 'createComment', key: KEY, content: '不错' })
    const id = item.id
    const likes = () => be.data.comments[id].likes
    await ok(ops(['commentLiked', id, true]))
    await ok(ops(['commentLiked', id, true]))
    assert.equal(likes(), 1)
    assert.ok(be.data.comment_likes[`${id}:${A}`])
    await ok(ops(['commentLiked', id, false]))
    await ok(ops(['commentLiked', id, false]))
    assert.equal(likes(), 0)
    await ok(ops(['commentLiked', id, true]))
    be.setOpenid(B)
    const r = await ok(ops(['commentLiked', id, true]))
    assert.equal(r.applied, 1)
    assert.deepEqual(r.likeCounts, {})
    assert.equal(likes(), 2)
    be.data.comments[id].likes = 0
    await ok(ops(['commentLiked', id, false]))
    assert.equal(likes(), 0)
  })
  it('给不存在的评论点赞：不留孤儿记录', async () => {
    const r = await ok(ops(['commentLiked', 'ghost123', true]))
    assert.equal(r.applied, 1)
    assert.equal((be.data.comment_likes || {})[`ghost123:${A}`], undefined)
    assert.equal((be.data.comments || {}).ghost123, undefined)
  })
})

describe('perfumeStats', () => {
  it('参数校验', async () => {
    await err({ action: 'perfumeStats' }, 'invalid')
    await err({ action: 'perfumeStats', key: 'Upper-Case' }, 'invalid')
    await err({ action: 'perfumeStats', key: 'a/b' }, 'invalid')
    await err({ action: 'perfumeStats', key: 'x'.repeat(81) }, 'invalid')
    await err({ action: 'perfumeStats', key: 123 }, 'invalid')
  })
  it('汇总喜欢 / 拥有 / 评论与我的状态', async () => {
    await ok(ops(['liked', KEY, true], ['disliked', KEY, true]))
    await ok({ action: 'createComment', key: KEY, content: '第一条' })
    const s = await ok({ action: 'perfumeStats', key: KEY })
    assert.deepEqual(s, { likes: 1, owned: 0, comments: 1, mine: { liked: true, owned: false, disliked: true } })
  })
  it('统计记录被手动改成负数时对外显示 0', async () => {
    await ok(ops(['liked', KEY, true]))
    be.data.perfume_stats[KEY].likes = -3
    const s = await ok({ action: 'perfumeStats', key: KEY })
    assert.equal(s.likes, 0)
  })
})

describe('createComment', () => {
  it('参数校验', async () => {
    await err({ action: 'createComment', content: '好' }, 'invalid')
    await err({ action: 'createComment', key: 'BAD', content: '好' }, 'invalid')
    await err({ action: 'createComment', key: KEY }, 'invalid')
    await err({ action: 'createComment', key: KEY, content: '' }, 'invalid')
    await err({ action: 'createComment', key: KEY, content: '   \n\t ' }, 'invalid')
    await err({ action: 'createComment', key: KEY, content: 12345 }, 'invalid')
    await err({ action: 'createComment', key: KEY, content: { a: 1 } }, 'invalid')
    await err({ action: 'createComment', key: KEY, content: '长'.repeat(301) }, 'too_long')
    assert.equal(commentsOf().length, 0)
    assert.equal(be.secCheckCalls.length, 0, '校验失败不应调用内容安全')
  })
  it('1 字与 300 字（按字符计，emoji 算 1 个）都可以发', async () => {
    await ok({ action: 'createComment', key: KEY, content: '好' })
    await ok({ action: 'createComment', key: KEY, content: '🌸'.repeat(300) })
    await err({ action: 'createComment', key: KEY, content: '🌸'.repeat(301) }, 'too_long')
  })
  it('返回单条评论结构，写入集合并累加评论数', async () => {
    await ok({ action: 'updateProfile', nickname: '雪松', avatar: 'cloud://e.b/a.png' })
    const { item } = await ok({ action: 'createComment', key: KEY, content: '  木质调很温柔\r\n\n\n\n尾调好闻  ' })
    assert.deepEqual(Object.keys(item).sort(), ['avatar', 'content', 'createdAt', 'id', 'isMine', 'likedByMe', 'likes', 'nickname'])
    assert.equal(item.content, '木质调很温柔\n\n尾调好闻')
    assert.equal(item.nickname, '雪松')
    assert.equal(item.avatar, 'cloud://e.b/a.png')
    assert.equal(item.likes, 0)
    assert.equal(item.likedByMe, false)
    assert.equal(item.isMine, true)
    assert.equal(typeof item.createdAt, 'number')
    assert.match(item.id, /^[A-Za-z0-9_-]{1,64}$/)
    const row = be.data.comments[item.id]
    assert.equal(row.perfumeKey, KEY)
    assert.equal(row.openid, A)
    assert.equal(stat(KEY).comments, 1)
    assert.equal(JSON.stringify(item).includes(A), false)
  })
  it('没设置昵称时显示默认昵称', async () => {
    const { item } = await ok({ action: 'createComment', key: KEY, content: '好' })
    assert.equal(item.nickname, '香友')
  })
  it('内容安全：参数为 v2 + scene=2 + 当前用户', async () => {
    await ok({ action: 'createComment', key: KEY, content: '好闻' })
    assert.deepEqual(be.secCheckCalls, [{ openid: A, scene: 2, version: 2, content: '好闻' }])
  })
  it('内容安全：risky 拒绝且不落库', async () => {
    be.setSecCheck('risky')
    await err({ action: 'createComment', key: KEY, content: '违规内容' }, 'content_risky')
    assert.equal(commentsOf().length, 0)
    assert.equal(stat(KEY), undefined)
  })
  it('内容安全：review（需人工复核）按不通过处理，只有 pass 才放行', async () => {
    be.setSecCheck('review')
    await err({ action: 'createComment', key: KEY, content: '边缘内容' }, 'content_risky')
    assert.equal(commentsOf().length, 0)
  })
  it('requestId 幂等：超时后用同一个 requestId 重试，只有一条评论、计数只加一次', async () => {
    const rid = 'abcdefghij0123456789'
    const first = (await ok({ action: 'createComment', key: KEY, content: '只发一次', requestId: rid })).item
    assert.equal(first.id, rid)
    const again = (await ok({ action: 'createComment', key: KEY, content: '只发一次', requestId: rid })).item
    assert.equal(again.id, first.id)
    assert.equal(commentsOf().length, 1)
    assert.equal((await ok({ action: 'perfumeStats', key: KEY })).comments, 1)
    // 别人拿同一个 requestId 不能冒领
    be.setOpenid(B)
    await err({ action: 'createComment', key: KEY, content: '冒领', requestId: rid }, 'invalid')
    be.setOpenid(A)
    // 格式不对的 requestId 忽略（照常发出，自动 _id）
    const loose = (await ok({ action: 'createComment', key: KEY, content: '格式不对的 id', requestId: 'x/../y' })).item
    assert.notEqual(loose.id, 'x/../y')
    assert.equal(commentsOf().length, 2)
  })
  it('内容安全：接口异常 → sec_check_unavailable，宁可发不出去', async (t) => {
    t.mock.method(console, 'error', () => {})
    be.setSecCheck('throw')
    await err({ action: 'createComment', key: KEY, content: '正常内容' }, 'sec_check_unavailable')
    be.setSecCheck(() => ({ errCode: 61010, errMsg: 'user in blacklist' }))
    await err({ action: 'createComment', key: KEY, content: '正常内容' }, 'sec_check_unavailable')
    be.setSecCheck(() => ({ errCode: 0, errMsg: 'ok' }))
    await err({ action: 'createComment', key: KEY, content: '正常内容' }, 'sec_check_unavailable')
    assert.equal(commentsOf().length, 0)
  })
  it('内容安全：可以按内容决定', async () => {
    be.setSecCheck((p) => (p.content.includes('坏') ? 'risky' : 'pass'))
    await err({ action: 'createComment', key: KEY, content: '坏东西' }, 'content_risky')
    await ok({ action: 'createComment', key: KEY, content: '好东西' })
  })
})

describe('限频', () => {
  it('60 秒内最多 5 条，第 6 条 rate_limited 并带 retryAfter', async () => {
    for (let i = 0; i < 5; i++) await ok({ action: 'createComment', key: KEY, content: `第${i}条` })
    const res = await err({ action: 'createComment', key: KEY2, content: '第6条' }, 'rate_limited')
    assert.ok(Number.isInteger(res.retryAfter))
    assert.ok(res.retryAfter >= 55 && res.retryAfter <= 60, `retryAfter=${res.retryAfter}`)
    assert.match(res.message, /\d+ 秒/)
    assert.equal(commentsOf().length, 5)
    assert.equal(be.secCheckCalls.length, 5, '被限频时不再消耗内容安全额度')
    // 另一个用户不受影响
    be.setOpenid(B)
    await ok({ action: 'createComment', key: KEY, content: 'B 的评论' })
    be.setOpenid(A)
    // 时间过去 61 秒后可以继续
    ageComments(A, 61 * 1000)
    await ok({ action: 'createComment', key: KEY, content: '又能发了' })
  })
  it('retryAfter 取决于窗口内第 5 新的那条', async () => {
    for (let i = 0; i < 5; i++) await ok({ action: 'createComment', key: KEY, content: `第${i}条` })
    // 最老的一条已经 50 秒前
    const mine = commentsOf().filter((c) => c.openid === A).sort((a, b) => a.createdAt - b.createdAt)
    mine[0].createdAt = Date.now() - 50 * 1000
    const res = await err({ action: 'createComment', key: KEY, content: 'x' }, 'rate_limited')
    assert.ok(res.retryAfter >= 9 && res.retryAfter <= 11, `retryAfter=${res.retryAfter}`)
  })
  it('24 小时内最多 50 条', async () => {
    const now = Date.now()
    be.data.comments = {}
    for (let i = 0; i < 50; i++) {
      // 均匀分布在过去 20 小时里，最老的一条 20 小时前
      be.data.comments[`old${i}`] = {
        _id: `old${i}`, perfumeKey: KEY, openid: A, nickname: '', avatar: '', content: 'x', likes: 0,
        createdAt: now - (20 * 3600 * 1000) + i * 60 * 1000,
      }
    }
    const res = await err({ action: 'createComment', key: KEY, content: '第51条' }, 'rate_limited')
    // 最老的一条在 4 小时后过期
    assert.ok(res.retryAfter > 4 * 3600 - 30 && res.retryAfter <= 4 * 3600, `retryAfter=${res.retryAfter}`)
    assert.match(res.message, /小时/)
    // 超过 24 小时的不算
    be.data.comments.old0.createdAt = now - 25 * 3600 * 1000
    await ok({ action: 'createComment', key: KEY, content: '第51条' })
  })
})

describe('listComments', () => {
  it('参数校验', async () => {
    await err({ action: 'listComments' }, 'invalid')
    await err({ action: 'listComments', key: '../x' }, 'invalid')
  })
  // 按游标一页页往下翻，返回每页结果
  async function pages(key, limit, max = 20) {
    const out = []
    let cursor
    for (let n = 0; n < max; n++) {
      const r = await ok(Object.assign({ action: 'listComments', key, limit }, cursor ? { cursor } : {}))
      out.push(r)
      if (!r.hasMore) break
      cursor = r.nextCursor
    }
    return out
  }
  it('倒序 + 游标翻页，limit 默认 20、最大 50', async () => {
    seedComments(KEY, 60)
    seedComments(KEY2, 3) // 不同香水互不影响
    let r = await ok({ action: 'listComments', key: KEY })
    assert.equal(r.limit, 20)
    assert.equal(r.items.length, 20)
    assert.equal(r.items[0].content, '第 59 条')
    assert.equal(r.items[19].content, '第 40 条')
    assert.equal(r.hasMore, true)
    assert.equal(r.nextCursor.id, r.items[19].id)
    assert.equal(r.nextCursor.t, r.items[19].createdAt)
    r = await ok({ action: 'listComments', key: KEY, limit: 500 })
    assert.equal(r.limit, 50)
    assert.equal(r.items.length, 50)
    r = await ok({ action: 'listComments', key: KEY, limit: 0 })
    assert.equal(r.limit, 1)
    const all = await pages(KEY, 20)
    assert.equal(all.length, 3)
    assert.equal(all[2].items[19].content, '第 0 条')
    assert.equal(all[2].hasMore, false)
    assert.equal(all[2].nextCursor, null)
  })
  it('游标参数非法 → invalid', async () => {
    await err({ action: 'listComments', key: KEY, cursor: { t: 'x', id: 'abc' } }, 'invalid')
    await err({ action: 'listComments', key: KEY, cursor: { t: 1, id: '../x' } }, 'invalid')
  })
  it('total 是这支香水的评论总数，hasMore 在恰好整页时为 false', async () => {
    seedComments(KEY, 40)
    const all = await pages(KEY, 20)
    assert.equal(all.length, 2)
    assert.equal(all[1].total, 40)
    assert.equal(all[1].items.length, 20)
    assert.equal(all[1].hasMore, false)
  })
  it('游标：翻页期间有新评论或删除，后面的页不错位、不重复', async () => {
    seedComments(KEY, 30)
    const p1 = await ok({ action: 'listComments', key: KEY, limit: 10 })
    assert.equal(p1.items[0].content, '第 29 条')
    await new Promise((r) => setTimeout(r, 5))
    // 期间有人发了两条新评论
    await ok({ action: 'createComment', key: KEY, content: '新评论1' })
    be.setOpenid('oC-third-user')
    await ok({ action: 'createComment', key: KEY, content: '新评论2' })
    be.setOpenid(A)
    const p2 = await ok({ action: 'listComments', key: KEY, limit: 10, cursor: p1.nextCursor })
    assert.equal(p2.items[0].content, '第 19 条')
    assert.equal(p2.items[9].content, '第 10 条')
    const seen = new Set(p1.items.map((i) => i.id))
    assert.ok(p2.items.every((i) => !seen.has(i.id)), '翻页不重复')
    assert.equal(p2.total, 32, 'total 反映最新总数')
    const p3 = await ok({ action: 'listComments', key: KEY, limit: 10, cursor: p2.nextCursor })
    assert.equal(p3.items.length, 10)
    assert.equal(p3.items[9].content, '第 0 条')
    assert.equal(p3.hasMore, false)
    // 新的第一页能看到新评论
    const fresh = await ok({ action: 'listComments', key: KEY, limit: 10 })
    assert.deepEqual(fresh.items.slice(0, 2).map((i) => i.content).sort(), ['新评论1', '新评论2'])
  })
  it('同一毫秒的评论排序稳定、翻页不重复不遗漏', async () => {
    seedComments(KEY, 25, { step: 0 })
    const all = (await pages(KEY, 10)).flatMap((r) => r.items.map((i) => i.id))
    assert.equal(all.length, 25)
    assert.equal(new Set(all).size, 25)
  })
  it('likedByMe / isMine 因人而异，且不泄露任何 openid', async () => {
    const a1 = (await ok({ action: 'createComment', key: KEY, content: 'A 的评论' })).item
    be.setOpenid(B)
    const b1 = (await ok({ action: 'createComment', key: KEY, content: 'B 的评论' })).item
    await ok(ops(['commentLiked', a1.id, true]))
    be.setOpenid(A)
    await ok(ops(['commentLiked', a1.id, true], ['commentLiked', b1.id, true]))

    const asA = await ok({ action: 'listComments', key: KEY })
    const byId = (r) => Object.fromEntries(r.items.map((i) => [i.id, i]))
    let m = byId(asA)
    assert.equal(m[a1.id].isMine, true)
    assert.equal(m[b1.id].isMine, false)
    assert.equal(m[a1.id].likedByMe, true)
    assert.equal(m[b1.id].likedByMe, true)
    assert.equal(m[a1.id].likes, 2)
    assert.equal(m[b1.id].likes, 1)

    be.setOpenid(B)
    const asB = await ok({ action: 'listComments', key: KEY })
    m = byId(asB)
    assert.equal(m[a1.id].isMine, false)
    assert.equal(m[b1.id].isMine, true)
    assert.equal(m[a1.id].likedByMe, true)
    assert.equal(m[b1.id].likedByMe, false)

    be.setOpenid('oC-third-user')
    const asC = await ok({ action: 'listComments', key: KEY })
    assert.ok(asC.items.every((i) => !i.isMine && !i.likedByMe))

    for (const r of [asA, asB, asC]) {
      const text = JSON.stringify(r)
      assert.equal(text.includes(A), false)
      assert.equal(text.includes(B), false)
      assert.equal(text.includes('openid'), false)
      for (const it of r.items) {
        assert.deepEqual(Object.keys(it).sort(), ['avatar', 'content', 'createdAt', 'id', 'isMine', 'likedByMe', 'likes', 'nickname'])
      }
    }
  })
})

describe('deleteComment', () => {
  it('参数校验与不存在', async () => {
    await err({ action: 'deleteComment' }, 'invalid')
    await err({ action: 'deleteComment', id: 'bad id!' }, 'invalid')
    await err({ action: 'deleteComment', id: 'nope123' }, 'not_found')
  })
  it('只能删自己的；删除后评论数 -1、点赞记录清理、再删为 not_found', async () => {
    const { item } = await ok({ action: 'createComment', key: KEY, content: '要删的' })
    await ok(ops(['commentLiked', item.id, true]))
    be.setOpenid(B)
    await ok(ops(['commentLiked', item.id, true]))
    await err({ action: 'deleteComment', id: item.id }, 'forbidden')
    assert.ok(be.data.comments[item.id])
    be.setOpenid(A)
    assert.deepEqual(await ok({ action: 'deleteComment', id: item.id }), { deleted: true })
    assert.equal(be.data.comments[item.id], undefined)
    assert.equal(stat(KEY).comments, 0)
    assert.equal(Object.values(be.data.comment_likes).filter((l) => l.commentId === item.id).length, 0)
    await err({ action: 'deleteComment', id: item.id }, 'not_found')
    assert.equal(stat(KEY).comments, 0)
    // 删除后取消点赞不会出错也不会变负
    be.setOpenid(B)
    await ok(ops(['commentLiked', item.id, false]))
    const s = await ok({ action: 'perfumeStats', key: KEY })
    assert.equal(s.comments, 0)
  })
})

describe('updateProfile', () => {
  it('参数校验', async () => {
    await err({ action: 'updateProfile', nickname: '一'.repeat(21), avatar: '' }, 'invalid')
    await err({ action: 'updateProfile', nickname: 123, avatar: '' }, 'invalid')
    await err({ action: 'updateProfile', nickname: '好', avatar: 'https://evil.example.com/a.png' }, 'invalid')
    await err({ action: 'updateProfile', nickname: '好', avatar: 'cloud://x y' }, 'invalid')
    await err({ action: 'updateProfile', nickname: '好', avatar: 'cloud://' + 'a'.repeat(600) }, 'invalid')
    await err({ action: 'updateProfile', nickname: '好', avatar: { url: 'cloud://a' } }, 'invalid')
    assert.equal(be.secCheckCalls.length, 0)
  })
  it('保存昵称与头像，昵称过内容安全（scene=1）', async () => {
    const r = await ok({ action: 'updateProfile', nickname: '  晚香玉  ', avatar: 'cloud://env.b/avatars/x.jpg' })
    assert.deepEqual(r, { nickname: '晚香玉', avatar: 'cloud://env.b/avatars/x.jpg' })
    assert.deepEqual(be.secCheckCalls, [{ openid: A, scene: 1, version: 2, content: '晚香玉' }])
    assert.equal(be.data.users[A].nickname, '晚香玉')
    // 昵称没变只换头像：不再审核
    await ok({ action: 'updateProfile', nickname: '晚香玉', avatar: '' })
    assert.equal(be.secCheckCalls.length, 1)
    assert.equal(be.data.users[A].avatar, '')
    // 清空昵称：不需要审核
    await ok({ action: 'updateProfile', nickname: '', avatar: '' })
    assert.equal(be.secCheckCalls.length, 1)
    // 20 个字可以
    await ok({ action: 'updateProfile', nickname: '一'.repeat(20), avatar: '' })
  })
  it('昵称 risky / 审核异常时不保存', async (t) => {
    t.mock.method(console, 'error', () => {})
    await ok({ action: 'updateProfile', nickname: '原名', avatar: '' })
    be.setSecCheck('risky')
    await err({ action: 'updateProfile', nickname: '坏名字', avatar: '' }, 'content_risky')
    be.setSecCheck('throw')
    await err({ action: 'updateProfile', nickname: '新名字', avatar: '' }, 'sec_check_unavailable')
    assert.equal(be.data.users[A].nickname, '原名')
  })
  it('之后发的评论带上新昵称，旧评论保留当时的昵称', async () => {
    await ok({ action: 'updateProfile', nickname: '旧名', avatar: '' })
    const old = (await ok({ action: 'createComment', key: KEY, content: '一' })).item
    await ok({ action: 'updateProfile', nickname: '新名', avatar: '' })
    const neu = (await ok({ action: 'createComment', key: KEY, content: '二' })).item
    const r = await ok({ action: 'listComments', key: KEY })
    const m = Object.fromEntries(r.items.map((i) => [i.id, i.nickname]))
    assert.equal(m[old.id], '旧名')
    assert.equal(m[neu.id], '新名')
  })
})

describe('backend 辅助', () => {
  it('reset 清空数据并恢复初始设置', async () => {
    await ok(ops(['liked', KEY, true]))
    be.setOpenid(B)
    be.setSecCheck('risky')
    be.reset()
    assert.deepEqual(Object.keys(be.data), [])
    const s = await ok({ action: 'getState' })
    assert.equal(s.isNew, true)
    assert.ok(be.data.users[A])
    await ok({ action: 'createComment', key: KEY, content: '好' })
  })
  it('多个 backend 互不干扰', async () => {
    const other = createBackend({ openid: B })
    await Promise.all([
      be.call({ action: 'applyOps', ops: [{ type: 'liked', key: KEY, on: true }] }),
      other.call({ action: 'applyOps', ops: [{ type: 'owned', key: KEY2, on: true }] }),
    ])
    assert.deepEqual(Object.keys(be.data.users), [A])
    assert.deepEqual(Object.keys(other.data.users), [B])
    assert.equal(other.data.perfume_stats[KEY2].owned, 1)
    assert.equal((be.data.perfume_stats[KEY2] || { owned: 0 }).owned, 0)
  })
  it('入参与返回值都经过 JSON 序列化', async () => {
    const r = await be.call({ action: 'applyOps', ops: [{ type: 'liked', key: KEY, on: true, extra: undefined }] })
    assert.equal(r.ok, true)
    assert.equal(Object.getPrototypeOf(r), Object.prototype)
  })
})

describe('并发', () => {
  it('同一用户两台设备同时点喜欢：只计一次', async () => {
    const results = await Promise.all([
      be.call(ops(['liked', KEY, true])),
      be.call(ops(['liked', KEY, true])),
      be.call(ops(['liked', KEY, true])),
    ])
    assert.ok(results.every((r) => r.ok))
    assert.equal(stat(KEY).likes, 1)
    assert.deepEqual(be.data.users[A].liked, [KEY])
  })
  it('多个用户同时点喜欢同一支：计数准确', async () => {
    // 每次 call 在发起时就确定身份（与真实云函数每次调用各自的上下文一致）
    const calls = []
    for (let i = 0; i < 6; i++) {
      be.setOpenid(`oU-${i}`)
      calls.push(be.call(ops(['liked', KEY, true])))
    }
    const results = await Promise.all(calls)
    assert.ok(results.every((r) => r.ok), JSON.stringify(results))
    assert.equal(stat(KEY).likes, 6)
    assert.equal(Object.keys(be.data.users).length, 6)
  })
})
