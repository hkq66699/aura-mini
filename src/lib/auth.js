import { reactive } from 'vue'
import { store, toast, setServerSync, applyServerState } from './store.js'
import { apiFetch, isOfflineError } from './api.js'

export { apiFetch } from './api.js'

// 全局账号与互动状态：真实账号体系（IGA Pages Data 服务端持久化）
export const auth = reactive({
  user: null,
  ready: false,
  modalOpen: false,
  modalMode: 'login', // login | register
  pendingAction: null, // UX-02：未登录时被拦下的操作，登录成功后自动续接
  liked: [],           // 当前用户喜欢的香水 key
  likeCounts: {},      // perfumeKey -> 喜欢数（详情页展示，含乐观更新）
  syncing: false,
})

export function openAuth(mode = 'login', pendingAction = null) {
  auth.modalMode = mode === 'register' ? 'register' : 'login'
  auth.pendingAction = pendingAction
  auth.modalOpen = true
}

export function closeAuth() {
  auth.modalOpen = false
  auth.pendingAction = null
}

// ---------------------------------------------------------------- 本地操作队列（STB-02）
// 操作语义全部是幂等的 set（而不是 toggle），同一对象多次操作只保留最后一次，重放安全。
const OP_ACTIONS = {
  owned: 'setOwned',
  dislike: 'setDislike',
  like: 'setLike',
}
const listeners = new Set()
export function onSynced(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function opId(op) {
  return `${op.type}:${op.key}`
}

export function pendingOpsFor(type) {
  const uid = auth.user?.id
  return store.pendingOps.filter((op) => op.uid === uid && op.type === type)
}

export function enqueue(op) {
  if (!auth.user) return
  const full = { ...op, uid: auth.user.id, ts: Date.now() }
  const id = opId(full)
  const idx = store.pendingOps.findIndex((o) => opId(o) === id && o.uid === full.uid)
  if (idx >= 0) store.pendingOps.splice(idx, 1)
  store.pendingOps.push(full)
  flushQueue()
}

let flushing = null
let retryTimer = null
let retryDelay = 4000
let warnedThisRound = false

function scheduleRetry() {
  clearTimeout(retryTimer)
  retryTimer = setTimeout(() => flushQueue(), retryDelay)
  retryDelay = Math.min(retryDelay * 2, 60000)
}

async function sendOp(op) {
  if (op.type === 'commentLike') {
    return apiFetch('/api/comments', { method: 'POST', body: { action: 'setLike', id: op.key, active: !!op.active } })
  }
  return apiFetch('/api/interactions', {
    method: 'POST',
    body: { action: OP_ACTIONS[op.type], perfumeKey: op.key, active: !!op.active },
  })
}

function applyResult(op, data) {
  if (op.type === 'like' && data?.stats) auth.likeCounts[op.key] = data.stats.likes
  if (data?.removedOther) {
    // 服务端拥有 / 不喜欢互斥，本地已同步处理，这里只做兜底
    if (op.type === 'owned') {
      const i = store.disliked.indexOf(op.key)
      if (i >= 0) store.disliked.splice(i, 1)
    } else if (op.type === 'dislike') {
      const i = store.wardrobe.indexOf(op.key)
      if (i >= 0) store.wardrobe.splice(i, 1)
    }
  }
  for (const fn of listeners) { try { fn(op, data) } catch (e) { /* ignore */ } }
}

export function flushQueue() {
  if (flushing) return flushing
  flushing = (async () => {
    const uid = auth.user?.id
    // 其他账号遗留的操作不能写到当前账号上
    for (let i = store.pendingOps.length - 1; i >= 0; i--) {
      if (!store.pendingOps[i].uid || (uid && store.pendingOps[i].uid !== uid)) store.pendingOps.splice(i, 1)
    }
    if (!uid || !store.pendingOps.length) {
      store.syncState = 'idle'
      return
    }
    store.syncState = 'syncing'
    while (store.pendingOps.length && auth.user?.id === uid) {
      const op = store.pendingOps[0]
      try {
        const data = await sendOp(op)
        // 发送期间若同一对象又有新操作，新操作排在后面，这里只移除已发送的这一条
        const idx = store.pendingOps.indexOf(op)
        if (idx >= 0) store.pendingOps.splice(idx, 1)
        applyResult(op, data)
      } catch (e) {
        if (isOfflineError(e)) {
          store.syncState = 'offline'
          if (!warnedThisRound) {
            warnedThisRound = true
            toast('网络不稳，已存本机，联网后自动重试', 3200)
          }
          scheduleRetry()
          return
        }
        if (e.status === 401) {
          // 会话失效：操作保留，等重新登录后再同步
          store.syncState = 'offline'
          auth.user = null
          toast('登录已过期，重新登录后会自动同步刚才的操作', 3200)
          return
        }
        // 4xx 业务错误（对象不存在等）：丢弃该操作，避免卡住队列
        const idx = store.pendingOps.indexOf(op)
        if (idx >= 0) store.pendingOps.splice(idx, 1)
        toast(e?.message || '同步失败，已跳过这条操作')
      }
    }
    store.syncState = 'idle'
    retryDelay = 4000
    if (warnedThisRound) toast('已联网，刚才的操作已同步到云端')
    warnedThisRound = false
  })().finally(() => { flushing = null })
  return flushing
}

export function retrySyncNow() {
  retryDelay = 4000
  clearTimeout(retryTimer)
  return flushQueue()
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => retrySyncNow())
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && store.pendingOps.length) retrySyncNow()
  })
}

