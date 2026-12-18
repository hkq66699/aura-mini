// 首页最近一次配香的会话状态（UX-01）：画像、来源、结果快照、照片缩略图。
// 存 sessionStorage：进入详情再返回、切换 Tab、刷新页面都能原样恢复；关闭标签页后自动清除，照片不长期留存。
import { reactive, watch } from 'vue'

const KEY = 'aura_home_v1'

function load() {
  try {
    const s = JSON.parse(sessionStorage.getItem(KEY) || 'null')
    return s && typeof s === 'object' ? s : {}
  } catch (e) {
    return {}
  }
}

const saved = load()

export const homeState = reactive({
  profile: saved.profile || null,      // 配香画像
  source: saved.source || '',          // vision | manual | preset
  presetId: saved.presetId || '',
  snapshot: saved.snapshot || null,    // { sig, owned: [...], catalog: [...] } 结果快照（只存 key 与文案）
  photo: saved.photo || null,          // { thumb, state, title, msg }
  fallback: saved.fallback || null,    // { reason, message } 最近一次识图降级原因
  manualOpen: !!saved.manualOpen,
  tags: saved.tags || null,
  at: saved.at || 0,
})

watch(
  () => ({ ...homeState }),
  (v) => {
    try {
      sessionStorage.setItem(KEY, JSON.stringify(v))
    } catch (e) {
      // 配额不足时去掉缩略图再存
      try { sessionStorage.setItem(KEY, JSON.stringify({ ...v, photo: v.photo ? { ...v.photo, thumb: '' } : null })) } catch (e2) { /* ignore */ }
    }
  },
  { deep: true }
)

export function clearHomeResult() {
  homeState.profile = null
  homeState.source = ''
  homeState.presetId = ''
  homeState.snapshot = null
  homeState.photo = null
  homeState.fallback = null
}
