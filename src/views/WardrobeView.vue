<template>
  <div class="topbar">
    <div class="brand">
      <span class="brand-mark">A</span>
      <span class="brand-name">香水库</span>
      <span class="brand-sub">MY WARDROBE</span>
    </div>
    <span class="capsule"><AppIcon name="bottle" /> {{ store.wardrobe.length }} 瓶</span>
  </div>

  <div class="page wardrobe">
    <!-- 空状态 -->
    <section v-if="!ownedItems.length" class="empty-card">
      <div class="empty-art">
        <div class="bottle b1"><i></i></div>
        <div class="bottle b2"><i></i></div>
        <div class="bottle b3"><i></i></div>
      </div>
      <h1 class="serif">记录你<em>已经拥有</em>的香</h1>
      <p>把手上有的香水放进来，配香时会优先从你自己的香里挑；也能直接看基于你的收藏适合再试的香。</p>
      <button class="btn-primary btn-block" @click="openAdd"><AppIcon name="plus" /> 添加我的第一瓶香</button>
      <div class="empty-points">
        <div><b>01</b><span>今日穿搭 × 我的香水库，自动挑香</span></div>
        <div><b>02</b><span>基于已有香，匹配适合再试的下一支</span></div>
        <div><b>03</b><span>登录后同步云端，换设备也在</span></div>
      </div>
    </section>

    <template v-else>
      <!-- 紧凑香调画像 -->
      <section class="insight-hero">
        <div class="ih-top"><span>MY SCENT PROFILE</span><small>{{ insights.total }} 瓶</small></div>
        <h2 class="serif">{{ insights.archetype }}</h2>
        <p class="ih-summary">{{ insights.summary }}</p>
        <div class="ih-tags">
          <span v-for="a in insights.topAccords.slice(0, 3)" :key="a.en">{{ a.zh }} · {{ a.value }}</span>
        </div>
        <div class="ih-actions">
          <button class="ih-btn light" @click="openAdd"><AppIcon name="plus" /> 添加香水</button>
          <router-link to="/" class="ih-btn gold">去配今日穿搭 <AppIcon name="arrow" /></router-link>
        </div>
      </section>

      <!-- 我的香水 -->
      <div class="section-head">
        <div><div class="eyebrow">IN MY WARDROBE</div><h2>我拥有的香水</h2></div>
        <button class="more link-btn" @click="openAdd">＋ 添加</button>
      </div>
      <div class="bottle-grid">
        <article v-for="it in ownedItems" :key="it.k" class="bcard">
          <router-link :to="`/perfume/${it.k}`" class="bmedia">
            <img v-if="it.img" :src="imgUrl(it)" :alt="it.n" loading="lazy" />
            <span v-else>{{ it.n.slice(0, 1) }}</span>
          </router-link>
          <div class="bbody">
            <div class="bbrand">{{ it.b }}</div>
            <router-link :to="`/perfume/${it.k}`" class="bname">{{ it.n }}</router-link>
            <div class="bfoot">
              <span class="bacc">{{ (it.a || []).slice(0, 2).join(' · ') }}</span>
              <button class="bremove" @click="removeWardrobe(it.k)"><AppIcon name="trash" /></button>
            </div>
          </div>
        </article>
      </div>

      <!-- 基于已有香自动匹配 -->
      <template v-if="insights.next?.length">
        <div class="section-head">
          <div><div class="eyebrow">MATCH WITH MY SCENTS</div><h2>基于你的香，适合再试的</h2></div>
        </div>
        <div class="next-list">
          <MatchCard
            v-for="r in insights.next.slice(0, 3)" :key="r.item.k"
            :item="r.item" :match="r.match" :reason="r.reason"
            show-add @add="onAddNext"
          />
        </div>
        <p class="tip">已排除你已有的 {{ ownedItems.length }} 支与「不喜欢」的香，优先从香调互补里挑选。</p>
      </template>
    </template>
  </div>

  <!-- 添加香水弹层 -->
  <transition name="fade">
    <div v-if="showAdd" class="sheet-mask" @click.self="showAdd = false">
      <div class="sheet">
        <div class="sheet-handle"></div>
        <div class="sheet-head">
          <div>
            <div class="eyebrow">ADD TO WARDROBE</div>
            <h3 class="serif">搜索你拥有的香水</h3>
          </div>
          <button class="sheet-close" @click="showAdd = false"><AppIcon name="close" /></button>
        </div>
        <div class="search-box">
          <AppIcon name="search" />
          <input ref="searchInput" v-model.trim="q" placeholder="中文名 / 英文名 / 品牌，如：大地、香奈儿" />
          <button v-if="q" class="clear" @click="q = ''"><AppIcon name="close" /></button>
        </div>
        <div class="sheet-list">
          <div v-for="it in addResults" :key="it.k" class="add-row">
            <router-link :to="`/perfume/${it.k}`" class="add-thumb" @click="showAdd = false">
              <img v-if="it.img" :src="imgUrl(it)" :alt="it.n" loading="lazy" />
              <span v-else>{{ it.n.slice(0, 1) }}</span>
            </router-link>
            <div class="add-info">
              <div class="add-name">{{ it.n }}</div>
              <div class="add-meta">{{ it.b }} · {{ (it.a || []).slice(0, 3).join(' / ') }}</div>
            </div>
            <button v-if="!inWardrobe(it.k)" class="add-cta" @click="onAddInSheet(it)">＋ 加入</button>
            <span v-else class="add-owned"><AppIcon name="check" /> 已拥有</span>
          </div>
          <div v-if="!addResults.length" class="add-empty">没找到这瓶香，换个关键词试试（小程序收录 Top 1000 热门香水）。</div>
        </div>
      </div>
    </div>
  </transition>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import MatchCard from '@/components/MatchCard.vue'
