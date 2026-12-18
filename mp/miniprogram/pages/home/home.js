// 配香（首页 Tab）：对应 H5 版 src/views/HomeView.vue + src/lib/homeState.js（本版只有一键速配与标签配香）。
//   · 入口：「用标签配香」打开标签面板；「或一键速配」一行速配 chips。
//   · 结果：画像摘要 + ① 你的香水库里最合适的（库里有香时）+ ② 全库补这 3 支。
//   · 结果持久化在本机存储（HOME_KEY）：重启小程序后原样展示；只有香水库 / 不喜欢 / 喜欢变了（签名不同）才按新偏好重算。
const engine = require('../../lib/engine')
const store = require('../../lib/store')
const util = require('../../lib/util')

const HOME_KEY = 'aura_home_v1'
const TRENDING_COUNT = 6
const DETAIL_URL = '/pkg-perfume/pages/perfume/perfume?key='
const SOURCE_LABELS = { manual: '标签配香', preset: '一键速配' }

// 标签面板分组（与 H5 版手动面板同样的分组、上限与顺序）。前三组常显，其余收在「更多标签」里。
const GROUPS = [
  { key: 'style', label: '主风格', hint: '选 1 个', list: engine.STYLES, more: false },
  { key: 'palette', label: '配色气质', hint: '', list: engine.PALETTES, more: false },
  { key: 'occasions', label: '场合', hint: '1-2 个', list: engine.OCCASIONS, max: 2, keepOne: true, more: false },
  { key: 'season', label: '季节体感', hint: '', list: engine.SEASONS, more: true },
  { key: 'moods', label: '气质关键词', hint: '最多 3 个', list: engine.MOODS, max: 3, more: true },
  { key: 'tone', label: '冷暖色调', hint: '', list: engine.TONES, more: true },
  { key: 'materials', label: '材质', hint: '最多 3 个', list: engine.MATERIALS, max: 3, more: true },
  { key: 'formality', label: '正式度', hint: '', list: [1, 2, 3, 4, 5], more: true },
]
const GROUP_BY_KEY = {}
GROUPS.forEach((g) => { GROUP_BY_KEY[g.key] = g })

function defaultTags() {
  const d = engine.defaultManualProfile()
  return {
    style: d.style.primary,
    palette: d.colors.palette,
    tone: d.colors.tone,
    season: d.season,
    occasions: d.occasions.slice(),
    formality: d.formality,
    materials: [],
    moods: [],
  }
}

// 存储里的标签可能来自旧版本：逐项校验，不合法的回退默认值
function sanitizeTags(t) {
  const d = defaultTags()
  if (!t || typeof t !== 'object') return d
  const pick = (v, list, def) => (list.indexOf(v) >= 0 ? v : def)
  const multi = (v, list, max, def) => {
    const arr = (Array.isArray(v) ? v : []).filter((x, i, a) => list.indexOf(x) >= 0 && a.indexOf(x) === i).slice(0, max)
    return arr.length || !def ? arr : def
  }
  return {
    style: pick(t.style, engine.STYLES, d.style),
    palette: pick(t.palette, engine.PALETTES, d.palette),
    tone: pick(t.tone, engine.TONES, d.tone),
    season: pick(t.season, engine.SEASONS, d.season),
    occasions: multi(t.occasions, engine.OCCASIONS, 2, d.occasions),
    formality: pick(Number(t.formality), [1, 2, 3, 4, 5], d.formality),
    materials: multi(t.materials, engine.MATERIALS, 3),
    moods: multi(t.moods, engine.MOODS, 3),
  }
}

function loadHome() {
  try {
    const s = wx.getStorageSync(HOME_KEY)
    return s && typeof s === 'object' ? s : {}
  } catch (e) {
    return {}
  }
}

// 偏好签名：香水库 / 不喜欢 / 喜欢 任一变化，结果就需要重算
function prefSig(st) {
  const sorted = (arr) => (arr || []).slice().sort().join(',')
  return `${sorted(st.owned)}|${sorted(st.disliked)}|${sorted(st.liked)}`
}

function optionText(groupKey, v) {
  if (groupKey === 'formality') return `${v} · ${engine.FORMALITY_LABELS[v - 1]}`
  return String(v)
}

