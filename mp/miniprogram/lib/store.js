// 本机状态 + 云同步队列（与 H5 版 STB-02 同一套思路）：
//   · 香水库（owned）/ 不喜欢（disliked）/ 喜欢（liked）/ 评论点赞（commentLiked）先改本机、立刻生效，
//     同时写入待同步队列 pendingOps；队列按「最终状态」去重（同一对象多次切换只保留最后一次），重放是幂等的。
//   · 有网且开通了云开发时自动 flush；失败保留在本机，按 4s → 60s 指数退避重试，联网 / 回到前台时立即重试。
//   · pull() 拉云端状态后，把仍在队列里的本机操作叠加上去，保证「刷新不会被云端旧数据覆盖」。
//   · 第一次连上云端时，把开通云开发之前存在本机的数据合并上去（并集），不会丢。
// 微信小程序里用户身份就是 openid，由云函数自动识别，不需要注册 / 登录。
const cloud = require('./cloud')

const STORAGE_KEY = 'aura_mp_state_v1'
const MAX_RECENT = 30
const TYPES = ['owned', 'disliked', 'liked', 'commentLiked']

const state = {
  owned: [],
  disliked: [],
  liked: [],
  commentLiked: [], // 当前用户点过赞的评论 id（只记本机见过的，用于即时显示）
  recent: [],
  profile: { nickname: '', avatar: '' },
  pendingOps: [],
  syncState: 'local', // local（未开通云开发）| idle | syncing | offline
  lastSyncAt: 0,
  mergedOnce: false, // 是否已把「开通云开发前的本机数据」合并到云端
}

const listeners = new Set()
let inited = false
let flushing = null
let retryTimer = null
let retryDelay = 4000

// ---------------------------------------------------------------- 持久化
function load() {
  try {
    const saved = wx.getStorageSync(STORAGE_KEY)
    if (saved && typeof saved === 'object') {
      for (const k of ['owned', 'disliked', 'liked', 'commentLiked', 'recent', 'pendingOps']) {
        if (Array.isArray(saved[k])) state[k] = saved[k]
      }
      if (saved.profile && typeof saved.profile === 'object') state.profile = Object.assign({ nickname: '', avatar: '' }, saved.profile)
      state.lastSyncAt = saved.lastSyncAt || 0
      state.mergedOnce = !!saved.mergedOnce
    }
  } catch (e) { /* 读失败按空状态处理 */ }
}

function save() {
  try {
    wx.setStorageSync(STORAGE_KEY, {
      owned: state.owned, disliked: state.disliked, liked: state.liked, commentLiked: state.commentLiked,
      recent: state.recent, profile: state.profile, pendingOps: state.pendingOps,
      lastSyncAt: state.lastSyncAt, mergedOnce: state.mergedOnce,
    })
  } catch (e) { /* 存储满等极端情况：内存中的状态仍然有效 */ }
}

function emit() {
  save()
  const snap = getState()
  listeners.forEach((fn) => { try { fn(snap) } catch (e) { /* 单个监听出错不影响其他页面 */ } })
}

// ---------------------------------------------------------------- 读
function getState() {
  return {
    owned: state.owned.slice(),
    disliked: state.disliked.slice(),
    liked: state.liked.slice(),
    commentLiked: state.commentLiked.slice(),
    recent: state.recent.slice(),
    profile: Object.assign({}, state.profile),
    pendingCount: state.pendingOps.length,
    syncState: state.syncState,
    lastSyncAt: state.lastSyncAt,
    cloud: cloud.isEnabled(),
  }
}

