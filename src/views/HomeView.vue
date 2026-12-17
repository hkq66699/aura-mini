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
    <!-- Hero -->
    <section class="hero">
      <div class="hero-bg"></div>
      <div class="eyebrow">TODAY'S SCENT MATCH</div>
      <h1 class="hero-title">今天穿什么，<br /><em>就配什么香。</em></h1>
      <p class="hero-sub">拍一张今日穿搭，AURA 从你的香水库和 1,000 支真实香水里，挑出最合拍的三支。</p>
      <div class="hero-actions">
        <button class="btn-gold" @click="pickPhoto"><AppIcon name="camera" /> 拍照识穿搭</button>
        <input ref="fileInput" type="file" accept="image/*" hidden @change="onPick" />
      </div>
      <button class="manual-link" @click="scrollToManual">
        不方便拍照？用标签手动配香 {{ manualOpen ? '↑' : '→' }}
      </button>
      <div v-if="preview" class="photo-box">
        <img :src="preview" alt="穿搭预览" />
        <div class="photo-info">
          <b :class="{ warn: photoState === 'fallback' }">{{ photoTitle }}</b>
          <span>{{ photoMsg }}</span>
        </div>
        <button class="photo-reset" @click="clearPhoto"><AppIcon name="close" /></button>
      </div>
    </section>

    <!-- 速配 -->
    <div class="section-head">
      <div><div class="eyebrow">ONE TAP MATCH</div><h2>今日速配</h2></div>
    </div>
    <div class="presets no-scrollbar">
      <button
        v-for="p in PRESETS" :key="p.id"
        class="preset" :class="{ on: activePreset === p.id }"
        @click="runPreset(p)"
      >
        <span class="preset-emoji">{{ p.emoji }}</span>
        <b>{{ p.name }}</b>
        <small>{{ p.desc }}</small>
      </button>
    </div>

    <!-- 结果 -->
    <section v-if="result" class="result-wrap">
      <div class="result-head">
        <div>
          <div class="eyebrow">{{ result.source === 'vision' ? 'AI OUTFIT MATCH' : 'SCENT MATCH' }}</div>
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
        <p v-if="result.profile.source === 'vision' && result.profile.confidence" class="conf-note">
          AI 识图置信度 {{ Math.round(result.profile.confidence * 100) }}% · 不识别长相与身份
        </p>
      </div>

      <template v-if="result.owned.length">
        <div class="sub-title"><span>① 从我的香水库里挑</span><small>{{ store.wardrobe.length }} 瓶里最合适</small></div>
        <div class="match-list">
          <MatchCard v-for="r in result.owned" :key="'o-' + r.item.k" :item="r.item" :match="r.match" :reason="r.reason" owned />
        </div>
        <div class="sub-title"><span>② 香水库还差一点？全库补这 3 支</span></div>
      </template>

      <div class="match-list">
        <MatchCard
          v-for="r in result.catalog" :key="'c-' + r.item.k"
          :item="r.item" :match="r.match" :reason="r.reason"
          :owned="inWardrobe(r.item.k)" show-add @add="onAdd"
        />
      </div>

      <router-link v-if="result.profile.source !== 'vision' || !store.wardrobe.length" to="/wardrobe" class="wardrobe-hint">
        <AppIcon name="bottle" />
        <span>把已有香水放进香水库，AURA 会优先从你自己的香里挑 →</span>
      </router-link>
    </section>

    <!-- 手动标签（兜底入口，默认折叠） -->
    <section v-if="manualOpen" id="manual-panel" ref="manualPanel" class="manual card">
      <div class="manual-head">
        <div>
          <div class="eyebrow">MANUAL FALLBACK</div>
          <h2 class="serif">用标签手动配香</h2>
        </div>
        <div class="manual-head-actions">
          <button class="link-btn underline" @click="resetTags">重置</button>
          <button class="link-btn" @click="manualOpen = false">收起</button>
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
        <div><div class="eyebrow">MOST LOVED</div><h2>大家最近在找的香</h2></div>
        <router-link to="/catalog" class="more">全部香库 <AppIcon name="arrow" /></router-link>
      </div>
      <div class="trend-grid">
        <PerfumeCard v-for="it in trending" :key="it.k" :item="it" :owned="inWardrobe(it.k)" />
      </div>
    </template>
  </div>
</template>

