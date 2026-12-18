// 香水库（Tab 页）：我拥有的香、香调画像、基于已有香「适合再试」的 4 支、不喜欢的香。
// 对应 H5 版 src/views/WardrobeView.vue（同样的画像 / 推荐规则与文案）。差异：
//   · H5 版的「添加香水」搜索弹层改为跳到香库（香库里每款香都能放入香水库）；
//   · 多一个「不喜欢」分区，可以在这里取消不喜欢（不喜欢的香不会出现在推荐里）。
// 数据全部来自 store（本机优先，自动同步）；页面在 onShow 订阅、onHide / onUnload 取消订阅，
// 在其他页面（香库 / 详情 / 配香）改动后回到这里会立即反映。
const engine = require('../../lib/engine')
const store = require('../../lib/store')
const cloud = require('../../lib/cloud')
const util = require('../../lib/util')

const DETAIL_URL = '/pkg-perfume/pages/perfume/perfume?key='
const NEXT_COUNT = 3 // 与网页版一致
const TOP_ACCORDS = 3

function itemsOf(keys) {
  const out = []
  for (const k of keys || []) {
    const it = engine.BY_KEY.get(k)
    if (it) out.push(it)
  }
  return out
}

function cardsOf(items) {
  return items.map((it) => util.cardOf(it))
}

// 画像 + 推荐（纯函数，测试可直接对照引擎结果）
function insightView(owned, disliked, liked) {
  const ins = engine.buildInsights(owned, disliked, liked)
  if (!ins.total) return { insight: null, next: [] }
  const insight = {
    total: ins.total,
    totalText: ins.total + ' 瓶',
    archetype: ins.archetype,
    summary: ins.summary,
    // H5 版画像只显示前 3 个主香调的标签（「香调 · 瓶数」），不画缺口分析图
    tags: ins.topAccords.slice(0, TOP_ACCORDS).map((a) => ({ en: a.en, text: `${a.zh} · ${a.value} 瓶` })),
  }
  const next = ins.next.slice(0, NEXT_COUNT).map((r) => ({
    k: r.item.k,
    item: util.cardOf(r.item),
    fit: r.fit || null,
    reason: r.reason || '',
    explore: !!r.explore,
    taste: !!r.taste,
  }))
  return { insight, next }
}