// ---------------------------------------------------------------- 云端状态
// 以云端为准，再叠加本机尚未同步成功的操作，刷新后不会被云端旧数据覆盖
function overlay(list, type) {
  const set = new Set(list)
  for (const op of pendingOpsFor(type)) {
    if (op.active) set.add(op.key)
    else set.delete(op.key)
  }
  // 保留新加的在前
  const added = pendingOpsFor(type).filter((o) => o.active && !list.includes(o.key)).map((o) => o.key).reverse()
  return [...added, ...list.filter((k) => set.has(k))]
}

async function pullState({ mergeLocal = false } = {}) {
  if (!auth.user) return
  auth.syncing = true
  try {
    const state = await apiFetch('/api/me/state')
    if (!auth.user) return
    const serverOwned = state.owned || []
    const serverDisliked = state.disliked || []
    if (mergeLocal) {
      // 登录 / 注册时：把游客期间在本机记录的香水库、不喜欢合并到账号
      const ownedSet = new Set(serverOwned)
      const dislikedSet = new Set(serverDisliked)
      for (const key of [...store.wardrobe].reverse()) {
        if (!ownedSet.has(key) && !pendingOpsFor('owned').some((o) => o.key === key)) {
          enqueue({ type: 'owned', key, active: true })
        }
      }
      for (const key of [...store.disliked].reverse()) {
        if (!dislikedSet.has(key) && !ownedSet.has(key) && !pendingOpsFor('dislike').some((o) => o.key === key)) {
          enqueue({ type: 'dislike', key, active: true })
        }
      }
    }
    const pendingDislike = new Set(pendingOpsFor('dislike').filter((o) => o.active).map((o) => o.key))
    const owned = overlay(serverOwned, 'owned').filter((k) => !pendingDislike.has(k))
    const disliked = overlay(serverDisliked, 'dislike').filter((k) => !owned.includes(k))
    applyServerState({ wardrobe: owned, disliked })
    auth.liked = overlay(state.liked || [], 'like')
    flushQueue()
  } catch (e) {
    if (e.status === 401) { auth.user = null; return }
    // 拉取失败：保留本机数据，不清空，稍后重试
    store.syncState = 'offline'
    setTimeout(() => { if (auth.user) pullState() }, 15000)
  } finally {
    auth.syncing = false
  }
}

