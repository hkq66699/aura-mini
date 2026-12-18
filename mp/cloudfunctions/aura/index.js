// AURA 小程序唯一的云函数：按 event.action 分发（接口约定见 mp/ARCHITECTURE.md「云函数 aura」）。
//
//   getState       读取当前用户的香水库 / 不喜欢 / 喜欢 + 昵称头像
//   applyOps       批量同步本机标记（幂等，可重放）：owned / disliked / liked / commentLiked
//   perfumeStats   单支香水的喜欢数 / 拥有数 / 评论数 + 我对它的状态
//   listComments   评论分页（createdAt + _id 倒序，游标翻页：翻页期间有新评论也不会错位或重复）
//   createComment  发评论（内容安全 + 限频；带 requestId 时幂等，超时重试不会发出两条）
//   deleteComment  删除自己的评论
//   updateProfile  修改昵称 / 头像（昵称过内容安全）
//
// 约定：
//   · 用户身份只认 cloud.getWXContext().OPENID，从不信任 event 里的任何身份字段，也从不把 openid 返回给前端。
//   · 成功 { ok:true, data }；失败 { ok:false, code, message, retryAfter? }，message 是可直接展示给用户的中文。
//   · 计数（喜欢 / 拥有 / 评论 / 评论点赞）只在「真正新增 / 删除」一条记录时变化：
//     标记用固定 _id（add 撞 _id 即说明已存在），取消用 doc.remove 的 removed 数判断；减一时带 >0 条件，计数永不为负。
//   · 集合首次使用时自动创建（报「集合不存在」时 createCollection 一次再重试）。
const cloud = require('wx-server-sdk')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const _ = db.command

// ---------------------------------------------------------------- 常量
const KEY_RE = /^[a-z0-9-]{1,80}$/ // 香水 key
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/ // 评论 id
const MAX_OPS = 50
const MAX_LIST = 2000 // 单个用户香水库 / 不喜欢 / 喜欢的上限（香库总共约 1,000 支，正常用户碰不到）
const COMMENT_MAX = 300
const NICKNAME_MAX = 20
const AVATAR_MAX = 512
const PAGE_DEFAULT_LIMIT = 20
const PAGE_MAX_LIMIT = 50
const REQUEST_ID_RE = /^[A-Za-z0-9]{16,40}$/ // createComment 的幂等 id（客户端随机生成，直接用作评论 _id）
const MINUTE = 60 * 1000
const DAY = 24 * 60 * MINUTE
// 每人评论：60 秒内最多 5 条、24 小时内最多 50 条
const RATE_RULES = [
  { windowMs: MINUTE, limit: 5 },
  { windowMs: DAY, limit: 50 },
]
const DEFAULT_NICKNAME = '香友'
const LIST_FIELDS = ['owned', 'disliked', 'liked']
const OP_TYPES = ['owned', 'disliked', 'liked', 'commentLiked']
const MARK_TYPE = { owned: 'owned', liked: 'like' } // marks._id = `${type}:${key}:${openid}`
const STAT_FIELD = { owned: 'owned', like: 'likes' }

const C = {
  users: 'users',
  marks: 'marks',
  stats: 'perfume_stats',
  comments: 'comments',
  commentLikes: 'comment_likes',
}

// ---------------------------------------------------------------- 错误
class BizError extends Error {
  constructor(code, message, extra) {
    super(message)
    this.code = code
    this.extra = extra || null
  }
}

const invalid = (message) => new BizError('invalid', message || '参数不正确，请刷新后再试')

function fail(code, message, extra) {
  const out = { ok: false, code, message }
  if (extra && extra.retryAfter != null) out.retryAfter = extra.retryAfter
  return out
}

function errText(e) {
  if (!e) return ''
  if (typeof e === 'string') return e
  return String(e.errMsg || e.message || '')
}

function isCollectionMissing(e) {
  if (!e) return false
  if (e.errCode === -502005 || e.errCode === '-502005') return true
  return /collection not exist|Db or Table not exist|-502005/i.test(errText(e))
}