Component({
  data: {
    wardrobeCount: 0,
    presets: [],
    manualOpen: false,
    moreOpen: false,
    basicGroups: [],
    moreGroups: [],
    result: null,
    trending: [],
  },

  methods: {
    // ------------------------------------------------------------ 生命周期
    onLoad() {
      const saved = loadHome()
      this._home = {
        profile: saved.profile && typeof saved.profile === 'object' ? saved.profile : null,
        source: saved.source || '',
        presetId: saved.presetId || '',
        snapshot: saved.snapshot && typeof saved.snapshot === 'object' ? saved.snapshot : null,
        manualOpen: !!saved.manualOpen,
        tags: sanitizeTags(saved.tags),
        at: saved.at || 0,
      }
      this._viewSig = null
      this.setData(Object.assign({ manualOpen: this._home.manualOpen }, this._tagsView()))
      this._refresh(store.getState())
    },

    onShow() {
      if (!this._unsub) this._unsub = store.subscribe((snap) => this._refresh(snap))
      this._refresh(store.getState())
    },

    onHide() {
      this._stopListening()
    },

    onUnload() {
      this._stopListening()
    },

    onShareAppMessage() {
      return { title: '今天穿什么，就配什么香 · AURA 香氛', path: '/pages/home/home' }
    },

    onShareTimeline() {
      return { title: '今天穿什么，就配什么香 · AURA 香氛' }
    },

    _stopListening() {
      if (this._unsub) { this._unsub(); this._unsub = null }
    },

    // ------------------------------------------------------------ 状态
    _save() {
      const h = this._home
      try {
        wx.setStorageSync(HOME_KEY, {
          profile: h.profile, source: h.source, presetId: h.presetId, snapshot: h.snapshot,
          manualOpen: h.manualOpen, tags: h.tags, at: h.at,
        })
      } catch (e) { /* 存储满：本次会话内结果仍有效 */ }
    },

    _compute(profile, st) {
      const res = engine.matchProfile(profile, { ownedKeys: st.owned, dislikedKeys: st.disliked, likedKeys: st.liked })
      const pack = (r) => ({ k: r.item.k, fit: r.fit, reason: r.reason, explore: !!r.explore, taste: !!r.taste })
      this._home.snapshot = { sig: prefSig(st), owned: res.owned.map(pack), catalog: res.catalog.map(pack) }
    },

    // 根据 store 快照刷新页面：签名变了才重算结果，否则沿用保存的结果
    _refresh(st) {
      if (!this._home) return
      const h = this._home
      const sig = prefSig(st)
      let changed = false
      if (h.profile && h.snapshot && h.snapshot.sig !== sig) {
        this._compute(h.profile, st)
        this._save()
        changed = true
      }
      const patch = {}
      if (this.data.wardrobeCount !== st.owned.length) patch.wardrobeCount = st.owned.length
      if (changed || this._viewSig !== sig || !this._viewReady) {
        Object.assign(patch, this._resultView(st), this._presetView())
        patch.trending = this._trendingView(st)
        this._viewSig = sig
        this._viewReady = true
      }
      if (Object.keys(patch).length) this.setData(patch)
    },

    _resultView(st) {
      const h = this._home
      const s = h.snapshot
      if (!h.profile || !s) return { result: null }
      const ownedSet = {}
      st.owned.forEach((k) => { ownedSet[k] = true })
      const unpack = (arr, isCatalog) => (Array.isArray(arr) ? arr : []).map((r) => {
        const item = r && engine.BY_KEY.get(r.k)
        if (!item) return null
        return {
          k: r.k,
          item: util.cardOf(item),
          fit: r.fit || null,
          reason: r.reason || '',
          explore: !!r.explore,
          taste: !!r.taste,
          owned: isCatalog ? !!ownedSet[r.k] : true,
        }
      }).filter(Boolean)
      const p = h.profile
      const style = p.style || {}
      const colors = p.colors || {}
      const pills = []
      if (style.primary) pills.push({ t: style.primary, c: '' })
      ;(style.secondary || []).forEach((x) => pills.push({ t: x, c: 'grey' }))
      const colorText = [colors.palette, colors.tone].filter(Boolean).join(' · ')
      if (colorText) pills.push({ t: colorText, c: 'gold' })
      if (p.season) pills.push({ t: p.season, c: 'grey' })
      ;(p.occasions || []).forEach((x) => pills.push({ t: x, c: 'grey' }))
      ;(p.mood_keywords || []).forEach((x) => pills.push({ t: x, c: 'grey' }))
      const owned = unpack(s.owned, false)
      return {
        result: {
          sourceLabel: SOURCE_LABELS[h.source] || '配香结果',
          summary: p.outfit_summary || '今日穿搭',
          pills: pills.map((x, i) => ({ id: i, t: x.t, c: x.c })),
          owned,
          catalog: unpack(s.catalog, true),
          hasOwned: owned.length > 0,
          wardrobeEmpty: st.owned.length === 0,
          ownedNote: `${st.owned.length} 瓶里挑`,
        },
      }
    },

    _presetView() {
      const h = this._home
      return {
        presets: engine.PRESETS.map((p) => ({
          id: p.id, name: p.name, desc: p.desc,
          on: h.source === 'preset' && h.presetId === p.id && !!h.snapshot,
        })),
      }
    },

    // 大家在看：与 H5 版一致，取热度排序后的前 6 支
    _trendingView(st) {
      const owned = {}
      st.owned.forEach((k) => { owned[k] = true })
      return engine.ITEMS.slice(0, TRENDING_COUNT).map((it) => ({ k: it.k, item: util.cardOf(it), owned: !!owned[it.k] }))
    },

    _tagsView() {
      const t = this._home.tags
      const build = (g) => ({
        key: g.key,
        label: g.label,
        hint: g.hint,
        options: g.list.map((v, i) => {
          const cur = t[g.key]
          return { i, t: optionText(g.key, v), on: Array.isArray(cur) ? cur.indexOf(v) >= 0 : cur === v }
        }),
      })
      return {
        basicGroups: GROUPS.filter((g) => !g.more).map(build),
        moreGroups: GROUPS.filter((g) => g.more).map(build),
      }
    },

    _applyProfile(profile, source, presetId) {
      const h = this._home
      h.profile = profile
      h.source = source
      h.presetId = presetId || ''
      h.at = Date.now()
      this._compute(profile, store.getState())
      this._save()
      this._viewReady = false
      this._refresh(store.getState())
      this._scrollTo('#result')
    },

    _scrollTo(selector) {
      wx.nextTick(() => {
        wx.pageScrollTo({ selector, offsetTop: -12, duration: 300, fail() { /* 节点未渲染时忽略 */ } })
      })
    },

    // ------------------------------------------------------------ 交互
    onOpenManual() {
      this._home.manualOpen = true
      this._save()
      this.setData({ manualOpen: true })
      this._scrollTo('#manual-panel')
    },

    onCloseManual() {
      this._home.manualOpen = false
      this._save()
      this.setData({ manualOpen: false })
    },

    onToggleMore() {
      this.setData({ moreOpen: !this.data.moreOpen })
    },

    onPreset(e) {
      const id = e.currentTarget.dataset.id
      const p = engine.PRESETS.find((x) => x.id === id)
      if (!p) return
      this._applyProfile(JSON.parse(JSON.stringify(p.profile)), 'preset', p.id)
    },

    onTag(e) {
      const ds = e.currentTarget.dataset || {}
      const g = GROUP_BY_KEY[ds.group]
      const idx = Number(ds.index)
      if (!g || !(idx >= 0) || idx >= g.list.length) return
      const val = g.list[idx]
      const tags = this._home.tags
      if (g.max) {
        const list = tags[g.key]
        const i = list.indexOf(val)
        if (i >= 0) {
          if (g.keepOne && list.length <= 1) { util.toast('至少保留 1 个'); return }
          list.splice(i, 1)
        } else {
          if (list.length >= g.max) { util.toast(`最多选 ${g.max} 个`); return }
          list.push(val)
        }
      } else {
        tags[g.key] = val
      }
      this._save()
      this.setData(this._tagsView())
    },

    onResetTags() {
      this._home.tags = defaultTags()
      this._save()
      this.setData(this._tagsView())
    },

    onRunManual() {
      const t = this._home.tags
      const profile = {
        style: { primary: t.style, secondary: [] },
        colors: { palette: t.palette, tone: t.tone },
        season: t.season,
        occasions: t.occasions.length ? t.occasions.slice() : ['休闲'],
        formality: t.formality,
        materials: t.materials.slice(),
        mood_keywords: t.moods.slice(),
        outfit_summary: `${t.style} · ${t.palette} · ${t.occasions.join('/') || '日常'} · ${t.season}穿搭`,
        source: 'manual',
      }
      this._home.manualOpen = false
      this.setData({ manualOpen: false })
      this._applyProfile(profile, 'manual', '')
    },

    onResetResult() {
      const h = this._home
      h.profile = null
      h.source = ''
      h.presetId = ''
      h.snapshot = null
      this._save()
      this._viewReady = false
      this._refresh(store.getState())
      wx.pageScrollTo({ scrollTop: 0, duration: 300, fail() {} })
    },

    onAdd(e) {
      const key = e.detail && e.detail.key
      if (!key) return
      if (store.isOwned(key)) { util.toast('已经在你的香水库里了'); return }
      // 香水库变化会让签名变化，订阅回调里自动重算结果
      store.setOwned(key, true)
      this._refresh(store.getState())
      util.toast('已放入香水库')
    },

    onOpen(e) {
      const key = (e.detail && e.detail.key) || (e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.key)
      if (!key) return
      wx.navigateTo({ url: DETAIL_URL + key })
    },

    onGoWardrobe() {
      wx.switchTab({ url: '/pages/wardrobe/wardrobe' })
    },

    onGoCatalog() {
      wx.switchTab({ url: '/pages/catalog/catalog' })
    },
  },
})
