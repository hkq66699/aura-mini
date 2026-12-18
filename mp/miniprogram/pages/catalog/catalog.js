// 香库（Tab 页）：搜索 + 性别 + 香调 + 排序，两列卡片网格，每次加载 24 款。
// 对应 H5 版 src/views/CatalogView.vue（同样的筛选、排序规则与文案）。
//
// 深链（其他页面打开香库并带上筛选条件）：
//   1) 页面参数：/pages/catalog/catalog?q=香奈儿&g=women&a=woody&s=rating（分享卡片、reLaunch 时可用）
//      q 关键词（≤40 字）；g ∈ all/women/men/unisex；a ∈ engine.ACCORD_LIST；s ∈ hot/rating/new
//   2) Tab 页不能用 wx.switchTab 带参数，所以改用「一次性意图」：
//        wx.setStorageSync('aura_catalog_intent', { a: 'woody' })   // 字段同上，缺省字段回到默认值
//        wx.switchTab({ url: '/pages/catalog/catalog' })
//      香库在 onShow 读取这个键、立即删除，并用它整体替换当前筛选（回到第一页、滚回顶部）。
//      统一用 util.openCatalog(intent, { hint })；hint='add' 是另一个一次性标记，只在顶部显示「怎么添加到香水库」。
const engine = require('../../lib/engine')
const store = require('../../lib/store')
const util = require('../../lib/util')

const PAGE = 24
const INTENT_KEY = util.CATALOG_INTENT_KEY
const HINT_KEY = util.CATALOG_HINT_KEY
const SEARCH_DELAY = 250

const GENDERS = [
  { v: 'all', label: '全部' },
  { v: 'women', label: '女士' },
  { v: 'men', label: '男士' },
  { v: 'unisex', label: '中性' },
]
const SORTS = [
  { v: 'hot', label: '最热' },
  { v: 'rating', label: '高分' },
  { v: 'new', label: '最新' },
]

// ---------------------------------------------------------------- 预计算（模块级，只算一次）
// 与 H5 版相同的排序规则；排序稳定，所以「先按全量排好再筛选」与「先筛选再排序」结果一致。
const COMPARE = {
  hot: (a, b) => b.rc - a.rc,
  rating: (a, b) => (b.r - a.r) || (b.rc - a.rc),
  new: (a, b) => (b.y - a.y) || (b.rc - a.rc),
}
let PRE = null
function pre() {
  if (PRE) return PRE
  const items = engine.ITEMS
  // 每款香水的小写搜索串：中文名 / 英文名 / 品牌（中英）/ 香调 / 香调家族
  const hay = new Map()
  const cnt = {}
  for (const x of items) {
    hay.set(x, `${x.n} ${x.e} ${x.b} ${x.be} ${(x.a || []).join(' ')} ${x.f || ''}`.toLowerCase())
    for (const a of x.ae || []) cnt[a] = (cnt[a] || 0) + 1
  }
  const sorted = {}
  for (const s of Object.keys(COMPARE)) sorted[s] = items.slice().sort(COMPARE[s])
  const accords = engine.ACCORD_LIST.filter((a) => cnt[a])
    .sort((a, b) => cnt[b] - cnt[a])
    .map((en) => ({ en, zh: engine.ACCORD_ZH[en] || en }))
  PRE = { hay, sorted, accords }
  return PRE
}

function decode(v) {
  const s = Array.isArray(v) ? v[0] : v
  if (s === undefined || s === null) return ''
  const str = String(s)
  try { return decodeURIComponent(str) } catch (e) { return str }
}

// 把页面参数 / 意图对象规范成合法的筛选状态（非法值回到默认）
function normalize(src) {
  const o = src && typeof src === 'object' ? src : {}
  const g = decode(o.g)
  const a = decode(o.a)
  const s = decode(o.s)
  return {
    q: decode(o.q).trim().slice(0, 40),
    gender: GENDERS.some((x) => x.v === g) ? g : 'all',
    accord: engine.ACCORD_LIST.indexOf(a) >= 0 ? a : '',
    sort: SORTS.some((x) => x.v === s) ? s : 'hot',
  }
}