export async function fetchMe() {
  try {
    const data = await apiFetch('/api/auth')
    auth.user = data.user || null
    if (auth.user) await pullState()
  } catch (e) {
    // 网络问题：保持游客视图但不清本地数据，联网后再试
    auth.user = null
    if (isOfflineError(e)) setTimeout(() => { if (!auth.user) fetchMe() }, 20000)
  } finally {
    auth.ready = true
  }
}

// UX-02：登录成功后自动完成被打断的操作
async function runPendingAction(action) {
  if (!action) return ''
  if (action.type === 'likePerfume') {
    if (!auth.liked.includes(action.key)) setPerfumeLike(action.key, true, { silent: true })
    return '已帮你点亮「喜欢」'
  }
  if (action.type === 'likeComment') {
    setCommentLike(action.key, true)
    return '已帮你给这条评论点赞'
  }
  return ''
}

async function afterAuth(user, greeting) {
  const pending = auth.pendingAction
  auth.pendingAction = null
  auth.user = user
  auth.modalOpen = false
  await pullState({ mergeLocal: true })
  const done = await runPendingAction(pending)
  toast(done ? `${greeting}，${done}` : greeting, 2800)
}

export async function login(username, password) {
  const data = await apiFetch('/api/auth', {
    method: 'POST',
    body: { action: 'login', username, password },
  })
  await afterAuth(data.user, `欢迎回来，${data.user.nickname}`)
  return auth.user
}

export async function register(username, password, nickname) {
  const data = await apiFetch('/api/auth', {
    method: 'POST',
    body: { action: 'register', username, password, nickname },
  })
  await afterAuth(data.user, `注册成功，欢迎你，${data.user.nickname}`)
  return auth.user
}

export async function logout() {
  try {
    await apiFetch('/api/auth', { method: 'POST', body: { action: 'logout' } })
  } catch (e) { /* 即使网络失败也清本地登录态 */ }
  auth.user = null
  auth.liked = []
  toast('已退出登录，本机数据仍为你保留')
}

export async function updateNickname(nickname) {
  const data = await apiFetch('/api/auth', {
    method: 'POST',
    body: { action: 'updateProfile', nickname },
  })
  auth.user = data.user
  toast('昵称已更新')
  return data.user
}

// 喜欢 / 取消喜欢：乐观更新 + 入队同步
export function setPerfumeLike(perfumeKey, active, { silent = false } = {}) {
  if (!auth.user) {
    openAuth('login', { type: 'likePerfume', key: perfumeKey })
    return false
  }
  const has = auth.liked.includes(perfumeKey)
  if (has === active) return true
  auth.liked = active ? [perfumeKey, ...auth.liked] : auth.liked.filter((k) => k !== perfumeKey)
  const cur = auth.likeCounts[perfumeKey] || 0
  auth.likeCounts[perfumeKey] = Math.max(0, cur + (active ? 1 : -1))
  if (!silent) toast(active ? '已喜欢这瓶香' : '已取消喜欢')
  enqueue({ type: 'like', key: perfumeKey, active })
  return true
}

export function togglePerfumeLike(perfumeKey) {
  return setPerfumeLike(perfumeKey, !auth.liked.includes(perfumeKey))
}

// 评论点赞：页面负责乐观更新列表，这里只负责入队
export function setCommentLike(commentId, active) {
  if (!auth.user) return false
  enqueue({ type: 'commentLike', key: commentId, active })
  for (const fn of listeners) { try { fn({ type: 'commentLikeLocal', key: commentId, active }) } catch (e) { /* ignore */ } }
  return true
}

// 把 UI 上的香水库 / 不喜欢操作同步到服务端（由 store.js 的钩子调用）
setServerSync((evt) => {
  if (!auth.user || !evt?.key) return
  enqueue({ type: evt.type, key: evt.key, active: !!evt.active })
  // 拥有与不喜欢互斥：本地已经清掉另一边，同时把另一边的待同步操作也清掉
  const other = evt.type === 'owned' ? 'dislike' : 'owned'
  if (evt.active) {
    const idx = store.pendingOps.findIndex((o) => o.type === other && o.key === evt.key && o.active)
    if (idx >= 0) store.pendingOps.splice(idx, 1)
  }
})
