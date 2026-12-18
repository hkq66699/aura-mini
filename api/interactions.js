// AURA 香水互动接口：喜欢 / 拥有（香水库） / 不喜欢
// GET  /api/interactions?perfumeKey=xxx  只返回这瓶香的统计 + 当前用户对这一瓶的状态（STB-04：不再拉全量列表）
// GET  /api/interactions                  （兼容旧版前端）返回当前用户全部互动列表，新前端改用 /api/me/state
// POST /api/interactions                  action=toggleLike|setLike|toggleOwned|setOwned|toggleDislike|setDislike
import { create, get, list, update, remove } from '@iga-pages/data'
import {
  json, fail, logError, readJson, getAuth, listAll, normalizePerfumeKey,
} from './_lib.js'

const KINDS = {
  like: 'perfume_like',
  owned: 'wardrobe',
  dislike: 'perfume_dislike',
}

async function findOne(kind, userId, perfumeKey) {
  const page = await list({
    filter: { kind, userId, perfumeKey },
    pageNumber: 1,
    pageSize: 1,
  })
  return (page.Items && page.Items[0]) || null
}

async function keysOfKind(kind, userId) {
  const items = await listAll({ kind, userId }, { pageSize: 100, maxItems: 1000 })
  return items.map((it) => it.perfumeKey).filter(Boolean)
}

async function countOfKind(kind, perfumeKey) {
  const page = await list({
    filter: { kind, perfumeKey },
    pageNumber: 1,
    pageSize: 1,
  })
  return page.TotalCount || 0
}

export async function userState(uid) {
  const [liked, owned, disliked] = await Promise.all([
    keysOfKind(KINDS.like, uid),
    keysOfKind(KINDS.owned, uid),
    keysOfKind(KINDS.dislike, uid),
  ])
  return { liked, owned, disliked }
}

export async function GET(request) {
  try {
    const url = new URL(request.url)
    const perfumeKey = normalizePerfumeKey(url.searchParams.get('perfumeKey'))
    let auth = null
    try { auth = await getAuth(request) } catch (e) { logError('interactions.auth', e) }

    if (perfumeKey) {
      const uid = auth?.user?.id
      const [likes, owned, mine] = await Promise.all([
        countOfKind(KINDS.like, perfumeKey),
        countOfKind(KINDS.owned, perfumeKey),
        uid
          ? Promise.all([
            findOne(KINDS.like, uid, perfumeKey),
            findOne(KINDS.owned, uid, perfumeKey),
            findOne(KINDS.dislike, uid, perfumeKey),
          ]).then(([l, o, d]) => ({ liked: !!l, owned: !!o, disliked: !!d }))
          : null,
      ])
      return json({ stats: { likes, owned }, mine })
    }
    const out = { stats: { likes: 0, owned: 0 }, user: { liked: [], owned: [], disliked: [] } }
    if (auth) out.user = await userState(auth.user.id)
    return json(out)
  } catch (e) {
    logError('interactions.get', e)
    return fail('互动服务暂时不可用，请稍后再试', 500)
  }
}

export async function POST(request) {
  const body = await readJson(request)
  if (!body) return fail('请求格式不正确')
  const action = String(body.action || '')
  const perfumeKey = normalizePerfumeKey(body.perfumeKey)
  if (!perfumeKey) return fail('缺少有效的 perfumeKey')

  let auth
  try {
    auth = await getAuth(request)
  } catch (e) {
    logError('interactions.auth', e)
    return fail('账号服务暂时不可用，请稍后再试', 500)
  }
  if (!auth) return fail('请先登录后再操作', 401)
  const uid = auth.user.id

  try {
    if (action === 'toggleLike' || action === 'setLike') return await handleState(action, 'like', body, uid, perfumeKey)
    if (action === 'toggleOwned' || action === 'setOwned') return await handleState(action, 'owned', body, uid, perfumeKey)
    if (action === 'toggleDislike' || action === 'setDislike') return await handleState(action, 'dislike', body, uid, perfumeKey)
    return fail('未知操作')
  } catch (e) {
    logError(`interactions.${action}`, e)
    return fail('互动操作失败，请稍后再试', 500)
  }
}

async function handleState(action, type, body, uid, perfumeKey) {
  const kind = KINDS[type]
  const existing = await findOne(kind, uid, perfumeKey)
  let active
  if (action.startsWith('toggle')) {
    active = !existing
  } else {
    active = !!body.active
  }

  if (existing && !active) {
    await remove(existing.ID)
  } else if (!existing && active) {
    await create({ kind, userId: uid, perfumeKey })
  }

  // 拥有与不喜欢互斥：加入香水库时自动取消不喜欢，反之亦然
  let removedOther = false
  if (active && type === 'owned') {
    const other = await findOne(KINDS.dislike, uid, perfumeKey)
    if (other) { await remove(other.ID); removedOther = true }
  }
  if (active && type === 'dislike') {
    const other = await findOne(KINDS.owned, uid, perfumeKey)
    if (other) { await remove(other.ID); removedOther = true }
  }

  const [likes, owned] = await Promise.all([
    countOfKind(KINDS.like, perfumeKey),
    countOfKind(KINDS.owned, perfumeKey),
  ])
  return json({
    type,
    perfumeKey,
    active,
    removedOther,
    stats: { likes, owned },
  })
}