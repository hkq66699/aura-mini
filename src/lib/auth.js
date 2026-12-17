import { reactive } from 'vue'
import { store, toast, setServerSync, applyServerState } from './store.js'

// 全局账号与互动状态：真实账号体系（IGA Pages Data 服务端持久化）
export const auth = reactive({
  user: null,
  ready: false,
  modalOpen: false,
  modalMode: 'login', // login | register
  liked: [],          // 当前用户喜欢的香水 key
  syncing: false,
})

export function openAuth(mode = 'login') {
  auth.modalMode = mode === 'register' ? 'register' : 'login'
  auth.modalOpen = true
}

export function closeAuth() {
  auth.modalOpen = false
}

export async function apiFetch(url, options = {}) {
  const init = {
    method: options.method || 'GET',
    headers: { ...(options.headers || {}) },
    credentials: 'same-origin',
  }
  if (options.body !== undefined) {
    init.headers['Content-Type'] = 'application/json'
    init.body = JSON.stringify(options.body)
  }
  let res
  try {
    res = await fetch(url, init)
  } catch (e) {
    throw new Error('网络连接失败，请检查网络后重试')
  }
  let data = null
  try { data = await res.json() } catch (e) { /* ignore */ }
  if (!res.ok) {
    const err = new Error(data?.error || `请求失败（${res.status}）`)
    err.status = res.status
    throw err
  }
  return data
}

// 登录后把本机香水库 / 不喜欢合并到云端，再以云端数据为准
async function pullAndMerge() {
  if (!auth.user) return
  auth.syncing = true
  try {
    const initial = await apiFetch('/api/interactions')
    const serverOwned = new Set(initial.user?.owned || [])
    const serverDisliked = new Set(initial.user?.disliked || [])
    const localOwned = [...store.wardrobe].reverse()
    const localDisliked = [...store.disliked].reverse()

    for (const key of localOwned) {
      if (serverOwned.has(key)) continue
      try {
        const r = await apiFetch('/api/interactions', {
          method: 'POST',
          body: { action: 'setOwned', perfumeKey: key, active: true },
        })
        serverOwned.add(key)
        if (r.removedOther) serverDisliked.delete(key)
      } catch (e) { /* 单条失败不影响其余同步 */ }
    }
    for (const key of localDisliked) {
      if (serverOwned.has(key) || serverDisliked.has(key)) continue
      try {
        const r = await apiFetch('/api/interactions', {
          method: 'POST',
          body: { action: 'setDislike', perfumeKey: key, active: true },
        })
        serverDisliked.add(key)
        if (r.removedOther) serverOwned.delete(key)
      } catch (e) { /* ignore */ }
    }

    const fresh = await apiFetch('/api/interactions')
    auth.liked = fresh.user?.liked || []
    const owned = fresh.user?.owned || []
    const disliked = fresh.user?.disliked || []
    applyServerState({ wardrobe: owned, disliked })
  } catch (e) {
    console.warn('[auth] 云端同步失败：', e?.message || e)
  } finally {
    auth.syncing = false
  }
}

export async function fetchMe() {
  try {
    const data = await apiFetch('/api/auth')
    auth.user = data.user || null
    if (auth.user) await pullAndMerge()
  } catch (e) {
    console.warn('[auth] 获取登录状态失败：', e?.message || e)
    auth.user = null
  } finally {
    auth.ready = true
  }
}

export async function login(username, password) {
  const data = await apiFetch('/api/auth', {
    method: 'POST',
    body: { action: 'login', username, password },
  })
  auth.user = data.user
  closeAuth()
  toast(`欢迎回来，${auth.user.nickname}`)
  await pullAndMerge()
  return auth.user
}

export async function register(username, password, nickname) {
  const data = await apiFetch('/api/auth', {
    method: 'POST',
    body: { action: 'register', username, password, nickname },
  })
  auth.user = data.user
  closeAuth()
  toast(`注册成功，欢迎你，${auth.user.nickname}`)
  await pullAndMerge()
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

export async function togglePerfumeLike(perfumeKey) {
  if (!auth.user) {
    openAuth('login')
    return null
  }
  const data = await apiFetch('/api/interactions', {
    method: 'POST',
    body: { action: 'toggleLike', perfumeKey },
  })
  const set = new Set(auth.liked)
  if (data.active) set.add(perfumeKey)
  else set.delete(perfumeKey)
  auth.liked = [...set]
  return data
}

// 把 UI 上的操作同步到服务端（由 store.js 的钩子调用）
setServerSync(async (evt) => {
  if (!auth.user || !evt?.key) return
  try {
    const action = evt.type === 'owned' ? 'setOwned' : 'setDislike'
    const data = await apiFetch('/api/interactions', {
      method: 'POST',
      body: { action, perfumeKey: evt.key, active: !!evt.active },
    })
    if (data.removedOther) {
      if (evt.type === 'owned') {
        const i = store.disliked.indexOf(evt.key)
        if (i >= 0) store.disliked.splice(i, 1)
      } else {
        const i = store.wardrobe.indexOf(evt.key)
        if (i >= 0) store.wardrobe.splice(i, 1)
      }
    }
  } catch (e) {
    console.warn('[auth] 互动同步失败：', e?.message || e)
  }
})