// 纯函数：按筛选状态返回结果（engine.ITEMS 中的对象，已排序）
function filterItems(f) {
  const P = pre()
  const kw = String(f.q || '').trim().toLowerCase()
  const tokens = kw ? kw.split(/\s+/).filter(Boolean) : []
  const g = f.gender && f.gender !== 'all' ? f.gender : ''
  const a = f.accord || ''
  const list = P.sorted[f.sort] || P.sorted.hot
  if (!g && !a && !tokens.length) return list
  const out = []
  for (const x of list) {
    if (g && x.g !== g) continue
    if (a && !(x.ae && x.ae.indexOf(a) >= 0)) continue
    if (tokens.length) {
      const h = P.hay.get(x)
      let ok = true
      for (const t of tokens) if (h.indexOf(t) < 0) { ok = false; break }
      if (!ok) continue
    }
    out.push(x)
  }
  return out
}

function readIntent() {
  let raw = ''
  try { raw = wx.getStorageSync(INTENT_KEY) } catch (e) { raw = '' }
  if (!raw) return null
  try { wx.removeStorageSync(INTENT_KEY) } catch (e) { /* ignore */ }
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw) } catch (e) { return null }
  }
  return raw && typeof raw === 'object' ? normalize(raw) : null
}

function readHint() {
  let v = ''
  try { v = wx.getStorageSync(HINT_KEY) } catch (e) { v = '' }
  if (v) { try { wx.removeStorageSync(HINT_KEY) } catch (e) { /* ignore */ } }
  return v === 'add'
}

function cardWithOwned(item) {
  const c = util.cardOf(item)
  c.o = store.isOwned(item.k)
  return c
}