// 页面在 onShow 订阅、onHide/onUnload 取消；回调参数是 getState() 的快照
function subscribe(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

const has = (type, key) => state[type].indexOf(key) >= 0
const isOwned = (k) => has('owned', k)
const isDisliked = (k) => has('disliked', k)
const isLiked = (k) => has('liked', k)
const isCommentLiked = (id) => has('commentLiked', id)

// ---------------------------------------------------------------- 写（本机立即生效 + 入队）
function setIn(type, key, on) {
  const list = state[type]
  const i = list.indexOf(key)
  if (on && i < 0) list.unshift(key)
  if (!on && i >= 0) list.splice(i, 1)
}

function enqueue(type, key, on) {
  // 同一对象只保留最后一次的目标状态
  state.pendingOps = state.pendingOps.filter((op) => !(op.type === type && op.key === key))
  state.pendingOps.push({ type, key, on: !!on, ts: Date.now() })
}

function apply(type, key, on, { silent } = {}) {
  if (!key || TYPES.indexOf(type) < 0) return false
  const before = has(type, key)
  if (before === !!on) return false
  setIn(type, key, on)
  enqueue(type, key, on)
  if (!silent) { emit(); scheduleFlush() }
  return true
}

// 加入香水库会自动取消「不喜欢」，反之亦然（两者互斥）
function setOwned(key, on) {
  const changed = apply('owned', key, on, { silent: true })
  if (on && has('disliked', key)) apply('disliked', key, false, { silent: true })
  emit(); scheduleFlush()
  return changed
}
function setDisliked(key, on) {
  const changed = apply('disliked', key, on, { silent: true })
  if (on && has('owned', key)) apply('owned', key, false, { silent: true })
  emit(); scheduleFlush()
  return changed
}
const setLiked = (key, on) => apply('liked', key, on)
const setCommentLiked = (id, on) => apply('commentLiked', id, on)
const toggleOwned = (k) => { setOwned(k, !isOwned(k)); return isOwned(k) }
const toggleDisliked = (k) => { setDisliked(k, !isDisliked(k)); return isDisliked(k) }
const toggleLiked = (k) => { setLiked(k, !isLiked(k)); return isLiked(k) }

// 最近浏览（只存本机，不同步）
function addRecent(key) {
  if (!key) return
  state.recent = [key].concat(state.recent.filter((k) => k !== key)).slice(0, MAX_RECENT)
  emit()
}

// 本机待同步的某类操作（页面用来把「还没同步上去的点赞」叠加到服务端返回的计数上）
function pendingOpsFor(type) {
  return state.pendingOps.filter((op) => op.type === type).map((op) => ({ key: op.key, on: op.on }))
}

// ---------------------------------------------------------------- 同步
function setSync(s) {
  if (state.syncState === s) return
  state.syncState = s
  emit()
}

function scheduleFlush(delay) {
  if (!cloud.isEnabled()) { setSync('local'); return }
  clearTimeout(retryTimer)
  retryTimer = setTimeout(() => { flush() }, delay == null ? 300 : delay)
}

const syncedHandlers = new Set()
function onSynced(fn) { syncedHandlers.add(fn); return () => syncedHandlers.delete(fn) }

// 把队列推到云端；单飞（同一时刻只有一个 flush）；返回 Promise<boolean 是否全部同步>
function flush() {
  if (!cloud.isEnabled()) { setSync('local'); return Promise.resolve(false) }
  if (flushing) return flushing
  if (!state.pendingOps.length) { if (state.syncState !== 'offline') setSync('idle'); return Promise.resolve(true) }
  const batch = state.pendingOps.slice(0, 50)
  setSync('syncing')
  flushing = cloud.call('applyOps', { ops: batch.map(({ type, key, on }) => ({ type, key, on })) })
    .then((res) => {
      // 只移除「发出去之后没有再变过」的操作；期间用户又改了同一对象的，保留新的那条
      const sent = new Set(batch.map((op) => `${op.type}|${op.key}|${op.ts}`))
      state.pendingOps = state.pendingOps.filter((op) => !sent.has(`${op.type}|${op.key}|${op.ts}`))
      state.lastSyncAt = Date.now()
      retryDelay = 4000
      state.syncState = state.pendingOps.length ? 'syncing' : 'idle'
      emit()
      syncedHandlers.forEach((fn) => { try { fn(res) } catch (e) { /* ignore */ } })
      flushing = null
      if (state.pendingOps.length) return flush()
      return true
    })
    .catch((err) => {
      flushing = null
      if (err && err.retryable) {
        state.syncState = 'offline'
        emit()
        retryTimer = setTimeout(() => { flush() }, retryDelay)
        retryDelay = Math.min(retryDelay * 2, 60000)
      } else {
        // 业务错误（参数非法等）：这批操作重放也不会成功，丢弃，避免队列卡死
        const bad = new Set(batch.map((op) => `${op.type}|${op.key}|${op.ts}`))
        state.pendingOps = state.pendingOps.filter((op) => !bad.has(`${op.type}|${op.key}|${op.ts}`))
        state.syncState = 'idle'
        emit()
      }
      return false
    })
  return flushing
}

function retryNow() {
  retryDelay = 4000
  clearTimeout(retryTimer)
  return flush()
}

// 拉云端状态：云端为准 + 叠加本机未同步的操作；第一次连上云端时把本机已有数据并上去
function pull() {
  if (!cloud.isEnabled()) { setSync('local'); return Promise.resolve(null) }
  return cloud.call('getState', {}).then((remote) => {
    const r = remote || {}
    const server = {
      owned: Array.isArray(r.owned) ? r.owned.slice() : [],
      disliked: Array.isArray(r.disliked) ? r.disliked.slice() : [],
      liked: Array.isArray(r.liked) ? r.liked.slice() : [],
    }
    if (!state.mergedOnce) {
      for (const type of ['owned', 'disliked', 'liked']) {
        for (const key of state[type]) {
          if (server[type].indexOf(key) < 0) {
            server[type].push(key)
            if (!state.pendingOps.some((op) => op.type === type && op.key === key)) enqueue(type, key, true)
          }
        }
      }
      state.mergedOnce = true
    }
    for (const op of state.pendingOps) {
      if (!server[op.type]) continue
      const i = server[op.type].indexOf(op.key)
      if (op.on && i < 0) server[op.type].unshift(op.key)
      if (!op.on && i >= 0) server[op.type].splice(i, 1)
    }
    // 互斥兜底：同时在香水库和不喜欢里时，以香水库为准
    server.disliked = server.disliked.filter((k) => server.owned.indexOf(k) < 0)
    state.owned = server.owned
    state.disliked = server.disliked
    state.liked = server.liked
    if (r.profile && typeof r.profile === 'object') {
      state.profile = { nickname: r.profile.nickname || '', avatar: r.profile.avatar || '' }
    }
    state.lastSyncAt = Date.now()
    if (state.syncState !== 'syncing') state.syncState = 'idle'
    emit()
    if (state.pendingOps.length) flush()
    return getState()
  }).catch((err) => {
    if (err && err.retryable) setSync('offline')
    throw err
  })
}

// 昵称 / 头像：本机先生效，再写云端（不走队列：需要服务端内容审核，失败要提示用户）
function setProfile(profile) {
  const next = {
    nickname: String((profile && profile.nickname) || '').trim().slice(0, 20),
    avatar: String((profile && profile.avatar) || ''),
  }
  const prev = state.profile
  state.profile = next
  emit()
  if (!cloud.isEnabled()) return Promise.resolve(next)
  return cloud.call('updateProfile', next).then((saved) => {
    if (saved && typeof saved === 'object') state.profile = { nickname: saved.nickname || next.nickname, avatar: saved.avatar || next.avatar }
    emit()
    return state.profile
  }).catch((err) => {
    state.profile = prev
    emit()
    throw err
  })
}

// ---------------------------------------------------------------- 初始化
function init() {
  if (inited) return
  inited = true
  load()
  state.syncState = cloud.isEnabled() ? 'idle' : 'local'
  if (typeof wx !== 'undefined' && wx.onNetworkStatusChange) {
    wx.onNetworkStatusChange((res) => { if (res && res.isConnected) retryNow() })
  }
  emit()
}

// 仅供测试：重置内存状态
function __reset() {
  Object.assign(state, {
    owned: [], disliked: [], liked: [], commentLiked: [], recent: [], profile: { nickname: '', avatar: '' },
    pendingOps: [], syncState: 'local', lastSyncAt: 0, mergedOnce: false,
  })
  inited = false
  flushing = null
  clearTimeout(retryTimer)
  retryDelay = 4000
  listeners.clear()
  syncedHandlers.clear()
}

module.exports = {
  init, getState, subscribe, onSynced,
  isOwned, isDisliked, isLiked, isCommentLiked,
  setOwned, setDisliked, setLiked, setCommentLiked, toggleOwned, toggleDisliked, toggleLiked,
  addRecent, pendingOpsFor, flush, retryNow, pull, setProfile,
  __reset,
}
