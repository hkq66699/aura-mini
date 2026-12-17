import { createRouter, createWebHashHistory } from 'vue-router'

const routes = [
  { path: '/', name: 'home', component: () => import('./views/HomeView.vue') },
  { path: '/catalog', name: 'catalog', component: () => import('./views/CatalogView.vue') },
  { path: '/wardrobe', name: 'wardrobe', component: () => import('./views/WardrobeView.vue') },
  { path: '/me', name: 'me', component: () => import('./views/MeView.vue') },
  { path: '/perfume/:key', name: 'perfume', component: () => import('./views/PerfumeView.vue'), meta: { hideTab: true } },
  { path: '/:pathMatch(.*)*', redirect: '/' },
]

const router = createRouter({
  history: createWebHashHistory(),
  routes,
  scrollBehavior(to, from, savedPosition) {
    if (savedPosition) return savedPosition
    return { top: 0 }
  },
})

export default router