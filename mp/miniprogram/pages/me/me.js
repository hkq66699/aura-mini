// 我的（Tab 页）：头像昵称、香水库 / 喜欢 / 不喜欢计数、同步状态、我喜欢的、最近浏览、关于（含隐私保护指引）、清除浏览记录。
// 对应 H5 版 src/views/MeView.vue 中仍然适用的部分。差异：
//   · 身份跟随微信自动识别，没有账号相关的入口；昵称头像通过 profile-sheet 底部弹层设置；
//   · 只保留本版本提供的功能相关的设置；
//   · 同步状态卡片在纯本机模式下只说明「数据保存在本机」。
// 数据全部来自 store；页面在 onShow 订阅、onHide / onUnload 取消订阅。
const engine = require('../../lib/engine')
const store = require('../../lib/store')
const cloud = require('../../lib/cloud')
const util = require('../../lib/util')
const config = require('../../config')

const DETAIL_URL = '/pkg-perfume/pages/perfume/perfume?key='
const WARDROBE_URL = '/pages/wardrobe/wardrobe'
const DEFAULT_NICK = '香友'
const RECENT_SHOW = 10
const LIKED_SHOW = 20

function fmtNum(n) {
  return String(n || 0).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

function commentsOn() {
  return !(config.FEATURES && config.FEATURES.comments === false)
}

// 同步状态卡片（纯函数，测试可直接对照）
function syncView(s) {
  if (!s.cloud) {
    return {
      syncMode: 'local',
      syncTitle: '数据保存在本机',
      syncDesc: '香水库、喜欢和不喜欢都保存在这台手机上，打开就能用。',
      syncTime: '',
      syncRetry: false,
    }
  }
  const pending = s.pendingCount || 0
  const last = s.lastSyncAt ? util.timeAgo(s.lastSyncAt) : ''
  const lastText = last ? '上次同步：' + last : ''
  if (s.syncState === 'offline') {
    return {
      syncMode: 'offline',
      syncTitle: pending ? `网络不稳，有 ${pending} 项操作待同步` : '网络不稳，暂时无法同步',
      syncDesc: pending ? '改动已保存在这台手机上，网络恢复后会自动同步，不会丢失。' : '网络恢复后会自动同步。',
      syncTime: lastText,
      syncRetry: true,
    }
  }
  if (s.syncState === 'syncing' || pending > 0) {
    return { syncMode: 'syncing', syncTitle: '同步中…', syncDesc: '正在保存你的最新改动', syncTime: lastText, syncRetry: false }
  }
  return {
    syncMode: 'idle',
    syncTitle: '已同步',
    syncDesc: '跟随你的微信自动保存，换手机也还在',
    syncTime: lastText,
    syncRetry: false,
  }
}

function aboutView(cloudOn) {
  const count = `从 ${fmtNum(engine.DATA.total_library)} 款香水中精选 ${fmtNum(engine.ITEMS.length)} 款热门`
  let privacy
  if (cloudOn) {
    const what = commentsOn() ? '香水库、喜欢、不喜欢、评论和昵称头像' : '香水库、喜欢、不喜欢和昵称头像'
    privacy = `只保存你的${what}，仅用于为你推荐和展示，不出售给任何第三方。`
  } else {
    privacy = '香水库、喜欢、不喜欢和昵称只保存在这台手机上，仅用于为你推荐和展示，不出售给任何第三方。'
  }
  return [
    { label: '数据来源', value: '香水时代中文香水库' },
    { label: '收录数量', value: count },
    { label: '版本', value: config.APP_VERSION },
    { label: '隐私承诺', value: privacy },
  ]
}

Component({
  data: {
    nickname: DEFAULT_NICK, // 展示用
    rawNickname: '', // 传给资料弹层（未设置时为空，弹层会给出建议昵称）
    hasNickname: false,
    avatar: '',
    profileSub: '',
    ownedCount: 0,
    likedCount: 0,
    dislikedCount: 0,
    syncMode: 'local',
    syncTitle: '',
    syncDesc: '',
    syncTime: '',
    syncRetry: false,
    retrying: false,
    recent: [],
    recentCount: 0,
    liked: [],
    privacyOk: false,
    about: [],
    sheetShow: false,
    sheetHint: '',
  },

  lifetimes: {
    created() {
      this._unsub = null
      this._sig = {}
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
      // 「上次同步：x 分钟前」这类相对时间回到页面时重新计算
      this._refresh(store.getState(), true)
      if (!this._unsub) this._unsub = store.subscribe((snap) => this._refresh(snap))
    },

    onHide() {
      this._cleanup()
    },

    onUnload() {
      this._cleanup()
    },

    onPullDownRefresh() {
      const done = () => wx.stopPullDownRefresh()
      if (!cloud.isEnabled()) { done(); return Promise.resolve() }
      return store.pull()
        .then(() => this._refresh(store.getState(), true))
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

    // 只把变化的字段 setData
    _refresh(snap, force) {
      const s = snap || store.getState()
      const prev = this._sig || {}
      const patch = {}

      const nick = (s.profile && s.profile.nickname) || ''
      const avatar = (s.profile && s.profile.avatar) || ''
      const profileSig = nick + '|' + avatar + '|' + s.cloud
      if (force || profileSig !== prev.profile) {
        patch.nickname = nick || DEFAULT_NICK
        patch.rawNickname = nick
        patch.hasNickname = !!nick
        patch.avatar = avatar
        const social = s.cloud && commentsOn()
        if (!nick) patch.profileSub = social ? '设置头像和昵称，让香友认识你' : '给自己取个昵称吧'
        else patch.profileSub = social ? '评论区会展示这个头像和昵称' : '我的香氛档案'
        patch.sheetHint = s.cloud
          ? (commentsOn() ? '头像和昵称会在评论区展示' : '')
          : '昵称保存在这台手机上'
      }

      const counts = { owned: (s.owned || []).length, liked: (s.liked || []).length, disliked: (s.disliked || []).length }
      if (force || counts.owned !== this.data.ownedCount) patch.ownedCount = counts.owned
      if (force || counts.liked !== this.data.likedCount) patch.likedCount = counts.liked
      if (force || counts.disliked !== this.data.dislikedCount) patch.dislikedCount = counts.disliked

      const sync = syncView(s)
      for (const k of Object.keys(sync)) if (force || sync[k] !== this.data[k]) patch[k] = sync[k]

      const recentSig = (s.recent || []).join(',')
      if (force || recentSig !== prev.recent) {
        const cards = []
        for (const k of s.recent || []) {
          const it = engine.BY_KEY.get(k)
          if (it) cards.push(util.cardOf(it))
          if (cards.length >= RECENT_SHOW) break
        }
        patch.recent = cards
        patch.recentCount = cards.length
      }

      const likedSig = (s.liked || []).join(',')
      if (force || likedSig !== prev.liked) {
        const cards = []
        for (const k of s.liked || []) {
          const it = engine.BY_KEY.get(k)
          if (it) cards.push(util.cardOf(it))
          if (cards.length >= LIKED_SHOW) break
        }
        patch.liked = cards
      }

      if (force || s.cloud !== prev.cloud) {
        patch.about = aboutView(s.cloud)
        patch.privacyOk = typeof wx !== 'undefined' && typeof wx.openPrivacyContract === 'function'
      }

      this._sig = { profile: profileSig, recent: recentSig, liked: likedSig, cloud: s.cloud }
      if (Object.keys(patch).length) this.setData(patch)
    },

    // ------------------------------------------------------------ 交互
    onEditProfile() {
      this.setData({ sheetShow: true })
    },

    onSheetClose() {
      this.setData({ sheetShow: false })
    },

    onSheetSaved() {
      this.setData({ sheetShow: false })
      this._refresh(store.getState(), true)
    },

    goWardrobe() {
      wx.switchTab({ url: WARDROBE_URL })
    },

    // 「喜欢」计数：滚到下方「我喜欢的」；还没有喜欢的香时提示去哪里点
    goLiked() {
      if (!this.data.likedCount) {
        util.toast('在香水详情页点「♡ 喜欢」，会收在这里')
        return
      }
      wx.pageScrollTo({ selector: '#liked', duration: 250 })
    },

    // 隐私保护指引（微信官方页面，内容在小程序管理后台填写）
    onPrivacy() {
      if (typeof wx.openPrivacyContract !== 'function') return
      wx.openPrivacyContract({ fail: () => util.toast('暂时打不开，稍后再试') })
    },

    onCard(e) {
      const key = e && e.detail && e.detail.key
      if (!key) return
      wx.navigateTo({ url: DETAIL_URL + key })
    },

    // 网络不稳时手动重试：先推送待同步的操作；没有待同步的操作（只是拉取失败）则重新拉取一次
    onRetry() {
      if (this.data.retrying) return Promise.resolve(false)
      this.setData({ retrying: true })
      return Promise.resolve(store.retryNow())
        .then((ok) => {
          const s = store.getState()
          if (ok && s.syncState === 'offline' && !s.pendingCount) return store.pull().then(() => true)
          return ok
        })
        .catch(() => false)
        .then((ok) => {
          this.setData({ retrying: false })
          this._refresh(store.getState())
          util.toast(ok ? '已同步' : '网络还是不稳，稍后会自动重试')
          return !!ok
        })
    },

    onClearRecent() {
      const count = this.data.recentCount
      if (!count) {
        util.toast('还没有浏览记录')
        return Promise.resolve(false)
      }
      return new Promise((resolve) => {
        wx.showModal({
          title: '清除浏览记录',
          content: `确定清除最近浏览的 ${count} 款香水吗？香水库、喜欢和不喜欢不受影响。`,
          confirmText: '清除',
          confirmColor: '#a44b3a',
          cancelText: '再想想',
          success: (res) => {
            if (!res || !res.confirm) { resolve(false); return }
            store.clearRecent()
            this._refresh(store.getState(), true)
            util.toast('已清除浏览记录')
            resolve(true)
          },
          fail: () => resolve(false),
        })
      })
    },
  },
})