function isDocMissing(e) {
  if (!e || isCollectionMissing(e)) return false
  return /does not exist|document not exist|not found/i.test(errText(e))
}

function isDuplicate(e) {
  if (!e) return false
  return /duplicate key|E11000|DuplicateWrite|dup key/i.test(errText(e))
}

// ---------------------------------------------------------------- 数据库小工具
// 集合不存在时自动创建一次再重试（并发下另一个调用可能已经建好，createCollection 失败直接忽略）
async function withColl(name, fn) {
  try {
    return await fn(db.collection(name))
  } catch (e) {
    if (!isCollectionMissing(e)) throw e
    try {
      await db.createCollection(name)
    } catch (ce) { /* 已存在 / 并发创建：直接重试 */ }
    return fn(db.collection(name))
  }
}

// 读单条，不存在返回 null
function getDoc(name, id) {
  return withColl(name, (c) => c.doc(id).get().then(
    (res) => (res && res.data) || null,
    (e) => { if (isDocMissing(e)) return null; throw e },
  ))
}

// 新增固定 _id 的记录；已存在返回 false
async function insertOnce(name, id, data) {
  try {
    await withColl(name, (c) => c.add({ data: Object.assign({ _id: id }, data) }))
    return true
  } catch (e) {
    if (isDuplicate(e)) return false
    throw e
  }
}

// 删除单条；真正删掉返回 true
async function removeOnce(name, id) {
  const res = await withColl(name, (c) => c.doc(id).remove())
  return !!(res && res.stats && res.stats.removed > 0)
}

// 计数 +1；返回是否命中（记录不存在时为 false）
async function incField(name, id, field) {
  const res = await withColl(name, (c) => c.doc(id).update({ data: { [field]: _.inc(1) } }))
  return !!(res && res.stats && res.stats.updated > 0)
}

// 计数 -1，只在当前值 > 0 时减，保证永不为负
function decField(name, id, field) {
  return withColl(name, (c) => c.where({ _id: id, [field]: _.gt(0) }).update({ data: { [field]: _.inc(-1) } }))
}

// 香水统计 +1：统计记录不存在时先建
async function bumpStat(key, field) {
  if (await incField(C.stats, key, field)) return
  const init = { likes: 0, owned: 0, comments: 0 }
  init[field] = 1
  const created = await insertOnce(C.stats, key, init)
  if (!created) await incField(C.stats, key, field) // 并发下被别人先建了
}

const nn = (v) => {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
}
const strList = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [])

// 按并发上限依次执行任务
async function runLimited(tasks, limit) {
  let i = 0
  const workers = []
  for (let w = 0; w < Math.min(limit, tasks.length); w++) {
    workers.push((async () => {
      while (i < tasks.length) {
        const t = tasks[i++]
        await t()
      }
    })())
  }
  await Promise.all(workers)
}

// ---------------------------------------------------------------- 用户
async function ensureUser(openid, now) {
  const found = await getDoc(C.users, openid)
  if (found) return { user: found, isNew: false }
  const fresh = { nickname: '', avatar: '', owned: [], disliked: [], liked: [], createdAt: now, updatedAt: now }
  const created = await insertOnce(C.users, openid, fresh)
  if (created) return { user: Object.assign({ _id: openid }, fresh), isNew: true }
  const again = await getDoc(C.users, openid)
  return { user: again || Object.assign({ _id: openid }, fresh), isNew: false }
}

// ---------------------------------------------------------------- 文本
function charLen(s) {
  return Array.from(s).length
}

// 评论：去掉控制字符（保留换行），统一换行，最多连续两个空行，去首尾空白
function cleanContent(s) {
  return String(s)
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F\u200B-\u200F\u2028\u2029\uFEFF]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

// 昵称：单行，去控制字符与首尾空白
function cleanNickname(s) {
  return String(s)
    .replace(/[\u0000-\u001F\u007F\u200B-\u200F\u2028\u2029\uFEFF]/g, '')
    .trim()
}

