<template>
  <div class="topbar">
    <div class="brand">
      <span class="brand-mark">A</span>
      <span class="brand-name">香库</span>
      <span class="brand-sub">1,000 款精选</span>
    </div>
    <span class="capsule"><AppIcon name="search" /> {{ filtered.length }} 款</span>
  </div>

  <div class="page catalog">
    <div class="search-row">
      <div class="search-box">
        <AppIcon name="search" />
        <input v-model.trim="q" placeholder="搜中文名 / 英文名 / 品牌，如：墨恋、香奈儿" />
        <button v-if="q" class="clear" @click="q = ''"><AppIcon name="close" /></button>
      </div>
    </div>

    <div class="gender-tabs">
      <button v-for="g in genders" :key="g.v" :class="{ on: gender === g.v }" @click="gender = g.v">{{ g.label }}</button>
    </div>

    <div class="accord-scroll no-scrollbar">
      <button class="achip" :class="{ on: accord === '' }" @click="accord = ''">全部香调</button>
      <button
        v-for="a in accordChips" :key="a.en"
        class="achip" :class="{ on: accord === a.en }"
        @click="accord = accord === a.en ? '' : a.en"
      >{{ a.zh }}</button>
    </div>

    <div class="sort-row">
      <span class="result-count">{{ filtered.length ? '找到 ' + filtered.length + ' 款' : '没有找到匹配的香水' }}</span>
      <div class="sorts">
        <button v-for="s in sorts" :key="s.v" :class="{ on: sort === s.v }" @click="sort = s.v">{{ s.label }}</button>
      </div>
    </div>

    <div v-if="filtered.length" class="grid">
      <PerfumeCard v-for="it in visible" :key="it.k" :item="it" :owned="inWardrobe(it.k)" />
    </div>
    <div v-else class="empty">
      <div class="empty-mark">A</div>
      <h3>没有找到这瓶香</h3>
      <p>小程序版收录了 1,000 款最热门、带真实瓶身图的香水。换个关键词，或者 <button class="link-btn underline" @click="clearAll">清空筛选</button> 看看全部。</p>
    </div>

    <button v-if="visible.length < filtered.length" class="more-btn btn-ghost btn-block" @click="limit += 24">
      再加载 24 款（剩余 {{ filtered.length - visible.length }}）
    </button>
    <p v-if="filtered.length" class="source-note">数据来自香水时代中文库 37,805 条档案，小程序精选 Top 1,000 热门并全部配真图</p>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import PerfumeCard from '@/components/PerfumeCard.vue'
import AppIcon from '@/components/AppIcon.vue'
import { ITEMS } from '@/data/index.js'
import { ACCORD_LIST, ACCORD_ZH } from '@/lib/engine.js'
import { inWardrobe } from '@/lib/store.js'

const route = useRoute()
const q = ref(String(route.query.q || ''))
const gender = ref('all')
const accord = ref('')
const sort = ref('hot')
const limit = ref(24)

const genders = [
  { v: 'all', label: '全部' },
  { v: 'women', label: '女士' },
  { v: 'men', label: '男士' },
  { v: 'unisex', label: '中性' },
]
const sorts = [
  { v: 'hot', label: '最热' },
  { v: 'rating', label: '高分' },
  { v: 'new', label: '最新' },
]

const accordChips = computed(() => {
  const cnt = {}
  for (const it of ITEMS) for (const a of it.ae || []) cnt[a] = (cnt[a] || 0) + 1
  return ACCORD_LIST.filter((a) => cnt[a]).sort((a, b) => cnt[b] - cnt[a]).map((en) => ({ en, zh: ACCORD_ZH[en] || en }))
})

