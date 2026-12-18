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
        <button v-if="q" class="clear icon-btn" aria-label="清空搜索" @click="q = ''"><AppIcon name="close" /></button>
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
        <button v-for="s in sorts" :key="s.v" :class="{ on: sort === s.v }" @click="sort = s.v"><span>{{ s.label }}</span></button>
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

    <button v-if="visible.length < filtered.length" class="more-btn btn-ghost btn-block" @click="limit += PAGE">
      再加载 {{ Math.min(PAGE, filtered.length - visible.length) }} 款（剩余 {{ filtered.length - visible.length }}）
    </button>
    <p v-if="filtered.length" class="source-note">数据来自香水时代中文库，精选 1,000 款热门香水并全部配真实瓶身图</p>
  </div>
</template>

<script setup>
// UX-01：搜索、性别、香调、排序、已加载数量全部同步到 URL query（?q=&g=&a=&s=&n=），
// 进入详情再返回、刷新、分享链接都能原样复现；配合 keep-alive 与路由滚动恢复。
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import PerfumeCard from '@/components/PerfumeCard.vue'
import AppIcon from '@/components/AppIcon.vue'
import { ITEMS } from '@/data/index.js'
import { ACCORD_LIST, ACCORD_ZH } from '@/lib/engine.js'
import { inWardrobe } from '@/lib/store.js'

defineOptions({ name: 'CatalogView' })

const PAGE = 24
const route = useRoute()
const router = useRouter()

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

const str = (v) => (Array.isArray(v) ? v[0] : v) ?? ''
function fromQuery(qy) {
  const g = str(qy.g)
  const s = str(qy.s)
  const a = str(qy.a)
  return {
    q: String(str(qy.q)).slice(0, 40),
    gender: genders.some((x) => x.v === g) ? g : 'all',
    accord: ACCORD_LIST.includes(a) ? a : '',
    sort: sorts.some((x) => x.v === s) ? s : 'hot',
    limit: Math.min(1000, Math.max(PAGE, Math.round(Number(str(qy.n)) / PAGE) * PAGE || PAGE)),
  }
}

const init = fromQuery(route.query)
const q = ref(init.q)
const gender = ref(init.gender)
const accord = ref(init.accord)
const sort = ref(init.sort)
const limit = ref(init.limit)

const accordChips = computed(() => {
  const cnt = {}
  for (const it of ITEMS) for (const a of it.ae || []) cnt[a] = (cnt[a] || 0) + 1
  return ACCORD_LIST.filter((a) => cnt[a]).sort((a, b) => cnt[b] - cnt[a]).map((en) => ({ en, zh: ACCORD_ZH[en] || en }))
})

const filtered = computed(() => {
  let arr = ITEMS
  if (gender.value !== 'all') arr = arr.filter((x) => x.g === gender.value)
  if (accord.value) arr = arr.filter((x) => (x.ae || []).includes(accord.value))
  const kw = q.value.trim().toLowerCase()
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

// 筛选条件变化：回到第一页
watch([q, gender, accord, sort], () => { limit.value = PAGE })

// 状态 → URL（replace，不污染返回栈）
let syncing = false
watch([q, gender, accord, sort, limit], () => {
  if (syncing || route.name !== 'catalog') return
  const query = {}
  if (q.value.trim()) query.q = q.value.trim()
  if (gender.value !== 'all') query.g = gender.value
  if (accord.value) query.a = accord.value
  if (sort.value !== 'hot') query.s = sort.value
  if (limit.value > PAGE) query.n = String(limit.value)
  const same = JSON.stringify(query) === JSON.stringify(Object.fromEntries(Object.entries(route.query).map(([k, v]) => [k, str(v)])))
  if (!same) router.replace({ name: 'catalog', query })
})

// URL → 状态（外部链接、首页跳转带 ?q=、浏览器前进后退）
watch(() => route.query, (qy) => {
  if (route.name !== 'catalog') return
  const next = fromQuery(qy)
  syncing = true
  q.value = next.q
  gender.value = next.gender
  accord.value = next.accord
  sort.value = next.sort
  limit.value = next.limit
  syncing = false
}, { deep: true })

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
  border: 1px solid var(--line); border-radius: 14px; padding: 0 12px; height: 48px;
  box-shadow: 0 4px 14px rgba(33, 48, 38, .04);
}
.search-box > svg { color: var(--muted); flex-shrink: 0; }
.search-box input { flex: 1; min-width: 0; border: 0; outline: none; background: transparent; font-size: 15px; color: var(--ink); }
.search-box input::placeholder { color: var(--muted); }
.clear { margin-right: -12px; color: var(--muted); font-size: 13px; }
.gender-tabs { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; background: #f0ece3; padding: 4px; border-radius: 13px; margin-top: 12px; }
.gender-tabs button { border: 0; background: transparent; min-height: 44px; padding: 0; border-radius: 10px; font-size: 13px; color: var(--muted); cursor: pointer; transition: all .15s; }
.gender-tabs button.on { background: var(--paper); color: var(--forest); font-weight: 600; box-shadow: 0 2px 8px rgba(33, 48, 38, .08); }
.accord-scroll { display: flex; gap: 8px; overflow-x: auto; margin: 10px -16px 0; padding: 4px 16px 6px; }
.achip { position: relative; flex: 0 0 auto; border: 1px solid var(--line); background: var(--paper); color: var(--soft-text); font-size: 13px; min-height: 36px; padding: 0 13px; border-radius: 999px; cursor: pointer; white-space: nowrap; }
.achip:after { content: ''; position: absolute; inset: -4px 0; }
.achip.on { background: var(--forest); border-color: var(--forest); color: #fff; }
.sort-row { display: flex; align-items: center; justify-content: space-between; margin: 6px 2px 6px; }
.result-count { font-size: 12px; color: var(--muted); }
.sorts { display: flex; gap: 4px; }
.sorts button { border: 0; background: transparent; font-size: 13px; color: var(--muted); min-height: 44px; min-width: 48px; padding: 0; border-radius: 999px; cursor: pointer; }
.sorts button span { display: inline-block; padding: 5px 10px; border-radius: 999px; }
.sorts button.on { color: var(--forest); font-weight: 600; }
.sorts button.on span { background: var(--forest-soft); }
.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 11px; }
.empty { text-align: center; padding: 44px 20px 20px; }
.empty-mark { width: 44px; height: 54px; border: 1px solid var(--gold); border-radius: 50% 50% 44% 44%; display: grid; place-items: center; font-family: var(--serif); color: var(--gold); margin: 0 auto 14px; font-size: 20px; }
.empty h3 { font-family: var(--serif); font-weight: 400; font-size: 20px; margin-bottom: 8px; }
.empty p { font-size: 12px; color: var(--muted); line-height: 1.75; }
.more-btn { margin-top: 16px; font-size: 14px; }
.source-note { text-align: center; font-size: 11px; color: var(--muted); margin-top: 18px; line-height: 1.6; }
</style>