function humanizeSeconds(sec) {
  if (sec <= 60) return `${sec} 秒`
  if (sec <= 3600) return `${Math.ceil(sec / 60)} 分钟`
  return `${Math.ceil(sec / 3600)} 小时`
}

// ---------------------------------------------------------------- 内容安全
async function secCheck(openid, scene, content) {
  const unavailable = () => new BizError('sec_check_unavailable', '内容审核暂时繁忙，请稍后再试')
  let res
  try {
    res = await cloud.openapi.security.msgSecCheck({ openid, scene, version: 2, content })
  } catch (e) {
    console.error('[aura] msgSecCheck failed', e)
    throw unavailable()
  }
  const errCode = res ? (res.errCode != null ? res.errCode : res.errcode) : -1
  const suggest = res && res.result && res.result.suggest
  if (Number(errCode) !== 0 || !suggest) {
    console.error('[aura] msgSecCheck unexpected result', JSON.stringify(res))
    throw unavailable()
  }
  // 只有 pass 才放行：review（需人工复核）对个人主体小程序同样按不通过处理
  if (suggest !== 'pass') {
    throw new BizError('content_risky', scene === 1
      ? '这个昵称可能不太合适，换一个试试吧'
      : '内容可能包含不当信息，请修改后再发')
  }
}

// ---------------------------------------------------------------- 评论
function commentView(row, openid, likedSet) {
  return {
    id: String(row._id),
    nickname: row.nickname || DEFAULT_NICKNAME,
    avatar: row.avatar || '',
    content: row.content || '',
    createdAt: Number(row.createdAt) || 0,
    likes: nn(row.likes),
    likedByMe: !!(likedSet && likedSet.has(String(row._id))),
    isMine: row.openid === openid,
  }
}

async function checkRate(openid, now) {
  const longest = Math.max.apply(null, RATE_RULES.map((r) => r.windowMs))
  const maxLimit = Math.max.apply(null, RATE_RULES.map((r) => r.limit))
  const res = await withColl(C.comments, (c) => c
    .where({ openid, createdAt: _.gt(now - longest) })
    .orderBy('createdAt', 'desc')
    .limit(maxLimit)
    .field({ createdAt: true })
    .get())
  const times = ((res && res.data) || []).map((r) => Number(r.createdAt) || 0).sort((a, b) => b - a)
  let retryAfter = 0
  for (const rule of RATE_RULES) {
    const inWindow = times.filter((t) => t > now - rule.windowMs)
    if (inWindow.length >= rule.limit) {
      // 窗口内第 limit 新的那条过期后，数量才会回到上限以下
      const pivot = inWindow[rule.limit - 1]
      retryAfter = Math.max(retryAfter, Math.max(1, Math.ceil((pivot + rule.windowMs - now) / 1000)))
    }
  }
  if (retryAfter > 0) {
    throw new BizError('rate_limited', `发得太快啦，请 ${humanizeSeconds(retryAfter)}后再试`, { retryAfter })
  }
}

function parsePerfumeKey(v) {
  const key = typeof v === 'string' ? v : ''
  if (!KEY_RE.test(key)) throw invalid('找不到这支香水，请刷新后再试')
  return key
}

function intIn(v, def, min, max) {
  const n = Math.floor(Number(v))
  if (!Number.isFinite(n)) return def
  return Math.min(max, Math.max(min, n))
}

// ---------------------------------------------------------------- actions
async function getState(openid, ev, now) {
  const { user, isNew } = await ensureUser(openid, now)
  return {
    owned: strList(user.owned),
    disliked: strList(user.disliked),
    liked: strList(user.liked),
    profile: { nickname: user.nickname || '', avatar: user.avatar || '' },
    isNew,
  }
}

async function setMark(markType, key, openid, on, now) {
  const id = `${markType}:${key}:${openid}`
  const changed = on
    ? await insertOnce(C.marks, id, { type: markType, key, openid, createdAt: now })
    : await removeOnce(C.marks, id)
  if (!changed) return
  const field = STAT_FIELD[markType]
  if (on) await bumpStat(key, field)
  else await decField(C.stats, key, field)
}

