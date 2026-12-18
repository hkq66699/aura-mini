<template>
  <div class="topbar">
    <div class="brand">
      <span class="brand-mark">A</span>
      <span class="brand-name">AURA</span>
      <span class="brand-sub">香氛</span>
    </div>
    <router-link to="/wardrobe" class="capsule">
      <AppIcon name="bottle" /> 香水库 {{ store.wardrobe.length }}
    </router-link>
  </div>

  <div class="page">
    <!-- Hero：唯一主入口 -->
    <section class="hero">
      <div class="hero-bg"></div>
      <div class="eyebrow">今日配香</div>
      <h1 class="hero-title">今天穿什么，<br /><em>就配什么香。</em></h1>
      <p class="hero-sub">拍一张今日穿搭，AURA 从你的香水库和 1,000 支真实香水里，挑出最合拍的三支。</p>
      <div class="hero-actions">
        <button class="btn-gold hero-cta" :disabled="analyzing" @click="pickPhoto">
          <AppIcon name="camera" /> {{ analyzing ? '正在识别…' : (photo ? '换一张穿搭照' : '拍照识穿搭') }}
        </button>
        <input ref="fileInput" type="file" accept="image/*" hidden @change="onPick" />
      </div>
      <button class="manual-link" @click="scrollToManual">
        不方便拍照？用标签手动配香 {{ homeState.manualOpen ? '↑' : '→' }}
      </button>

      <!-- 识图中 / 识图结果 -->
      <div v-if="photo" class="photo-box" :class="{ scanning: analyzing }">
        <div class="photo-thumb">
          <img v-if="photo.thumb" :src="photo.thumb" alt="穿搭预览" />
          <div v-else class="photo-ph"><AppIcon name="camera" /></div>
          <i v-if="analyzing" class="scan-line"></i>
        </div>
        <div class="photo-info">
          <b :class="{ warn: photo.state === 'fallback' }">{{ photo.title }}</b>
          <span v-if="analyzing">
            {{ elapsed < 15 ? `预计 10–20 秒 · 已等待 ${elapsed} 秒` : `网络较慢，已等待 ${elapsed} 秒，可以继续等，也可以改用标签` }}
          </span>
          <span v-else>{{ photo.msg }}</span>
          <div v-if="analyzing" class="photo-actions">
            <button class="photo-act" @click="cancelVision">取消</button>
            <button v-if="elapsed >= 15" class="photo-act strong" @click="cancelVision(true)">改用标签配香</button>
          </div>
        </div>
        <button v-if="!analyzing" class="photo-reset icon-btn" aria-label="移除照片" @click="clearPhoto"><AppIcon name="close" /></button>
      </div>
    </section>

    <!-- 一键速配：一行轻量 chips（UI-03） -->
    <div class="quick-row">
      <span class="quick-label">或一键速配</span>
      <div class="quick-chips no-scrollbar">
        <button
          v-for="p in PRESETS" :key="p.id"
          class="chip quick-chip" :class="{ on: homeState.presetId === p.id && homeState.source === 'preset' }"
          @click="runPreset(p)"
        >{{ p.name }}</button>
      </div>
    </div>

    <!-- 识图降级引导 -->
    <div v-if="homeState.fallback && !analyzing" class="fallback-card">
      <b>{{ homeState.fallback.title || '已切换为标签配香' }}</b>
      <p>{{ homeState.fallback.message }}</p>
      <div class="fallback-actions">
        <button class="btn-primary fb-btn" @click="scrollToManual">用标签配香</button>
        <button class="btn-ghost fb-btn" @click="homeState.fallback = null">知道了</button>
      </div>
    </div>

    <!-- 结果 -->
    <section v-if="result" ref="resultEl" class="result-wrap">
      <div class="result-head">
        <div>
          <div class="eyebrow">{{ sourceLabel }}</div>
          <h2 class="serif">今天的配香结果</h2>
        </div>
        <button class="link-btn" @click="resetResult">重新配香 ↻</button>
      </div>

      <div class="profile-brief card">
        <p class="brief-quote">“{{ result.profile.outfit_summary }}”</p>
        <div class="chips">
          <span class="pill">{{ result.profile.style.primary }}</span>
          <span v-for="s in result.profile.style.secondary || []" :key="s" class="pill grey">{{ s }}</span>
          <span class="pill gold">{{ result.profile.colors.palette }} · {{ result.profile.colors.tone }}</span>
          <span class="pill grey">{{ result.profile.season }}</span>
          <span v-for="o in result.profile.occasions" :key="o" class="pill grey">{{ o }}</span>
          <span v-for="m in result.profile.mood_keywords" :key="m" class="pill grey">{{ m }}</span>
        </div>
        <p class="conf-note">
          契合度按穿搭与香调的实际重合程度分为「高契合 / 较契合 / 可以一试」，不同场景之间可直接比较。
          <template v-if="result.profile.source === 'vision'">AI 只读穿搭，不识别长相与身份。</template>
        </p>
      </div>

      <template v-if="result.owned.length">
        <div class="sub-title"><span>① 从我的香水库里挑</span><small>{{ store.wardrobe.length }} 瓶里最合适</small></div>
        <div class="match-list">
          <MatchCard v-for="r in result.owned" :key="'o-' + r.item.k" :item="r.item" :fit="r.fit" :reason="r.reason" owned />
        </div>
        <div class="sub-title"><span>② 香水库还差一点？全库补这 3 支</span></div>
      </template>

      <div class="match-list">
        <MatchCard
          v-for="r in result.catalog" :key="'c-' + r.item.k"
          :item="r.item" :fit="r.fit" :reason="r.reason" :explore="r.explore" :taste="r.taste"
          :owned="inWardrobe(r.item.k)" show-add @add="onAdd"
        />
      </div>

      <router-link v-if="!store.wardrobe.length" to="/wardrobe" class="wardrobe-hint">
        <AppIcon name="bottle" />
        <span>把已有香水放进香水库，AURA 会优先从你自己的香里挑 →</span>
      </router-link>
    </section>

    <!-- 手动标签（兜底入口，默认折叠） -->
    <section v-if="homeState.manualOpen" id="manual-panel" ref="manualPanel" class="manual card">
      <div class="manual-head">
        <div>
          <div class="eyebrow">标签配香</div>
          <h2 class="serif">用标签手动配香</h2>
        </div>
        <div class="manual-head-actions">
          <button class="link-btn underline" @click="resetTags">重置</button>
          <button class="link-btn" @click="homeState.manualOpen = false">收起</button>
        </div>
      </div>

      <div class="field">
        <label>主风格 <i>选 1 个</i></label>
        <div class="chips">
          <button v-for="s in STYLES" :key="s" class="chip" :class="{ on: tags.style === s }" @click="tags.style = s">{{ s }}</button>
        </div>
      </div>

      <div class="field">
        <label>配色气质</label>
        <div class="chips">
          <button v-for="p in PALETTES" :key="p" class="chip subtle" :class="{ on: tags.palette === p }" @click="tags.palette = p">{{ p }}</button>
        </div>
      </div>

      <div class="field">
        <label>场合 <i>1-2 个</i></label>
        <div class="chips">
          <button v-for="o in OCCASIONS" :key="o" class="chip subtle" :class="{ on: tags.occasions.includes(o) }" @click="toggleTag(tags.occasions, o, 2, true)">{{ o }}</button>
        </div>
      </div>

      <details class="more-tags">
        <summary>更多标签：季节 / 气质 / 材质 / 正式度（可选）</summary>
        <div class="field">
          <label>季节体感</label>
          <div class="chips">
            <button v-for="s in SEASONS" :key="s" class="chip subtle" :class="{ on: tags.season === s }" @click="tags.season = s">{{ s }}</button>
          </div>
        </div>
        <div class="field">
          <label>气质关键词 <i>最多 3 个</i></label>
          <div class="chips">
            <button v-for="m in MOODS" :key="m" class="chip subtle" :class="{ on: tags.moods.includes(m) }" @click="toggleTag(tags.moods, m, 3)">{{ m }}</button>
          </div>
        </div>
        <div class="field">
          <label>冷暖色调</label>
          <div class="chips">
            <button v-for="t in TONES" :key="t" class="chip subtle" :class="{ on: tags.tone === t }" @click="tags.tone = t">{{ t }}</button>
          </div>
        </div>
        <div class="field">
          <label>材质 <i>最多 3 个</i></label>
          <div class="chips">
            <button v-for="m in MATERIALS" :key="m" class="chip subtle" :class="{ on: tags.materials.includes(m) }" @click="toggleTag(tags.materials, m, 3)">{{ m }}</button>
          </div>
        </div>
        <div class="field">
          <label>正式度</label>
          <div class="chips">
            <button v-for="f in 5" :key="f" class="chip subtle" :class="{ on: tags.formality === f }" @click="tags.formality = f">{{ f }} · {{ FORMALITY_LABELS[f - 1] }}</button>
          </div>
        </div>
      </details>

      <button class="btn-primary btn-block" @click="runManual">按这组标签配香 <AppIcon name="arrow" /></button>
    </section>

    <!-- 热门香 -->
    <template v-if="!result">
      <div class="section-head">
        <div><div class="eyebrow">大家在看</div><h2>大家最近在找的香</h2></div>
        <router-link to="/catalog" class="more">全部香库 <AppIcon name="arrow" /></router-link>
      </div>
      <div class="trend-grid">
        <PerfumeCard v-for="it in trending" :key="it.k" :item="it" :owned="inWardrobe(it.k)" />
      </div>
    </template>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import PerfumeCard from '@/components/PerfumeCard.vue'