<script setup>
import { nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import PerfumeCard from '@/components/PerfumeCard.vue'
import MatchCard from '@/components/MatchCard.vue'
import AppIcon from '@/components/AppIcon.vue'
import { ITEMS, imgUrl } from '@/data/index.js'
import {
  STYLES, PALETTES, TONES, SEASONS, OCCASIONS, MATERIALS, MOODS, FORMALITY_LABELS,
  PRESETS, defaultManualProfile, matchProfile,
} from '@/lib/engine.js'
import { store, addWardrobe, inWardrobe, toast } from '@/lib/store.js'
import { analyzeOutfitWithVision } from '@/lib/vision.js'

const fileInput = ref(null)
const manualPanel = ref(null)
const manualOpen = ref(false)
const preview = ref('')
const photoTotal = ref(0) // 用于切换图片后刷新预览
const photoTitle = ref('')
const photoMsg = ref('')
const photoState = ref('') // reading | ok | fallback
const analyzing = ref(false)
const result = ref(null)
const activePreset = ref('')
const resultMeta = ref({ profile: null, source: 'manual' })

const d = defaultManualProfile()
const tags = reactive({
  style: d.style.primary,
  palette: d.colors.palette,
  tone: d.colors.tone,
  season: d.season,
  occasions: [...d.occasions],
  formality: d.formality,
  materials: [],
  moods: [],
})

const trending = ITEMS.slice(0, 6)

function pickPhoto() {
  if (analyzing.value) return
  fileInput.value?.click()
}

function clearPhoto() {
  if (preview.value) URL.revokeObjectURL(preview.value)
  preview.value = ''
  photoTitle.value = ''
  photoMsg.value = ''
  photoState.value = ''
  if (fileInput.value) fileInput.value.value = ''
}

async function onPick(e) {
  const f = e.target.files?.[0]
  e.target.value = ''
  if (!f) return
  if (!f.type.startsWith('image/')) { toast('请选择图片文件'); return }
  if (f.size > 15 * 1024 * 1024) { toast('图片超过 15MB，请换一张小一点的'); return }
  if (preview.value) URL.revokeObjectURL(preview.value)
  preview.value = URL.createObjectURL(f)
  photoTotal.value++
  photoState.value = 'reading'
  photoTitle.value = '正在读取穿搭…'
  photoMsg.value = '视觉模型只提取风格、配色与场合，不识别长相与身份'
  analyzing.value = true
  const res = await analyzeOutfitWithVision(f, store.settings)
  analyzing.value = false
  if (res.ok && res.profile) {
    photoState.value = 'ok'
    photoTitle.value = '已识别今日穿搭'
    photoMsg.value = res.profile.outfit_summary
    applyProfile(res.profile, 'vision')
  } else {
    photoState.value = 'fallback'
    photoTitle.value = '已切换为手动标签配香'
    photoMsg.value = res.message || '识图暂不可用，直接点下面的标签也能配香'
    toast(res.message || '识图暂不可用，已切到手动标签')
    scrollToManual()
  }
}

function scrollToManual() {
  manualOpen.value = true
  nextTick(() => manualPanel.value?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
}

function applyProfile(profile, source) {
  const res = matchProfile(profile, { ownedKeys: store.wardrobe, dislikedKeys: store.disliked })
  resultMeta.value = { profile, source }
  result.value = { ...res, profile, source }
  nextTick(() => {
    document.querySelector('.result-wrap')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  })
}

function runPreset(p) {
  activePreset.value = p.id
  clearPhoto()
  applyProfile(p.profile, 'preset')
}

function runManual() {
  activePreset.value = ''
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
  applyProfile(profile, 'manual')
  manualOpen.value = false
}

function onAdd(item) {
  if (addWardrobe(item.k)) {
    // 香水库变化后重算当前结果
    const meta = resultMeta.value
    if (meta.profile) {
      const res = matchProfile(meta.profile, { ownedKeys: store.wardrobe, dislikedKeys: store.disliked })
      result.value = { ...res, profile: meta.profile, source: meta.source }
    }
  }
}

function resetResult() {
  result.value = null
  activePreset.value = ''
  clearPhoto()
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
  if (preview.value) URL.revokeObjectURL(preview.value)
})

onMounted(() => {
  // 预加载首屏图片
  trending.forEach((it) => { const im = new Image(); im.src = imgUrl(it) })
})
</script>

<style scoped>
.hero { position: relative; margin-top: 8px; padding: 24px 20px 22px; border-radius: 24px; background: var(--forest); color: #fff; overflow: hidden; }
.hero-bg { position: absolute; width: 220px; height: 220px; border: 1px solid rgba(255, 255, 255, .12); border-radius: 50%; right: -80px; top: -60px; }
.hero-bg:after { content: ''; position: absolute; width: 100px; height: 100px; border-radius: 50%; background: rgba(179, 149, 97, .28); right: 40px; top: 70px; filter: blur(2px); }
.hero .eyebrow { color: #cfb98e; }
.hero-title { font-family: var(--serif); font-size: 34px; font-weight: 400; line-height: 1.22; letter-spacing: -.01em; margin: 8px 0 10px; position: relative; }
.hero-title em { font-style: italic; color: #e3cfa5; }
.hero-sub { font-size: 12px; line-height: 1.75; color: #c4d2c7; max-width: 300px; position: relative; }
.hero-actions { display: flex; gap: 9px; margin-top: 18px; position: relative; flex-wrap: wrap; }
.hero-actions .btn-gold { background: #e8d3a4; border-color: #e8d3a4; color: #3c2f16; padding: 12px 20px; border-radius: 13px; font-size: 14px; }
.manual-link { position: relative; margin-top: 12px; border: 0; background: transparent; color: #d7c49b; font-size: 11px; padding: 0; cursor: pointer; letter-spacing: .01em; }
.photo-box { position: relative; display: flex; gap: 12px; align-items: center; margin-top: 16px; background: rgba(255, 255, 255, .1); border: 1px solid rgba(255, 255, 255, .16); border-radius: 16px; padding: 10px; position: relative; }
.photo-box img { width: 60px; height: 74px; object-fit: cover; border-radius: 10px; background: #fff; flex-shrink: 0; }
.photo-info { min-width: 0; padding-right: 20px; }
.photo-info b { display: block; font-size: 12px; font-weight: 500; margin-bottom: 3px; }
.photo-info b.warn { color: #f1c48a; }
.photo-info span { display: block; font-size: 10px; line-height: 1.55; color: #c9d6cc; }
.photo-reset { position: absolute; right: 8px; top: 8px; width: 22px; height: 22px; border-radius: 50%; border: 0; background: rgba(0, 0, 0, .25); color: #fff; display: grid; place-items: center; cursor: pointer; font-size: 12px; }

.presets { display: flex; gap: 10px; overflow-x: auto; padding: 2px 2px 6px; margin: 0 -2px; }
.preset {
  flex: 0 0 122px; display: flex; flex-direction: column; align-items: flex-start; gap: 2px;
  background: var(--paper); border: 1px solid var(--line); border-radius: 18px;
  padding: 13px 12px 12px; cursor: pointer; text-align: left; transition: all .15s;
}
.preset.on { border-color: var(--forest); background: var(--forest-soft); }
.preset:active { transform: scale(.97); }
.preset-emoji { font-size: 19px; margin-bottom: 4px; }
.preset b { font-family: var(--serif); font-size: 15px; font-weight: 500; }
.preset small { font-size: 10px; color: var(--muted); }

.result-wrap { margin-top: 22px; }
.result-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 10px; margin-bottom: 12px; }
.result-head h2 { font-size: 23px; font-weight: 400; margin-top: 4px; }
.profile-brief { padding: 14px 14px 13px; margin-bottom: 16px; }
.brief-quote { font-family: var(--serif); font-size: 15px; line-height: 1.65; margin-bottom: 10px; }
.profile-brief .chips { gap: 5px; }
.conf-note { font-size: 10px; color: var(--muted); margin-top: 9px; }
.sub-title { display: flex; align-items: baseline; justify-content: space-between; margin: 18px 2px 9px; }
.sub-title span { font-family: var(--serif); font-size: 17px; }
.sub-title small { font-size: 10px; color: var(--muted); }
.match-list { display: grid; gap: 10px; }
.wardrobe-hint {
  display: flex; align-items: center; gap: 9px; margin-top: 14px; padding: 12px 14px;
  background: var(--gold-soft); border: 1px solid rgba(179, 149, 97, .28); border-radius: 14px;
  font-size: 11px; line-height: 1.55; color: #6d5730;
}
.wardrobe-hint svg { flex-shrink: 0; font-size: 16px; }

.manual { margin-top: 22px; padding: 18px 16px 16px; scroll-margin-top: 62px; }
.manual-head { display: flex; align-items: flex-start; justify-content: space-between; margin-bottom: 14px; }
.manual-head h2 { font-size: 21px; font-weight: 400; margin-top: 4px; }
.manual-head-actions { display: flex; align-items: center; gap: 12px; padding-top: 3px; }
.field { margin-bottom: 14px; }
.field label { display: flex; align-items: baseline; gap: 6px; font-size: 12px; font-weight: 600; margin-bottom: 8px; }
.field label i { font-style: normal; font-weight: 400; font-size: 10px; color: var(--muted); }
.field .chips { gap: 6px; }
.field .chip { padding: 6px 11px; font-size: 12px; }
.more-tags { margin: 2px 0 16px; border-top: 1px dashed var(--line); padding-top: 12px; }
.more-tags summary { font-size: 12px; color: var(--forest); cursor: pointer; margin-bottom: 4px; }
.more-tags[open] summary { margin-bottom: 13px; }
.trend-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 11px; }
</style>