async function setCommentLike(id, openid, on, now) {
  const likeId = `${id}:${openid}`
  if (on) {
    const added = await insertOnce(C.commentLikes, likeId, { commentId: id, openid, createdAt: now })
    if (!added) return
    const hit = await incField(C.comments, id, 'likes')
    if (!hit) await removeOnce(C.commentLikes, likeId) // 评论已删除：不留孤儿点赞
  } else {
    const removed = await removeOnce(C.commentLikes, likeId)
    if (removed) await decField(C.comments, id, 'likes')
  }
}

async function applyOps(openid, ev, now) {
  const ops = ev.ops
  if (!Array.isArray(ops) || ops.length > MAX_OPS) throw invalid('同步的内容不正确，请稍后再试')

  // 校验 + 去重（同一对象只保留最后一次的目标状态）；格式不对的单条直接跳过，不影响其他条
  const last = new Map()
  for (const op of ops) {
    if (!op || typeof op !== 'object') continue
    const type = op.type
    if (OP_TYPES.indexOf(type) < 0) continue
    const key = typeof op.key === 'string' ? op.key : ''
    if (!(type === 'commentLiked' ? ID_RE : KEY_RE).test(key)) continue
    if (typeof op.on !== 'boolean') continue
    const k = `${type}|${key}`
    last.delete(k)
    last.set(k, { type, key, on: op.on })
  }
  const valid = Array.from(last.values())
  const perfumeOps = valid.filter((o) => o.type !== 'commentLiked')
  const commentOps = valid.filter((o) => o.type === 'commentLiked')
  let applied = 0
  const likeCounts = {}
  const tasks = []

  if (perfumeOps.length) {
    const { user } = await ensureUser(openid, now)
    const sets = {}
    const touched = {}
    for (const f of LIST_FIELDS) {
      sets[f] = new Set(strList(user[f]))
      touched[f] = new Set()
    }
    for (const op of perfumeOps) {
      const s = sets[op.type]
      if (op.on) {
        if (!s.has(op.key) && s.size >= MAX_LIST) continue
        s.add(op.key)
        // 香水库与不喜欢互斥
        if (op.type === 'owned' && sets.disliked.delete(op.key)) touched.disliked.add(op.key)
        if (op.type === 'disliked') { sets.owned.delete(op.key); touched.owned.add(op.key) }
      } else {
        s.delete(op.key)
      }
      touched[op.type].add(op.key)
      applied++
    }

    // 用户文档：addToSet / pull 都是原子且幂等的
    const addData = {}
    const pullData = {}
    for (const f of LIST_FIELDS) {
      const adds = []
      const pulls = []
      touched[f].forEach((k) => (sets[f].has(k) ? adds : pulls).push(k))
      if (adds.length) addData[f] = _.addToSet({ each: adds })
      if (pulls.length) pullData[f] = _.pull(_.in(pulls))
    }
    if (Object.keys(pullData).length) {
      pullData.updatedAt = now
      await withColl(C.users, (c) => c.doc(openid).update({ data: pullData }))
    }
    if (Object.keys(addData).length) {
      addData.updatedAt = now
      await withColl(C.users, (c) => c.doc(openid).update({ data: addData }))
    }

    // 标记 + 计数（disliked 只存在用户文档里，没有公开计数）
    touched.owned.forEach((k) => tasks.push(() => setMark(MARK_TYPE.owned, k, openid, sets.owned.has(k), now)))
    touched.liked.forEach((k) => tasks.push(() => setMark(MARK_TYPE.liked, k, openid, sets.liked.has(k), now)))
    touched.liked.forEach((k) => { likeCounts[k] = 0 })
  }

  for (const op of commentOps) {
    tasks.push(() => setCommentLike(op.key, openid, op.on, now))
    applied++
  }

  await runLimited(tasks, 8)

  const likedKeys = Object.keys(likeCounts)
  if (likedKeys.length) {
    const res = await withColl(C.stats, (c) => c.where({ _id: _.in(likedKeys) }).limit(likedKeys.length).get())
    for (const row of (res && res.data) || []) likeCounts[row._id] = nn(row.likes)
  }
  return { applied, likeCounts }
}