import MatchCard from '@/components/MatchCard.vue'
import AppIcon from '@/components/AppIcon.vue'
import { ITEMS, BY_KEY } from '@/data/index.js'
import {
  STYLES, PALETTES, TONES, SEASONS, OCCASIONS, MATERIALS, MOODS, FORMALITY_LABELS,
  PRESETS, defaultManualProfile, matchProfile,
} from '@/lib/engine.js'
import { store, addWardrobe, inWardrobe, toast } from '@/lib/store.js'
import { auth } from '@/lib/auth.js'
import { analyzeOutfitWithVision, compressOutfitImage } from '@/lib/vision.js'
import { homeState, clearHomeResult } from '@/lib/homeState.js'

defineOptions({ name: 'HomeView' })

const fileInput = ref(null)
const manualPanel = ref(null)
const resultEl = ref(null)
const analyzing = ref(false)
const elapsed = ref(0)
let visionCtrl = null
let elapsedTimer = null
let cancelToManual = false

const photo = computed(() => homeState.photo)
const trending = ITEMS.slice(0, 6)

const d = defaultManualProfile()
const tags = reactive(homeState.tags ? JSON.parse(JSON.stringify(homeState.tags)) : {
  style: d.style.primary,
  palette: d.colors.palette,
  tone: d.colors.tone,
  season: d.season,
  occasions: [...d.occasions],
  formality: d.formality,
  materials: [],
  moods: [],
})
watch(tags, (v) => { homeState.tags = JSON.parse(JSON.stringify(v)) }, { deep: true })