const filtered = computed(() => {
  let arr = ITEMS
  if (gender.value !== 'all') arr = arr.filter((x) => x.g === gender.value)
  if (accord.value) arr = arr.filter((x) => (x.ae || []).includes(accord.value))
  const kw = q.value.toLowerCase()
  if (kw) {
    const tokens = kw.split(/\s+/).filter(Boolean)
    arr = arr.filter((x) => {
      const hay = `${x.n} ${x.e} ${x.b} ${x.be} ${(x.a || []).join(' ')} ${x.f || ''}`.toLowerCase()
      return tokens.every((t) => hay.includes(t))
    })
  }
  const out = arr.slice()
  if (sort.value === 'hot') out.sort((a, b) => b.rc - a.rc)
  else if (sort.value === 'rating') out.sort((a, b) => (b.r - a.r) || (b.rc - a.rc))
  else out.sort((a, b) => (b.y - a.y) || (b.rc - a.rc))
  return out
})

const visible = computed(() => filtered.value.slice(0, limit.value))

watch([q, gender, accord, sort], () => { limit.value = 24 })
watch(() => route.query.q, (v) => { if (v !== undefined) q.value = String(v || '') })

function clearAll() {
  q.value = ''
  gender.value = 'all'
  accord.value = ''
  sort.value = 'hot'
}
</script>

<style scoped>
.catalog { padding-top: 4px; }
.search-row { margin-top: 6px; }
.search-box {
  display: flex; align-items: center; gap: 8px; background: var(--paper);
  border: 1px solid var(--line); border-radius: 14px; padding: 0 12px; height: 44px;
  box-shadow: 0 4px 14px rgba(33, 48, 38, .04);
}
.search-box > svg { color: var(--muted); flex-shrink: 0; }
.search-box input { flex: 1; min-width: 0; border: 0; outline: none; background: transparent; font-size: 13px; color: var(--ink); }
.search-box input::placeholder { color: #9a9f96; }
.clear { border: 0; background: #f0ede5; color: var(--muted); width: 20px; height: 20px; border-radius: 50%; display: grid; place-items: center; cursor: pointer; padding: 0; font-size: 11px; }
.gender-tabs { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; background: #f0ece3; padding: 4px; border-radius: 13px; margin-top: 12px; }
.gender-tabs button { border: 0; background: transparent; padding: 8px 0; border-radius: 10px; font-size: 12px; color: var(--muted); cursor: pointer; transition: all .15s; }
.gender-tabs button.on { background: var(--paper); color: var(--forest); font-weight: 600; box-shadow: 0 2px 8px rgba(33, 48, 38, .08); }
.accord-scroll { display: flex; gap: 7px; overflow-x: auto; margin: 12px -16px 0; padding: 2px 16px 4px; }
.achip { flex: 0 0 auto; border: 1px solid var(--line); background: var(--paper); color: var(--soft-text); font-size: 11px; padding: 6px 11px; border-radius: 999px; cursor: pointer; white-space: nowrap; }
.achip.on { background: var(--forest); border-color: var(--forest); color: #fff; }
.sort-row { display: flex; align-items: center; justify-content: space-between; margin: 14px 2px 11px; }
.result-count { font-size: 11px; color: var(--muted); }
.sorts { display: flex; gap: 4px; }
.sorts button { border: 0; background: transparent; font-size: 11px; color: var(--muted); padding: 4px 9px; border-radius: 999px; cursor: pointer; }
.sorts button.on { color: var(--forest); background: var(--forest-soft); font-weight: 600; }
.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 11px; }
.empty { text-align: center; padding: 44px 20px 20px; }
.empty-mark { width: 44px; height: 54px; border: 1px solid var(--gold); border-radius: 50% 50% 44% 44%; display: grid; place-items: center; font-family: var(--serif); color: var(--gold); margin: 0 auto 14px; font-size: 20px; }
.empty h3 { font-family: var(--serif); font-weight: 400; font-size: 20px; margin-bottom: 8px; }
.empty p { font-size: 12px; color: var(--muted); line-height: 1.75; }
.more-btn { margin-top: 16px; font-size: 12px; }
.source-note { text-align: center; font-size: 10px; color: #a1a69d; margin-top: 18px; line-height: 1.6; }
</style>