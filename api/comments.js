// AURA 香水评论区接口
// GET  /api/comments?perfumeKey=xxx&page=1&limit=20&anchor=<首屏总数>
//      按时间倒序分页读取（STB-04）；anchor 为第一页返回的 total，翻页时带上，新评论不会让后续页错位
// POST /api/comments  action=create 发评论 / setLike 设置点赞（幂等）/ like 切换点赞（兼容旧版）/ delete 删除自己的评论
import { create, get, list, update, remove } from '@iga-pages/data'
import {
  json, fail, logError, readJson, getAuth,
  normalizePerfumeKey, cleanText,
} from './_lib.js'

function mapComment(record, userId) {
  const likedBy = Array.isArray(record.likedBy) ? record.likedBy : []
  const uid = userId || ''
  return {
    id: record.ID,
    perfumeKey: record.perfumeKey || '',
    content: record.content || '',
    createdAt: record.CreatedAt || record.createdAt || '',
    author: {
      id: record.userId || '',
      nickname: record.nickname || '香友',
    },
    likeCount: likedBy.length,
    likedByMe: !!uid && likedBy.includes(uid),
    canDelete: !!uid && uid === record.userId,
  }
}

const PAGE_MAX = 50

// Data SDK 的 list 按创建时间升序返回：倒序第 page 页 = 升序区间 [start, end)，最多跨 2 个 SDK 分页
async function pageDesc(filter, total, page, limit) {
  const end = Math.max(0, total - (page - 1) * limit)
  const start = Math.max(0, end - limit)
  if (end <= 0) return []
  if (total <= 100) {
    // 小评论区：一次取全量再排序，不依赖 SDK 的返回顺序
    const all = await list({ filter, pageNumber: 1, pageSize: 100 })
    const sorted = (all.Items || []).sort((a, b) => String(a.CreatedAt || '').localeCompare(String(b.CreatedAt || '')))
    return sorted.slice(start, end).reverse()
  }
  const firstPage = Math.floor(start / limit) + 1
  const lastPage = Math.floor((end - 1) / limit) + 1
  const pages = []
  for (let p = firstPage; p <= lastPage; p++) pages.push(list({ filter, pageNumber: p, pageSize: limit }))
  const results = await Promise.all(pages)
  const rows = []
  results.forEach((r, i) => {
    const base = (firstPage + i - 1) * limit
    ;(r.Items || []).forEach((it, j) => {
      const idx = base + j
      if (idx >= start && idx < end) rows.push(it)
    })
  })
  return rows.sort((a, b) => String(b.CreatedAt || '').localeCompare(String(a.CreatedAt || '')))
}

export async function GET(request) {
  try {
    const url = new URL(request.url)
    const perfumeKey = normalizePerfumeKey(url.searchParams.get('perfumeKey'))
    if (!perfumeKey) return fail('缺少有效的 perfumeKey')
    const page = Math.max(1, Math.floor(Number(url.searchParams.get('page')) || 1))
    const limit = Math.min(PAGE_MAX, Math.max(1, Math.floor(Number(url.searchParams.get('limit')) || 20)))
    const filter = { kind: 'comment', perfumeKey }
    const [auth, head] = await Promise.all([
      getAuth(request).catch(() => null),
      list({ filter, pageNumber: 1, pageSize: 1 }),
    ])
    const total = head.TotalCount || 0
    const anchorRaw = Math.floor(Number(url.searchParams.get('anchor')) || 0)
    const anchor = anchorRaw > 0 && anchorRaw <= total ? anchorRaw : total
    let records = []
    try {
      records = await pageDesc(filter, anchor, page, limit)
    } catch (e) {
      logError('comments.list', e)
      return fail('评论服务暂时不可用，请稍后再试', 500)
    }
    const uid = auth?.user?.id || ''
    const items = records.map((r) => mapComment(r, uid))
    return json({ items, total, anchor, page, limit, hasMore: page * limit < anchor })
  } catch (e) {
    logError('comments.get', e)
    return fail('评论加载失败，请稍后再试', 500)
  }
}