async function perfumeStats(openid, ev) {
  const key = parsePerfumeKey(ev.key)
  const [stats, user] = await Promise.all([getDoc(C.stats, key), getDoc(C.users, openid)])
  const s = stats || {}
  const u = user || {}
  return {
    likes: nn(s.likes),
    owned: nn(s.owned),
    comments: nn(s.comments),
    mine: {
      liked: strList(u.liked).indexOf(key) >= 0,
      owned: strList(u.owned).indexOf(key) >= 0,
      disliked: strList(u.disliked).indexOf(key) >= 0,
    },
  }
}

// 游标：{ t: createdAt, id: _id }，取「排在它后面」的评论（createdAt 倒序，同一时刻按 _id 倒序）
function parseCursor(v) {
  if (!v || typeof v !== 'object') return null
  const t = Math.floor(Number(v.t))
  const id = typeof v.id === 'string' ? v.id : ''
  if (!Number.isFinite(t) || t <= 0 || !ID_RE.test(id)) throw invalid('评论翻页参数不正确，请刷新后再试')
  return { t, id }
}

async function listComments(openid, ev) {
  const key = parsePerfumeKey(ev.key)
  const limit = intIn(ev.limit, PAGE_DEFAULT_LIMIT, 1, PAGE_MAX_LIMIT)
  const cursor = parseCursor(ev.cursor)
  const where = cursor
    ? _.or([
      { perfumeKey: key, createdAt: _.lt(cursor.t) },
      { perfumeKey: key, createdAt: cursor.t, _id: _.lt(cursor.id) },
    ])
    : { perfumeKey: key }

  const [rowsRes, countRes] = await Promise.all([
    withColl(C.comments, (c) => c
      .where(where)
      .orderBy('createdAt', 'desc')
      .orderBy('_id', 'desc')
      .limit(limit + 1)
      .get()),
    withColl(C.comments, (c) => c.where({ perfumeKey: key }).count()),
  ])
  const rows = (rowsRes && rowsRes.data) || []
  const pageRows = rows.slice(0, limit)
  const ids = pageRows.map((r) => String(r._id))
  const likedSet = new Set()
  if (ids.length) {
    const likedRes = await withColl(C.commentLikes, (c) => c
      .where({ openid, commentId: _.in(ids) })
      .limit(ids.length)
      .get())
    for (const r of (likedRes && likedRes.data) || []) likedSet.add(String(r.commentId))
  }
  const hasMore = rows.length > limit
  const tail = pageRows[pageRows.length - 1]
  return {
    items: pageRows.map((r) => commentView(r, openid, likedSet)),
    total: nn(countRes && countRes.total),
    limit,
    hasMore,
    nextCursor: hasMore && tail ? { t: Number(tail.createdAt) || 0, id: String(tail._id) } : null,
  }
}