import AppIcon from '@/components/AppIcon.vue'
import { ITEMS, BY_KEY, imgUrl } from '@/data/index.js'
import { buildInsights } from '@/lib/engine.js'
import { store, inWardrobe, addWardrobe, removeWardrobe, toggleDislike } from '@/lib/store.js'

const showAdd = ref(false)
const q = ref('')
const searchInput = ref(null)

const ownedItems = computed(() => store.wardrobe.map((k) => BY_KEY.get(k)).filter(Boolean))
const insights = computed(() => buildInsights(store.wardrobe, store.disliked))

const addResults = computed(() => {
  const kw = q.value.toLowerCase().trim()
  let arr = ITEMS
  if (kw) {
    const tokens = kw.split(/\s+/).filter(Boolean)
    arr = ITEMS.filter((x) => {
      const hay = `${x.n} ${x.e} ${x.b} ${x.be} ${(x.a || []).join(' ')}`.toLowerCase()
      return tokens.every((t) => hay.includes(t))
    })
  }
  return arr.slice(0, 24)
})

function openAdd() {
  q.value = ''
  showAdd.value = true
  nextTick(() => searchInput.value?.focus())
}

function onAddInSheet(it) {
  addWardrobe(it.k)
  if (store.disliked.includes(it.k)) toggleDislike(it.k)
}

function onAddNext(r) {
  if (addWardrobe(r.item.k)) {
    if (store.disliked.includes(r.item.k)) toggleDislike(r.item.k)
  }
}

watch(showAdd, (v) => {
  document.body.style.overflow = v ? 'hidden' : ''
})
</script>