// ---------------------------------------------------------------- 结果：画像 + 快照
// 快照记录生成结果时的香水库 / 不喜欢签名；返回或刷新时签名不变就原样展示，
// 只有用户真的改了香水库或标了不喜欢，才按新偏好重算（「不喜欢」即时生效）。
const prefSig = computed(() => `${[...store.wardrobe].sort().join(',')}|${[...store.disliked].sort().join(',')}`)

function compute(profile) {
  const res = matchProfile(profile, { ownedKeys: store.wardrobe, dislikedKeys: store.disliked, likedKeys: auth.liked })
  const pack = (r) => ({ k: r.item.k, fit: r.fit, reason: r.reason, explore: !!r.explore, taste: !!r.taste })
  homeState.snapshot = { sig: prefSig.value, owned: res.owned.map(pack), catalog: res.catalog.map(pack) }
}

watch(prefSig, (sig) => {
  if (homeState.profile && homeState.snapshot && homeState.snapshot.sig !== sig) compute(homeState.profile)
}, { immediate: true })

const result = computed(() => {
  const s = homeState.snapshot
  if (!homeState.profile || !s) return null
  const unpack = (arr) => arr.map((r) => ({ ...r, item: BY_KEY.get(r.k) })).filter((r) => r.item)
  return { profile: homeState.profile, source: homeState.source, owned: unpack(s.owned), catalog: unpack(s.catalog) }
})