async function createComment(openid, ev, now) {
  const key = parsePerfumeKey(ev.key)
  if (typeof ev.content !== 'string') throw invalid('写点什么再发吧')
  const content = cleanContent(ev.content)
  if (!content) throw invalid('写点什么再发吧')
  if (charLen(content) > COMMENT_MAX) throw new BizError('too_long', `评论最多 ${COMMENT_MAX} 字，再精简一下吧`)
  const requestId = typeof ev.requestId === 'string' && REQUEST_ID_RE.test(ev.requestId) ? ev.requestId : ''

  // 幂等：同一个 requestId 已经发出过（上次超时但其实成功了），直接返回那一条
  if (requestId) {
    const existing = await getDoc(C.comments, requestId)
    if (existing) {
      if (existing.openid !== openid || existing.perfumeKey !== key) throw invalid('请刷新后再试')
      return { item: commentView(existing, openid, null) }
    }
  }

  await checkRate(openid, now)
  await secCheck(openid, 2, content)

  const { user } = await ensureUser(openid, now)
  const row = {
    perfumeKey: key,
    openid,
    nickname: user.nickname || '',
    avatar: user.avatar || '',
    content,
    likes: 0,
    createdAt: now,
  }
  if (requestId) {
    const created = await insertOnce(C.comments, requestId, row)
    if (!created) {
      // 并发重试撞上了：以已经写入的那条为准，不重复计数
      const existing = await getDoc(C.comments, requestId)
      if (!existing || existing.openid !== openid) throw invalid('请刷新后再试')
      return { item: commentView(existing, openid, null) }
    }
    row._id = requestId
  } else {
    const added = await withColl(C.comments, (c) => c.add({ data: row }))
    row._id = added._id
  }
  try {
    await bumpStat(key, 'comments')
  } catch (e) {
    console.error('[aura] comment counter', e) // 评论已发出，计数失败不影响结果
  }
  return { item: commentView(row, openid, null) }
}

async function deleteComment(openid, ev) {
  const id = typeof ev.id === 'string' ? ev.id : ''
  if (!ID_RE.test(id)) throw invalid('这条评论不存在或已删除')
  const row = await getDoc(C.comments, id)
  if (!row) throw new BizError('not_found', '这条评论不存在或已删除')
  if (row.openid !== openid) throw new BizError('forbidden', '只能删除自己发的评论')
  const removed = await removeOnce(C.comments, id)
  if (removed) {
    if (typeof row.perfumeKey === 'string' && KEY_RE.test(row.perfumeKey)) {
      await decField(C.stats, row.perfumeKey, 'comments')
    }
    try {
      await withColl(C.commentLikes, (c) => c.where({ commentId: id }).remove())
    } catch (e) {
      console.error('[aura] cleanup comment likes', e)
    }
  }
  return { deleted: true }
}

async function updateProfile(openid, ev, now) {
  if (ev.nickname != null && typeof ev.nickname !== 'string') throw invalid('昵称格式不正确')
  if (ev.avatar != null && typeof ev.avatar !== 'string') throw invalid('头像格式不正确')
  const nickname = cleanNickname(ev.nickname || '')
  if (charLen(nickname) > NICKNAME_MAX) throw invalid(`昵称最多 ${NICKNAME_MAX} 个字`)
  const avatar = String(ev.avatar || '').trim()
  if (avatar && (avatar.indexOf('cloud://') !== 0 || avatar.length > AVATAR_MAX || /\s/.test(avatar))) {
    throw invalid('头像格式不正确，请重新选择')
  }

  const { user } = await ensureUser(openid, now)
  if (nickname && nickname !== user.nickname) await secCheck(openid, 1, nickname)
  await withColl(C.users, (c) => c.doc(openid).update({ data: { nickname, avatar, updatedAt: now } }))
  return { nickname, avatar }
}

const ACTIONS = {
  getState,
  applyOps,
  perfumeStats,
  listComments,
  createComment,
  deleteComment,
  updateProfile,
}

exports.main = async (event) => {
  const ev = event && typeof event === 'object' ? event : {}
  const action = typeof ev.action === 'string' ? ev.action : ''
  try {
    if (!Object.prototype.hasOwnProperty.call(ACTIONS, action)) {
      return fail('unknown_action', '暂不支持这个操作，请更新到最新版本后再试')
    }
    const ctx = cloud.getWXContext() || {}
    const openid = typeof ctx.OPENID === 'string' ? ctx.OPENID : ''
    if (!openid) return fail('invalid', '请在微信中打开后再试')
    const data = await ACTIONS[action](openid, ev, Date.now())
    return { ok: true, data }
  } catch (e) {
    if (e instanceof BizError) return fail(e.code, e.message, e.extra)
    console.error(`[aura] ${action || 'unknown'} failed`, e)
    return fail('server_error', '服务开小差了，请稍后再试')
  }
}
