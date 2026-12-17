// AURA 香水评论区接口
// GET  /api/comments?perfumeKey=xxx   读取某瓶香的评论（按时间倒序）
// POST /api/comments                 action=create 发评论 / like 给评论点赞 / delete 删除自己的评论
import { create, get, update, remove } from '@iga-pages/data'
import {
  json, fail, logError, readJson, getAuth, listAll,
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

export async function GET(request) {
  try {
    const url = new URL(request.url)
    const perfumeKey = normalizePerfumeKey(url.searchParams.get('perfumeKey'))
    if (!perfumeKey) return fail('缺少有效的 perfumeKey')
    const auth = await getAuth(request).catch(() => null)
    const filter = { kind: 'comment', perfumeKey }
    let records = []
    try {
      records = await listAll(filter, { pageSize: 100, maxItems: 500 })
    } catch (e) {
      logError('comments.list', e)
      return fail('评论服务暂时不可用，请稍后再试', 500)
    }
    records.sort((a, b) => String(b.CreatedAt || '').localeCompare(String(a.CreatedAt || '')))
    const uid = auth?.user?.id || ''
    const items = records.map((r) => mapComment(r, uid))
    return json({ items, total: items.length })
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
    if (action === 'like') return await handleLike(body, auth)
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

  // 简单防刷：同一用户同一瓶香 5 秒内只能发一条（list 按时间升序，取最后一页最后一条）
  try {
    const recentPage = await listAll(
      { kind: 'comment', perfumeKey, userId: auth.record.ID },
      { pageSize: 100, maxItems: 500 },
    )
    const last = recentPage[recentPage.length - 1]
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

async function handleLike(body, auth) {
  const id = String(body.id || '').trim()
  if (!id) return fail('缺少评论 ID')
  const record = await get(id)
  if (!record || record.kind !== 'comment') return fail('这条评论不存在或已删除', 404)
  const uid = auth.user.id
  const likedBy = Array.isArray(record.likedBy) ? [...record.likedBy] : []
  const idx = likedBy.indexOf(uid)
  let liked
  if (idx >= 0) {
    likedBy.splice(idx, 1)
    liked = false
  } else {
    likedBy.push(uid)
    liked = true
  }
  await update(id, { likedBy })
  return json({ id, liked, likeCount: likedBy.length })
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