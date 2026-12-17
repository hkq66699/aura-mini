<template>
  <router-view v-slot="{ Component }">
    <transition name="slide" mode="out-in">
      <component :is="Component" :key="route.path" />
    </transition>
  </router-view>

  <nav v-if="!route.meta.hideTab" class="tabbar">
    <router-link
      v-for="t in tabs" :key="t.to" :to="t.to"
      class="tab" :class="{ active: isActive(t) }"
    >
      <span class="tab-icon"><AppIcon :name="t.icon" /></span>
      <span class="tab-label">{{ t.label }}</span>
    </router-link>
  </nav>

  <transition name="fade">
    <div v-if="store.toast" class="toast">{{ store.toast }}</div>
  </transition>

  <AuthModal />
</template>

<script setup>
import { onMounted } from 'vue'
import { useRoute } from 'vue-router'
import AppIcon from '@/components/AppIcon.vue'
import AuthModal from '@/components/AuthModal.vue'
import { store } from '@/lib/store.js'
import { auth, fetchMe } from '@/lib/auth.js'

const route = useRoute()
onMounted(() => { fetchMe() })
const tabs = [
  { to: '/', label: '配香', icon: 'sparkle' },
  { to: '/catalog', label: '香库', icon: 'search' },
  { to: '/wardrobe', label: '香水库', icon: 'bottle' },
  { to: '/me', label: '我的', icon: 'user' },
]
function isActive(t) {
  if (t.to === '/') return route.path === '/'
  return route.path.startsWith(t.to)
}
</script>

<style scoped>
.tabbar {
  position: fixed; left: 50%; bottom: 0; transform: translateX(-50%);
  width: 100%; max-width: 480px; z-index: 50;
  display: grid; grid-template-columns: repeat(4, 1fr);
  padding: 6px 10px calc(6px + env(safe-area-inset-bottom));
  background: rgba(255, 254, 251, .94);
  backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px);
  border-top: 1px solid var(--line);
}
.tab {
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
  padding: 4px 0 3px; color: #9a9f96; transition: color .15s;
}
.tab-icon { display: grid; place-items: center; width: 26px; height: 26px; position: relative; }
.tab-icon svg { font-size: 21px; transition: transform .15s; }
.tab-label { font-size: 10px; letter-spacing: .02em; }
.tab.active { color: var(--forest); }
.tab.active .tab-icon svg { transform: translateY(-1px) scale(1.06); }
.tab.active .tab-icon:after {
  content: ''; position: absolute; bottom: -2px; left: 50%; transform: translateX(-50%);
  width: 12px; height: 2px; border-radius: 2px; background: var(--gold);
}
</style>