Component({
  data: {
    count: 0,
    countText: '0 瓶',
    empty: true,
    keepText: '',
    insight: null,
    next: [],
    tipText: '',
    owned: [],
    disliked: [],
    dislikedCountText: '',
  },

  lifetimes: {
    created() {
      this._unsub = null
      this._sig = { owned: null, disliked: null, liked: null }
      this._names = {}
    },
    detached() {
      this._cleanup()
    },
  },

  methods: {
    // ------------------------------------------------------------ 生命周期
    onLoad() {
      this._refresh(store.getState(), true)
    },

    onShow() {
      // 隐藏期间在别的页面做的改动：回来时先按最新状态刷新一次，再订阅后续变化
      this._refresh(store.getState())
      if (!this._unsub) this._unsub = store.subscribe((snap) => this._refresh(snap))
    },

    onHide() {
      this._cleanup()
    },

    onUnload() {
      this._cleanup()
    },

    // 开通云同步时拉一次最新记录（换手机 / 在别的设备改过）；纯本机模式直接收起
    onPullDownRefresh() {
      const done = () => wx.stopPullDownRefresh()
      if (!cloud.isEnabled()) { done(); return Promise.resolve() }
      return store.pull()
        .then((snap) => { if (snap) this._refresh(snap) })
        .catch(() => util.toast('网络不稳，稍后再试'))
        .then(done)
    },

    onShareAppMessage() {
      return { title: 'AURA 香氛 · 今天穿什么，就配什么香', path: '/pages/home/home' }
    },

    // ------------------------------------------------------------ 渲染
    _cleanup() {
      if (this._unsub) { this._unsub(); this._unsub = null }
    },

    // 只在相关列表真正变化时 setData（store 的同步状态变化也会通知，这里忽略）
    _refresh(snap, force) {
      const s = snap || store.getState()
      const sig = {
        owned: (s.owned || []).join(','),
        disliked: (s.disliked || []).join(','),
        liked: (s.liked || []).join(','),
      }
      const prev = this._sig
      const ownedChanged = force || sig.owned !== prev.owned
      const dislikedChanged = force || sig.disliked !== prev.disliked
      const likedChanged = force || sig.liked !== prev.liked
      if (!ownedChanged && !dislikedChanged && !likedChanged) return false
      this._sig = sig

      const patch = {}
      const ownedItems = itemsOf(s.owned)
      if (ownedChanged) {
        for (const it of ownedItems) this._names[it.k] = it.n
        patch.owned = cardsOf(ownedItems)
        patch.count = ownedItems.length
        patch.countText = ownedItems.length + ' 瓶'
        patch.empty = !ownedItems.length
        patch.tipText = ownedItems.length
          ? `已排除你已有的 ${ownedItems.length} 支与「不喜欢」的香；七分延续你的香调、三分补上香水库里少见的香调，并避免同一主香调扎堆。`
          : ''
      }
      if (dislikedChanged) {
        const dis = itemsOf(s.disliked)
        for (const it of dis) this._names[it.k] = it.n
        patch.disliked = cardsOf(dis).map((c) => Object.assign(c, { meta: [c.b, c.gz].filter(Boolean).join(' · ') }))
        patch.dislikedCountText = dis.length ? dis.length + ' 支' : ''
      }
      // 画像与推荐依赖三份列表，任何一份变了都重算（引擎一次约几毫秒）
      const view = insightView(s.owned || [], s.disliked || [], s.liked || [])
      patch.insight = view.insight
      patch.next = view.next
      if (!this.data.keepText || force) {
        patch.keepText = cloud.isEnabled() ? '跟随你的微信自动保存，换手机也还在' : '记录保存在这台手机上，随时可以增减'
      }
      this.setData(patch)
      return true
    },

    _nameOf(key) {
      if (this._names[key]) return this._names[key]
      const it = engine.BY_KEY.get(key)
      return it ? it.n : ''
    },

    // ------------------------------------------------------------ 交互
    _open(key) {
      if (!key) return
      wx.navigateTo({ url: DETAIL_URL + key })
    },

    // perfume-card 的 tap 事件 / match-card 的 open 事件：detail.key
    onCard(e) {
      this._open(e && e.detail && e.detail.key)
    },

    // 不喜欢列表的行：data-key
    onRow(e) {
      this._open(e && e.currentTarget && e.currentTarget.dataset.key)
    },

    onAddNext(e) {
      const key = e && e.detail && e.detail.key
      if (!key || store.isOwned(key)) return
      store.setOwned(key, true)
      this._refresh(store.getState())
      util.toast('已放入香水库')
    },

    // 移出香水库：先确认（避免误触），确认后立即生效
    onRemove(e) {
      const key = e && e.currentTarget && e.currentTarget.dataset.key
      if (!key || !store.isOwned(key)) return Promise.resolve(false)
      const name = this._nameOf(key)
      return new Promise((resolve) => {
        wx.showModal({
          title: '移出香水库',
          content: name ? `确定把「${name}」移出香水库吗？` : '确定把这瓶香移出香水库吗？',
          confirmText: '移出',
          confirmColor: '#a44b3a',
          cancelText: '再想想',
          success: (res) => {
            if (!res || !res.confirm) { resolve(false); return }
            store.setOwned(key, false)
            this._refresh(store.getState())
            util.toast('已移出香水库')
            resolve(true)
          },
          fail: () => resolve(false),
        })
      })
    },

    onUndislike(e) {
      const key = e && e.currentTarget && e.currentTarget.dataset.key
      if (!key || !store.isDisliked(key)) return
      store.setDisliked(key, false)
      this._refresh(store.getState())
      util.toast('已取消不喜欢')
    },

    // 去香库添加：带一个一次性提示（告诉用户在详情页点「＋ 放入香水库」），不改香库当前的筛选
    goCatalog() {
      util.openCatalog(null, { hint: 'add' })
    },

    goHome() {
      wx.switchTab({ url: '/pages/home/home' })
    },
  },
})
