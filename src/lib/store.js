import { reactive, watch } from 'vue'

const STORAGE_KEY = 'aura_mini_v1'

function load() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null') || {}
  } catch (e) {
    return {}
  }
}

const saved = load()

// 默认识图服务：AURA 内置代理（/api/vision），密钥只在服务端，前端不接触。
export const VISION_DEFAULT = {
  base: '/api/vision',
  model: 'qwen/qwen4-35b-a3b',
}
const LEGACY_ARK_BASE = 'https://ark.cn-beijing.volces.com/api/v3'
const LEGACY_ARK_MODEL = 'doubao-1-5-vision-pro-32k-250115'
const LEGACY_SF_FREE_MODEL = 'THUDM/GLM-4.1V-9B-Thinking'
const LEGACY_SF_QWEN = 'Qwen/Qwen3-VL-8B-Instruct'
const LEGACY_SF_BASE = 'https://api.siliconflow.cn/v1'

function loadVisionSettings() {
  const s = saved.settings || {}
  const legacyPlaceholder =
    !s.visionBase ||
    s.visionBase === LEGACY_ARK_BASE ||
    s.visionModel === LEGACY_ARK_MODEL ||
    s.visionModel === LEGACY_SF_FREE_MODEL ||
    (s.visionBase === LEGACY_SF_BASE && s.visionModel === LEGACY_SF_QWEN && !s.visionKey)
  return {
    visionKey: s.visionKey || '',
    visionModel: legacyPlaceholder ? VISION_DEFAULT.model : (s.visionModel || VISION_DEFAULT.model),
    visionBase: legacyPlaceholder ? VISION_DEFAULT.base : (s.visionBase || VISION_DEFAULT.base),
  }
}

export const store = reactive({
  wardrobe: Array.isArray(saved.wardrobe) ? saved.wardrobe : [],
  disliked: Array.isArray(saved.disliked) ? saved.disliked : [],
  recent: Array.isArray(saved.recent) ? saved.recent : [],
  settings: loadVisionSettings(),
  // 待同步到云端的本地操作（STB-02）：失败后保留在本机，联网 / 回到前台 / 登录后自动重试
  pendingOps: Array.isArray(saved.pendingOps) ? saved.pendingOps : [],
  syncState: 'idle', // idle | syncing | offline
  toast: '',
})

let toastTimer = null
export function toast(msg, ms = 2400) {
  store.toast = msg
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { store.toast = '' }, ms)
}

watch(
  () => [store.wardrobe, store.disliked, store.recent, store.settings, store.pendingOps],
  () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        wardrobe: store.wardrobe,
        disliked: store.disliked,
        recent: store.recent,
        settings: store.settings,
        pendingOps: store.pendingOps,
      }))
    } catch (e) { /* 忽略隐私模式写入失败 */ }
  },
  { deep: true }
)

export function inWardrobe(key) {
  return store.wardrobe.includes(key)
}

// 登录后由 auth.js 注入云端同步钩子；未登录时只写本机 localStorage
let serverSync = null
export function setServerSync(fn) {
  serverSync = fn
}

// 用服务端数据覆盖本地香水库 / 不喜欢（登录同步时调用，不触发反向同步）
export function applyServerState({ wardrobe = [], disliked = [] } = {}) {
  store.wardrobe.splice(0, store.wardrobe.length, ...wardrobe)
  store.disliked.splice(0, store.disliked.length, ...disliked)
}

export function addWardrobe(key, silent = false) {
  if (store.wardrobe.includes(key)) {
    if (!silent) toast('已经在你的香水库里了')
    return false
  }
  store.wardrobe.unshift(key)
  // 拥有与不喜欢互斥
  const di = store.disliked.indexOf(key)
  if (di >= 0) store.disliked.splice(di, 1)
  if (!silent) toast('已加入我的香水库')
  serverSync?.({ type: 'owned', key, active: true })
  return true
}

export function removeWardrobe(key) {
  const i = store.wardrobe.indexOf(key)
  if (i >= 0) store.wardrobe.splice(i, 1)
  toast('已移出香水库')
  serverSync?.({ type: 'owned', key, active: false })
}

export function toggleDislike(key) {
  const i = store.disliked.indexOf(key)
  let active
  if (i >= 0) {
    store.disliked.splice(i, 1)
    active = false
    toast('已取消「不喜欢」')
  } else {
    store.disliked.unshift(key)
    active = true
    const wi = store.wardrobe.indexOf(key)
    if (wi >= 0) store.wardrobe.splice(wi, 1)
    toast('已标记不喜欢，之后会减少相似香调的推荐')
  }
  serverSync?.({ type: 'dislike', key, active })
}

export function pushRecent(key) {
  const i = store.recent.indexOf(key)
  if (i >= 0) store.recent.splice(i, 1)
  store.recent.unshift(key)
  if (store.recent.length > 20) store.recent.splice(20)
}

export function saveSettings(patch) {
  Object.assign(store.settings, patch)
  toast('设置已保存')
}
