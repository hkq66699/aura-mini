import { createRouter, createWebHashHistory } from 'vue-router'
import HomeView from './views/HomeView.vue'

const routes = [
  { path: '/', name: 'home', component: HomeView },
  { path: '/catalog', name: 'catalog', component: () => import('./views/CatalogView.vue') },
  { path: '/wardrobe', name: 'wardrobe', component: () => import('./views/WardrobeView.vue') },
  { path: '/me', name: 'me', component: () => import('./views/MeView.vue') },
  { path: '/perfume/:key', name: 'perfume', component: () => import('./views/PerfumeView.vue'), meta: { hideTab: true } },
  { path: '/:pathMatch(.*)*', redirect: '/' },
]

// UX-01 滚动恢复：按完整路径（含香库筛选 query）记住滚动位置，存 sessionStorage，刷新后也能恢复
const SCROLL_KEY = 'aura_scroll_v1'
function readScrolls() {
  try { return JSON.parse(sessionStorage.getItem(SCROLL_KEY) || '{}') } catch (e) { return {} }
}
function saveScroll(path, top) {
  try {
    const all = readScrolls()
    all[path] = Math.round(top)
    const keys = Object.keys(all)
    if (keys.length > 30) delete all[keys[0]]
    sessionStorage.setItem(SCROLL_KEY, JSON.stringify(all))
  } catch (e) { /* ignore */ }
}

// 等页面内容渲染到足够高度再滚动（结果区 / 列表可能在下一帧才出现）
function waitForHeight(top, timeout = 1500) {
  return new Promise((resolve) => {
    const start = performance.now()
    const tick = () => {
      const enough = document.documentElement.scrollHeight - window.innerHeight >= top - 2
      if (enough || performance.now() - start > timeout) resolve({ top, behavior: 'instant' })
      else requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
}

const router = createRouter({
  history: createWebHashHistory(),
  routes,
  scrollBehavior(to, from, savedPosition) {
    if (to.name === 'perfume') return { top: 0 }
    // 只改 query（香库筛选）时不跳回顶部
    if (from.name === to.name && from.path === to.path && from.name) return false
    const top = savedPosition?.top ?? readScrolls()[to.fullPath] ?? readScrolls()[to.path]
    if (top) return waitForHeight(top)
    return { top: 0 }
  },
})

router.beforeEach((to, from) => {
  if (from.name) {
    saveScroll(from.fullPath, window.scrollY)
    if (from.fullPath !== from.path) saveScroll(from.path, window.scrollY)
  }
})

// 刷新 / 关闭前记住当前位置
if (typeof window !== 'undefined') {
  let t = null
  window.addEventListener('scroll', () => {
    clearTimeout(t)
    t = setTimeout(() => {
      const r = router.currentRoute.value
      if (r.name && r.name !== 'perfume') saveScroll(r.fullPath, window.scrollY)
    }, 150)
  }, { passive: true })
}

export default router