export async function POST(request) {
  const body = await readJson(request)
  if (!body) return fail('请求格式不正确')
  const action = String(body.action || '')
  let auth
  try {
    auth = await getAuth(request)
  } catch (e) {
    logError('comments.auth', e)
    return fail('账号服务暂时不可用，请稍后再试', 500)
  }
  if (!auth) return fail('请先登录后再操作', 401)
  try {
    if (action === 'create') return await handleCreate(request, body, auth)
    if (action === 'like') return await handleLike(body, auth, null)
    if (action === 'setLike') return await handleLike(body, auth, !!body.active)
    if (action === 'delete') return await handleDelete(body, auth)
    return fail('未知操作')
  } catch (e) {
    logError(`comments.${action}`, e)
    return fail('评论操作失败，请稍后再试', 500)
  }
}

async function handleCreate(request, body, auth) {
  const perfumeKey = normalizePerfumeKey(body.perfumeKey)
  if (!perfumeKey) return fail('缺少有效的 perfumeKey')
  const content = cleanText(body.content, 500)
  if (content.length < 2) return fail('评论至少写 2 个字')
  if (content.length > 500) return fail('评论最多 500 个字')

  // 简单防刷：同一用户同一瓶香 5 秒内只能发一条（list 按时间升序，只取最后一条）
  try {
    const mine = { kind: 'comment', perfumeKey, userId: auth.record.ID }
    const head = await list({ filter: mine, pageNumber: 1, pageSize: 1 })
    const lastPage = head.TotalCount > 1 ? await list({ filter: mine, pageNumber: head.TotalCount, pageSize: 1 }) : head
    const last = lastPage.Items && lastPage.Items[0]
    if (last && Date.now() - new Date(last.CreatedAt || 0).getTime() < 5000) {
      return fail('发言太快啦，休息几秒再发', 429)
    }
  } catch (e) { /* 限频查询失败不阻塞发布 */ }

  const { ID } = await create({
    kind: 'comment',
    perfumeKey,
    userId: auth.record.ID,
    nickname: auth.user.nickname,
    content,
    likedBy: [],
  })
  const record = await get(ID)
  return json({ item: mapComment(record, auth.user.id) }, 201)
}

// 点赞（STB-06）：Data 服务没有原子数组操作，读改写后复查，若被并发写覆盖则重试（最多 4 次）
async function handleLike(body, auth, desired) {
  const id = String(body.id || '').trim()
  if (!id) return fail('缺少评论 ID')
  const uid = auth.user.id
  let likedBy = []
  let target = desired
  for (let attempt = 0; attempt < 4; attempt++) {
    const record = await get(id)
    if (!record || record.kind !== 'comment') return fail('这条评论不存在或已删除', 404)
    likedBy = Array.isArray(record.likedBy) ? [...record.likedBy] : []
    if (target === null) target = !likedBy.includes(uid)
    const has = likedBy.includes(uid)
    if (has === target) break
    likedBy = target ? [...likedBy, uid] : likedBy.filter((x) => x !== uid)
    await update(id, { likedBy })
    const check = await get(id)
    const after = Array.isArray(check?.likedBy) ? check.likedBy : []
    if (after.includes(uid) === target) { likedBy = after; break }
    await new Promise((r) => setTimeout(r, 40 + Math.random() * 120))
  }
  return json({ id, liked: target, likeCount: likedBy.length })
}

async function handleDelete(body, auth) {
  const id = String(body.id || '').trim()
  if (!id) return fail('缺少评论 ID')
  const record = await get(id)
  if (!record || record.kind !== 'comment') return fail('这条评论不存在或已删除', 404)
  if (record.userId !== auth.user.id) return fail('只能删除自己发的评论', 403)
  await remove(id)
  return json({ ok: true, id })
}