<style scoped>
.wardrobe { padding-top: 4px; }
.empty-card { margin-top: 10px; text-align: center; padding: 6px 4px 0; }
.empty-art { display: flex; justify-content: center; align-items: flex-end; gap: 14px; height: 122px; margin-bottom: 16px; }
.bottle { position: relative; width: 40px; border-radius: 8px 8px 4px 4px; background: linear-gradient(160deg, #3d6350, #1f3a2c); box-shadow: 0 12px 24px rgba(23, 49, 38, .2); }
.bottle i { position: absolute; top: -11px; left: 50%; transform: translateX(-50%); width: 16px; height: 11px; background: var(--gold); border-radius: 3px 3px 0 0; }
.bottle.b1 { height: 78px; background: linear-gradient(160deg, #c7a26b, #8f6f3e); }
.bottle.b2 { height: 108px; }
.bottle.b3 { height: 62px; background: linear-gradient(160deg, #e0b1a8, #b5766a); }
.empty-card h1 { font-size: 27px; font-weight: 400; margin-bottom: 10px; }
.empty-card h1 em { font-style: italic; color: var(--forest); }
.empty-card > p { font-size: 12px; line-height: 1.8; color: var(--muted); margin-bottom: 20px; padding: 0 6px; }
.empty-piece { display: none; }
.empty-points { margin-top: 22px; display: grid; gap: 8px; text-align: left; }
.empty-points > div { display: flex; align-items: center; gap: 10px; background: var(--paper); border: 1px solid var(--line); border-radius: 13px; padding: 11px 13px; }
.empty-points b { font-family: var(--serif); font-size: 14px; color: var(--gold); font-weight: 400; }
.empty-points span { font-size: 12px; color: var(--soft-text); }

.insight-hero { margin-top: 8px; background: var(--forest); color: #fff; border-radius: 22px; padding: 18px 16px 16px; position: relative; overflow: hidden; }
.insight-hero:before { content: ''; position: absolute; width: 170px; height: 170px; border: 1px solid rgba(255, 255, 255, .1); border-radius: 50%; right: -60px; top: -50px; }
.ih-top { display: flex; justify-content: space-between; font-size: 9px; letter-spacing: .16em; color: #b6c6ba; position: relative; }
.ih-top small { letter-spacing: 0; }
.insight-hero h2 { font-size: 26px; font-weight: 400; margin: 10px 0 6px; position: relative; }
.ih-summary { font-size: 11px; line-height: 1.7; color: #c3d0c7; margin-bottom: 12px; position: relative; }
.ih-tags { display: flex; flex-wrap: wrap; gap: 6px; position: relative; }
.ih-tags span { font-size: 10px; color: #e5d8ba; background: rgba(255, 255, 255, .1); border: 1px solid rgba(255, 255, 255, .14); border-radius: 999px; padding: 4px 9px; }
.ih-actions { display: flex; gap: 8px; margin-top: 16px; position: relative; }
.ih-btn { flex: 1; height: 40px; border-radius: 12px; display: flex; align-items: center; justify-content: center; gap: 5px; font-size: 12px; cursor: pointer; border: 0; }
.ih-btn.light { background: rgba(255, 255, 255, .12); color: #fff; border: 1px solid rgba(255, 255, 255, .2); }
.ih-btn.gold { background: #e8d3a4; color: #3c2f16; font-weight: 500; }

.bottle-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 11px; }
.bcard { background: var(--paper); border: 1px solid var(--line); border-radius: 16px; overflow: hidden; display: flex; flex-direction: column; }
.bmedia { display: block; aspect-ratio: 1 / .95; background: #f2eee5; overflow: hidden; }
.bmedia img { width: 100%; height: 100%; object-fit: cover; }
.bmedia span { width: 100%; height: 100%; display: grid; place-items: center; background: linear-gradient(140deg, #d9cbb8, #8f7a5e); color: #fff; font-family: var(--serif); font-size: 32px; }
.bbody { padding: 9px 10px 9px; display: flex; flex-direction: column; flex: 1; }
.bbrand { font-size: 10px; color: var(--muted); }
.bname { font-family: var(--serif); font-size: 15px; margin: 2px 0 8px; line-height: 1.3; }
.bfoot { margin-top: auto; display: flex; align-items: center; justify-content: space-between; gap: 6px; padding-top: 7px; border-top: 1px dashed var(--line); }
.bacc { font-size: 9px; color: var(--forest); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bremove { border: 0; background: none; color: #a8aca4; padding: 2px; cursor: pointer; font-size: 13px; flex-shrink: 0; }
.bremove:active { color: var(--danger); }

.next-list { display: grid; gap: 10px; }
.tip { font-size: 10px; color: var(--muted); line-height: 1.6; margin-top: 10px; text-align: center; }

.sheet-mask { position: fixed; inset: 0; z-index: 100; background: rgba(20, 26, 22, .45); display: flex; align-items: flex-end; justify-content: center; }
.sheet {
  width: 100%; max-width: 480px; max-height: 84dvh; background: var(--app); border-radius: 24px 24px 0 0;
  padding: 8px 16px calc(16px + env(safe-area-inset-bottom)); display: flex; flex-direction: column;
}
.sheet-handle { width: 36px; height: 4px; border-radius: 4px; background: #d6d1c5; margin: 0 auto 10px; flex-shrink: 0; }
.sheet-head { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 12px; }
.sheet-head h3 { font-size: 21px; font-weight: 400; margin-top: 3px; }
.sheet-close { width: 30px; height: 30px; border-radius: 50%; border: 1px solid var(--line); background: var(--paper); display: grid; place-items: center; cursor: pointer; }
.sheet .search-box { display: flex; align-items: center; gap: 8px; background: var(--paper); border: 1px solid var(--line); border-radius: 13px; padding: 0 12px; height: 42px; flex-shrink: 0; }
.sheet .search-box > svg { color: var(--muted); flex-shrink: 0; }
.sheet .search-box input { flex: 1; min-width: 0; border: 0; outline: none; background: transparent; font-size: 13px; }
.sheet .clear { border: 0; background: #f0ede5; color: var(--muted); width: 20px; height: 20px; border-radius: 50%; display: grid; place-items: center; padding: 0; font-size: 11px; }
.sheet-list { margin-top: 10px; overflow-y: auto; flex: 1; display: grid; gap: 8px; padding-bottom: 4px; }
.add-row { display: flex; align-items: center; gap: 10px; background: var(--paper); border: 1px solid var(--line); border-radius: 14px; padding: 8px; }
.add-thumb { width: 42px; height: 52px; border-radius: 9px; overflow: hidden; background: #f2eee5; flex-shrink: 0; display: grid; place-items: center; }
.add-thumb img { width: 100%; height: 100%; object-fit: cover; }
.add-thumb span { font-family: var(--serif); font-size: 18px; color: #fff; width: 100%; height: 100%; display: grid; place-items: center; background: linear-gradient(140deg, #d9cbb8, #8f7a5e); }
.add-info { flex: 1; min-width: 0; }
.add-name { font-family: var(--serif); font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.add-meta { font-size: 10px; color: var(--muted); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.add-cta { border: 1px solid var(--forest); background: transparent; color: var(--forest); font-size: 11px; padding: 5px 10px; border-radius: 999px; cursor: pointer; white-space: nowrap; }
.add-cta:active { background: var(--forest); color: #fff; }
.add-owned { display: inline-flex; align-items: center; gap: 3px; font-size: 10px; color: var(--muted); white-space: nowrap; }
.add-owned svg { width: 11px; height: 11px; }
.add-empty { text-align: center; font-size: 12px; color: var(--muted); padding: 26px 10px; }
</style>