Component({
  data: {
    q: '', // 输入框内容（即时）
    gender: 'all',
    accord: '',
    sort: 'hot',
    genders: GENDERS,
    sorts: SORTS,
    accords: [],
    list: [],
    total: 0,
    countText: '',
    hasMore: false,
    moreText: '',
    ended: false,
    empty: false,
    addHint: false, // 从香水库「＋ 添加」过来时显示一次
  },

  lifetimes: {
    created() {
      this._filtered = []
      this._shown = 0
      this._applied = null // 当前已生效的筛选（含去空格小写后的关键词）
      this._timer = null
      this._unsub = null
    },
    detached() {
      this._cleanup()
    },
  },

  methods: {
    // ------------------------------------------------------------ 生命周期
    onLoad(query) {
      const f = normalize(query || {})
      this.setData({ accords: pre().accords, q: f.q, gender: f.gender, accord: f.accord, sort: f.sort })
      this._render()
    },

    onShow() {
      if (readHint()) this.setData({ addHint: true })
      const intent = readIntent()
      if (intent) {
        clearTimeout(this._timer)
        this.setData({ q: intent.q, gender: intent.gender, accord: intent.accord, sort: intent.sort })
        this._render()
        wx.pageScrollTo({ scrollTop: 0, duration: 0 })
      } else if (!this._applied) {
        this._render()
      } else {
        this._syncOwned()
      }
      if (!this._unsub) this._unsub = store.subscribe(() => this._syncOwned())
    },

    onHide() {
      if (this._unsub) { this._unsub(); this._unsub = null }
      if (this.data.addHint) this.setData({ addHint: false })
    },

    onCloseHint() {
      this.setData({ addHint: false })
    },

    onUnload() {
      this._cleanup()
    },

    onReachBottom() {
      this.loadMore()
    },

    // 香库是本机数据，下拉没有需要刷新的内容：不改筛选，直接收起
    onPullDownRefresh() {
      wx.stopPullDownRefresh()
    },

    onShareAppMessage() {
      const parts = []
      const f = this.data
      if (f.q.trim()) parts.push('q=' + encodeURIComponent(f.q.trim()))
      if (f.gender !== 'all') parts.push('g=' + f.gender)
      if (f.accord) parts.push('a=' + encodeURIComponent(f.accord))
      if (f.sort !== 'hot') parts.push('s=' + f.sort)
      return {
        title: 'AURA 香库 · 1,000 款热门香水',
        path: '/pages/catalog/catalog' + (parts.length ? '?' + parts.join('&') : ''),
      }
    },

    // ------------------------------------------------------------ 交互
    onInput(e) {
      const q = String((e && e.detail && e.detail.value) || '').slice(0, 40)
      this.setData({ q })
      clearTimeout(this._timer)
      this._timer = setTimeout(() => this._render(), SEARCH_DELAY)
    },

    onConfirm() {
      clearTimeout(this._timer)
      this._render()
    },

    onClear() {
      clearTimeout(this._timer)
      this.setData({ q: '' })
      this._render()
    },

    onGender(e) {
      const g = e.currentTarget.dataset.v
      if (!g || g === this.data.gender) return
      this.setData({ gender: g })
      this._render()
    },

    onAccord(e) {
      const a = e.currentTarget.dataset.v || ''
      // 再点一次已选中的香调 = 取消
      const next = a && a === this.data.accord ? '' : a
      if (next === this.data.accord) return
      this.setData({ accord: next })
      this._render()
    },

    onSort(e) {
      const s = e.currentTarget.dataset.v
      if (!s || s === this.data.sort) return
      this.setData({ sort: s })
      this._render()
    },

    onReset() {
      clearTimeout(this._timer)
      this.setData({ q: '', gender: 'all', accord: '', sort: 'hot' })
      this._render()
    },

    onCard(e) {
      const key = e && e.detail && e.detail.key
      if (!key) return
      wx.navigateTo({ url: '/pkg-perfume/pages/perfume/perfume?key=' + key })
    },

    // 追加下一页（只 setData 新增的几项）
    loadMore() {
      const all = this._filtered
      const from = this._shown
      if (from >= all.length) return
      const to = Math.min(all.length, from + PAGE)
      const patch = {}
      for (let i = from; i < to; i++) patch['list[' + i + ']'] = cardWithOwned(all[i])
      this._shown = to
      Object.assign(patch, this._pager())
      this.setData(patch)
    },

    // ------------------------------------------------------------ 内部
    _render() {
      const d = this.data
      const f = { q: d.q.trim().toLowerCase(), gender: d.gender, accord: d.accord, sort: d.sort }
      const prev = this._applied
      if (prev && prev.q === f.q && prev.gender === f.gender && prev.accord === f.accord && prev.sort === f.sort) return
      this._applied = f
      const all = filterItems(f)
      this._filtered = all
      this._shown = Math.min(all.length, PAGE)
      const list = []
      for (let i = 0; i < this._shown; i++) list.push(cardWithOwned(all[i]))
      this.setData(Object.assign({
        list,
        total: all.length,
        countText: all.length ? `找到 ${all.length} 款` : '没有找到匹配的香水',
        empty: !all.length,
      }, this._pager()))
    },

    _pager() {
      const total = this._filtered.length
      const left = total - this._shown
      return {
        hasMore: left > 0,
        moreText: left > 0 ? `再加载 ${Math.min(PAGE, left)} 款（剩余 ${left}）` : '',
        ended: total > 0 && left <= 0,
      }
    },

    // 香水库变化后，只更新已显示卡片的「已拥有」角标
    _syncOwned() {
      const list = this.data.list
      const patch = {}
      let n = 0
      for (let i = 0; i < list.length; i++) {
        const o = store.isOwned(list[i].k)
        if (o !== list[i].o) { patch['list[' + i + '].o'] = o; n++ }
      }
      if (n) this.setData(patch)
    },

    _cleanup() {
      clearTimeout(this._timer)
      this._timer = null
      if (this._unsub) { this._unsub(); this._unsub = null }
    },
  },
})