const sourceLabel = computed(() => ({ vision: 'AI 识图配香', manual: '标签配香', preset: '一键速配' }[homeState.source] || '配香结果'))

function applyProfile(profile, source, presetId = '') {
  homeState.profile = profile
  homeState.source = source
  homeState.presetId = presetId
  homeState.at = Date.now()
  compute(profile)
  nextTick(() => resultEl.value?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
}

// ---------------------------------------------------------------- 拍照识图
function pickPhoto() {
  if (analyzing.value) return
  fileInput.value?.click()
}

function clearPhoto() {
  homeState.photo = null
  if (fileInput.value) fileInput.value.value = ''
}

function startTimer() {
  elapsed.value = 0
  clearInterval(elapsedTimer)
  elapsedTimer = setInterval(() => { elapsed.value++ }, 1000)
}

function stopTimer() {
  clearInterval(elapsedTimer)
  elapsedTimer = null
}

async function onPick(e) {
  const f = e.target.files?.[0]
  e.target.value = ''
  if (!f) return
  if (!f.type.startsWith('image/')) { toast('请选择图片文件'); return }
  if (f.size > 15 * 1024 * 1024) { toast('图片超过 15MB，请换一张小一点的'); return }
  homeState.fallback = null
  let thumb = ''
  try { thumb = await compressOutfitImage(f, 220) } catch (err) { /* 缩略图失败不影响识图 */ }
  homeState.photo = { thumb, state: 'reading', title: 'AI 正在读取穿搭…', msg: '' }
  analyzing.value = true
  cancelToManual = false
  startTimer()
  visionCtrl = new AbortController()
  const res = await analyzeOutfitWithVision(f, store.settings, { signal: visionCtrl.signal })
  visionCtrl = null
  analyzing.value = false
  stopTimer()
  if (res.ok && res.profile) {
    homeState.photo = { thumb, state: 'ok', title: '已识别今日穿搭', msg: res.profile.outfit_summary }
    applyProfile(res.profile, 'vision')
    return
  }
  if (res.cancelled) {
    homeState.photo = { thumb, state: 'fallback', title: '已取消识图', msg: '可以重新拍一张，或者用下面的标签配香' }
    if (cancelToManual) scrollToManual()
    return
  }
  homeState.photo = { thumb, state: 'fallback', title: '这次没能识图', msg: res.message }
  homeState.fallback = { reason: res.reason, title: '已为你切换到标签配香', message: res.message }
  scrollToManual()
}

function cancelVision(toManual = false) {
  cancelToManual = toManual === true
  visionCtrl?.abort()
}

function scrollToManual() {
  homeState.manualOpen = true
  nextTick(() => manualPanel.value?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
}

// ---------------------------------------------------------------- 速配 / 手动
function runPreset(p) {
  homeState.fallback = null
  clearPhoto()
  applyProfile(p.profile, 'preset', p.id)
}

function runManual() {
  homeState.fallback = null
  clearPhoto()
  const profile = {
    style: { primary: tags.style, secondary: [] },
    colors: { palette: tags.palette, tone: tags.tone },
    season: tags.season,
    occasions: tags.occasions.length ? [...tags.occasions] : ['休闲'],
    formality: tags.formality,
    materials: [...tags.materials],
    mood_keywords: [...tags.moods],
    outfit_summary: `${tags.style} · ${tags.palette} · ${tags.occasions.join('/') || '日常'} · ${tags.season}穿搭`,
    source: 'manual',
  }
  homeState.manualOpen = false
  applyProfile(profile, 'manual')
}

function onAdd(item) {
  addWardrobe(item.k) // 香水库变化会触发签名变化并自动重算
}

function resetResult() {
  clearHomeResult()
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

function toggleTag(list, val, max, keepOne = false) {
  const i = list.indexOf(val)
  if (i >= 0) {
    if (keepOne && list.length <= 1) { toast('至少保留 1 个'); return }
    list.splice(i, 1)
  } else {
    if (list.length >= max) { toast(`最多选 ${max} 个`); return }
    list.push(val)
  }
}

function resetTags() {
  const def = defaultManualProfile()
  Object.assign(tags, {
    style: def.style.primary, palette: def.colors.palette, tone: def.colors.tone,
    season: def.season, occasions: [...def.occasions], formality: def.formality,
    materials: [], moods: [],
  })
}

onBeforeUnmount(() => {
  visionCtrl?.abort()
  stopTimer()
})
</script>

<style scoped>
.hero { position: relative; margin-top: 8px; padding: 24px 20px 20px; border-radius: 24px; background: var(--forest); color: #fff; overflow: hidden; }
.hero-bg { position: absolute; width: 220px; height: 220px; border: 1px solid rgba(255, 255, 255, .12); border-radius: 50%; right: -80px; top: -60px; }
.hero-bg:after { content: ''; position: absolute; width: 100px; height: 100px; border-radius: 50%; background: rgba(179, 149, 97, .28); right: 40px; top: 70px; filter: blur(2px); }
.hero .eyebrow { color: #e3cfa5; }
.hero-title { font-family: var(--serif); font-size: 34px; font-weight: 400; line-height: 1.22; letter-spacing: -.01em; margin: 8px 0 10px; position: relative; }
.hero-title em { font-style: italic; color: #e3cfa5; }
.hero-sub { font-size: 13px; line-height: 1.75; color: #d3ded6; max-width: 310px; position: relative; }
.hero-actions { display: flex; gap: 9px; margin-top: 18px; position: relative; flex-wrap: wrap; }
.hero-actions .hero-cta { background: #e8d3a4; border-color: #e8d3a4; color: #3c2f16; padding: 12px 22px; border-radius: 13px; font-size: 15px; min-height: 48px; }
.hero-actions .hero-cta:disabled { opacity: .75; }
.manual-link { position: relative; margin-top: 6px; border: 0; background: transparent; color: #e6d4ac; font-size: 13px; padding: 0; min-height: 44px; cursor: pointer; letter-spacing: .01em; }

.photo-box { position: relative; display: flex; gap: 12px; align-items: flex-start; margin-top: 10px; background: rgba(255, 255, 255, .1); border: 1px solid rgba(255, 255, 255, .16); border-radius: 16px; padding: 10px; }
.photo-thumb { position: relative; width: 64px; height: 80px; border-radius: 10px; overflow: hidden; background: rgba(255, 255, 255, .2); flex-shrink: 0; }
.photo-thumb img { width: 100%; height: 100%; object-fit: cover; }
.photo-ph { width: 100%; height: 100%; display: grid; place-items: center; font-size: 22px; color: #e3cfa5; }
.scan-line {
  position: absolute; left: 0; right: 0; height: 26px; top: -26px;
  background: linear-gradient(180deg, rgba(232, 211, 164, 0), rgba(232, 211, 164, .65), rgba(232, 211, 164, 0));
  animation: scan 1.6s ease-in-out infinite;
}
@keyframes scan { 0% { top: -26px; } 100% { top: 100%; } }
.photo-box.scanning { border-color: rgba(232, 211, 164, .55); }
.photo-info { min-width: 0; flex: 1; padding-right: 36px; }
.photo-box.scanning .photo-info { padding-right: 0; }
.photo-info b { display: block; font-size: 14px; font-weight: 500; margin-bottom: 3px; }
.photo-info b.warn { color: #f4d2a2; }
.photo-info span { display: block; font-size: 12px; line-height: 1.6; color: #d3ded6; }
.photo-actions { display: flex; gap: 8px; margin-top: 6px; flex-wrap: wrap; }
.photo-act { min-height: 36px; padding: 0 14px; border-radius: 999px; border: 1px solid rgba(255, 255, 255, .35); background: transparent; color: #fff; font-size: 13px; cursor: pointer; position: relative; }
.photo-act:after { content: ''; position: absolute; inset: -4px 0; }
.photo-act.strong { background: #e8d3a4; border-color: #e8d3a4; color: #3c2f16; }
.photo-reset { position: absolute; right: 2px; top: 2px; color: #fff; }

.quick-row { display: flex; align-items: center; gap: 10px; margin-top: 14px; }
.quick-label { flex-shrink: 0; font-size: 12px; color: var(--muted); }
.quick-chips { display: flex; gap: 8px; overflow-x: auto; padding: 4px 16px 4px 2px; margin-right: -16px; }
.quick-chip { flex: 0 0 auto; white-space: nowrap; }

.fallback-card { margin-top: 14px; padding: 14px; border-radius: 16px; background: #fbf3e6; border: 1px solid rgba(179, 149, 97, .35); }
.fallback-card b { display: block; font-size: 14px; color: #6b4f1f; margin-bottom: 4px; }
.fallback-card p { font-size: 13px; line-height: 1.65; color: var(--soft-text); }
.fallback-actions { display: flex; gap: 8px; margin-top: 10px; }
.fb-btn { flex: 1; min-height: 44px; padding: 10px 12px; font-size: 14px; border-radius: 12px; }

.result-wrap { margin-top: 22px; scroll-margin-top: 62px; }
.result-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 10px; margin-bottom: 12px; }
.result-head h2 { font-size: 23px; font-weight: 400; margin-top: 4px; }
.profile-brief { padding: 14px 14px 13px; margin-bottom: 16px; }
.brief-quote { font-family: var(--serif); font-size: 15px; line-height: 1.65; margin-bottom: 10px; }
.profile-brief .chips { gap: 6px; }
.conf-note { font-size: 12px; line-height: 1.6; color: var(--muted); margin-top: 10px; }
.sub-title { display: flex; align-items: baseline; justify-content: space-between; margin: 18px 2px 9px; }
.sub-title span { font-family: var(--serif); font-size: 17px; }
.sub-title small { font-size: 12px; color: var(--muted); }
.match-list { display: grid; gap: 10px; }
.wardrobe-hint {
  display: flex; align-items: center; gap: 9px; margin-top: 14px; padding: 12px 14px; min-height: 48px;
  background: var(--gold-soft); border: 1px solid rgba(179, 149, 97, .28); border-radius: 14px;
  font-size: 13px; line-height: 1.55; color: #6d5730;
}
.wardrobe-hint svg { flex-shrink: 0; font-size: 16px; }

.manual { margin-top: 22px; padding: 18px 16px 16px; scroll-margin-top: 62px; }
.manual-head { display: flex; align-items: flex-start; justify-content: space-between; margin-bottom: 14px; }
.manual-head h2 { font-size: 21px; font-weight: 400; margin-top: 4px; }
.manual-head-actions { display: flex; align-items: center; gap: 4px; margin-top: -8px; }
.field { margin-bottom: 14px; }
.field label { display: flex; align-items: baseline; gap: 6px; font-size: 13px; font-weight: 600; margin-bottom: 8px; }
.field label i { font-style: normal; font-weight: 400; font-size: 12px; color: var(--muted); }
.field .chips { gap: 8px 6px; }
.more-tags { margin: 2px 0 16px; border-top: 1px dashed var(--line); padding-top: 4px; }
.more-tags summary { font-size: 13px; color: var(--forest); cursor: pointer; min-height: 44px; display: flex; align-items: center; }
.more-tags[open] summary { margin-bottom: 8px; }
.trend-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 11px; }
</style>
