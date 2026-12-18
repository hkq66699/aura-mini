// 香水详情（分包页面 pkg-perfume/pages/perfume/perfume?key=）。对应 H5 版 src/views/PerfumeView.vue：
//   · 档案：瓶身图、品牌 · 性别、中英文名、年份、评分、香调（点按跳到香库并按该香调筛选）、
//     香调金字塔（前 / 中 / 后调）、代表香料、简介（展开 / 收起）；
//     （不放购买链接：个人主体小程序不能打开外部网页，也不做导购，避免审核被判为「引导至外部交易」）
//   · 标记：喜欢（显示喜欢数）、放入香水库、不喜欢（与香水库互斥，由 store 处理），全部本机优先、自动同步；
//   · 相似香水（engine.similarPerfumes 6 款，横向滑动）；
//   · 香友评论（config.FEATURES.comments）：未开通云同步时只显示「评论功能即将开放」；
//     开通后分页列表（20 条 / 页，游标翻页防错位）、发布（先取昵称；带 requestId，超时重试不会重复）、
//     点赞（本机优先）、删除自己的评论。
// 喜欢数 / 评论点赞数的「叠加」思路与 H5 版相同：服务端返回的计数 + 本机还没同步上去的操作。
const engine = require('../../../lib/engine')
const store = require('../../../lib/store')
const cloud = require('../../../lib/cloud')
const util = require('../../../lib/util')
const config = require('../../../config')
const detailData = require('../../data/detail.js')

const PAGE_SIZE = 20
const COMMENT_MAX = 300
const COMMENT_MIN = 2
const INTRO_PREVIEW = 90
const CATALOG_URL = '/pages/catalog/catalog'
const POST_TIMEOUT = 25000 // 云函数超时 20 秒，客户端多等一点，避免「其实发出去了却提示失败」
const DETAIL_URL = '/pkg-perfume/pages/perfume/perfume?key='
const MAX_STACK = 9 // 小程序页面栈最多 10 层；快满时用 redirectTo 打开相似香水

function charLen(s) {
  return Array.from(String(s || '')).length
}

function thousands(n) {
  return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

function splitNotes(s) {
  return String(s || '').split(/[,，、]/).map((x) => x.trim()).filter(Boolean).join('、')
}

function errCode(err) {
  return (err && err.code) || ''
}
function isNetErr(err) {
  const c = errCode(err)
  return c === 'network' || c === 'timeout' || c === 'cloud'
}

// 发布评论失败时给用户看的话
function postErrorText(err) {
  const c = errCode(err)
  if (c === 'rate_limited') return (err && err.message) || '发得有点快，稍后再试'
  if (c === 'content_risky') return '内容未通过审核，请修改后再发'
  if (isNetErr(err)) return '网络不稳，评论没发出去，内容已保留'
  if (c === 'too_long') return `评论最多 ${COMMENT_MAX} 字，再精简一下吧`
  if (c === 'sec_check_unavailable') return '暂时无法发布，稍后再试'
  if (c === 'invalid') return '评论内容不符合要求，请修改后再发'
  return '发布失败，稍后再试'
}

Component({
  data: {
    state: 'loading', // loading | ok | missing
    key: '',
    item: null, // { k, n, e, img, sub, metaText, yearText, ratingText, countText }
    accords: [], // [{ en, zh, first }]
    pyramid: [], // [{ label, text }]
    sigNotes: [],
    sigText: '',
    intro: '',
    introText: '',
    introLong: false,
    introOpen: false,
    similar: [],

    liked: false,
    owned: false,
    disliked: false,
    likeText: '喜欢',
    likeLabel: '喜欢这瓶香',
    statsError: false,

    // 评论
    commentsOn: false, // 功能开关
    commentsReady: false, // 已开通云同步（否则显示「即将开放」）
    comments: [],
    commentsTotal: 0,
    commentsHead: '',
    commentsLoading: false,
    commentsError: '',
    commentsHasMore: false,
    moreText: '',
    draft: '',
    draftCount: '0/300',
    canPost: false,
    posting: false,
    composerError: '',
    composerHead: '发评论前，先给自己取个昵称',
    nickname: '',
    avatar: '',
    showProfile: false,
    profileHint: '',
  },

  lifetimes: {
    created() {
      this._key = ''
      this._item = null
      this._stats = null // { likes, mine }（服务端为准，不含本机未同步的操作）
      this._comments = [] // 服务端返回的原始评论
      this._localLikes = new Map() // 本页点过的评论赞：id → 目标状态（同步完成后仍用它叠加，直到重新拉列表）
      this._cursor = null // 下一页游标（服务端返回的 nextCursor）
      this._postReq = null // { key, content, id }：发布失败后用同样内容重试时沿用同一个 requestId
      this._loadSeq = 0
      this._statsSeq = 0
      this._postAfterProfile = false
      this._unsub = null
      this._offSynced = null
    },
    detached() {
      this._cleanup()
    },
  },

  methods: {
    // ------------------------------------------------------------ 生命周期
    onLoad(query) {
      const raw = (query && query.key) || ''
      let key = String(raw)
      try { key = decodeURIComponent(key) } catch (e) { /* 保持原样 */ }
      const item = engine.BY_KEY.get(key)
      const commentsOn = !(config.FEATURES && config.FEATURES.comments === false)
      if (!item) {
        this.setData({ state: 'missing', key })
        wx.setNavigationBarTitle({ title: '香水档案' })
        return
      }
      this._key = key
      this._item = item
      wx.setNavigationBarTitle({ title: item.n })
      store.addRecent(key)

      let detail = {}
      try { detail = detailData.loadDetail(key) || {} } catch (e) { detail = {} }
      const intro = String(detail.i || '').trim()
      const introLong = charLen(intro) > INTRO_PREVIEW
      const pyramid = []
      if (detail.t || detail.m || detail.ba) {
        pyramid.push({ label: '前调', text: splitNotes(detail.t) || '—' })
        pyramid.push({ label: '中调', text: splitNotes(detail.m) || '—' })
        pyramid.push({ label: '后调', text: splitNotes(detail.ba) || '—' })
      }
      const sigNotes = engine.signatureNotes(item, 3) || []
      const ae = item.ae || []
      const accords = (item.a || []).map((zh, i) => ({ en: ae[i] || '', zh, first: i === 0 }))
      const card = util.cardOf(item)

      this.setData({
        state: 'ok',
        key,
        item: {
          k: item.k,
          n: item.n,
          e: [item.e, item.be && item.be !== item.b ? item.be : ''].filter(Boolean).join(' · '),
          img: card.img,
          sub: (item.a && item.a[0]) || 'AURA',
          metaText: [item.b, card.gz].filter(Boolean).join(' · '),
          yearText: item.y ? `${item.y} 年` : '',
          ratingText: item.r ? String(item.r) : '',
          countText: item.rc ? `已有 ${thousands(item.rc)} 人评分${item.f ? ' · ' + item.f : ''}` : (item.f || ''),
        },
        accords,
        pyramid,
        sigNotes,
        sigText: sigNotes.join(' · '),
        intro,
        introLong,
        introOpen: false,
        introText: introLong ? Array.from(intro).slice(0, INTRO_PREVIEW).join('') + '…' : intro,
        similar: this._similarCards(),
        commentsOn,
        commentsReady: commentsOn && cloud.isEnabled(),
      })
      this._syncMarks()
      this._syncProfile()

      this._offSynced = store.onSynced((res) => this._onSynced(res))
      if (cloud.isEnabled()) {
        this.loadStats()
        if (commentsOn) this.loadComments(true)
      }
    },

    onShow() {
      if (!this._item) return
      this._syncMarks()
      this._syncProfile()
      this._syncSimilarOwned()
      if (!this._unsub) {
        this._unsub = store.subscribe(() => {
          this._syncMarks()
          this._syncProfile()
          this._syncSimilarOwned()
          if (this._comments.length) this._renderComments()
        })
      }
    },

    onHide() {
      if (this._unsub) { this._unsub(); this._unsub = null }
    },

    onUnload() {
      this._cleanup()
    },

    onPullDownRefresh() {
      const tasks = []
      if (this._item && cloud.isEnabled()) {
        tasks.push(this.loadStats())
        if (this.data.commentsOn) tasks.push(this.loadComments(true))
      }
      return Promise.all(tasks).then(() => {
        wx.stopPullDownRefresh()
        // 已经有内容时刷新失败，页面看起来没变化，用轻提示告诉用户
        if (this.data.statsError || (this.data.commentsError && this._comments.length)) util.toast('刷新失败，请检查网络后再试')
      }, () => { wx.stopPullDownRefresh() })
    },

    onReachBottom() {
      if (this.data.commentsHasMore && !this.data.commentsLoading && !this.data.commentsError) this.loadMore()
    },

    onShareAppMessage() {
      const it = this._item
      if (!it) return { title: 'AURA 香氛 · 找到适合你的香', path: '/pages/home/home' }
      return {
        title: `${it.b ? it.b + ' ' : ''}${it.n} · AURA 香水档案`,
        path: DETAIL_URL + encodeURIComponent(it.k),
      }
    },

    _cleanup() {
      if (this._unsub) { this._unsub(); this._unsub = null }
      if (this._offSynced) { this._offSynced(); this._offSynced = null }
    },

    // ------------------------------------------------------------ 标记
    _likeCount() {
      if (!this._stats) return 0
      let n = this._stats.likes
      const op = store.pendingOpsFor('liked').find((o) => o.key === this._key)
      if (op && op.on !== this._stats.mine) n += op.on ? 1 : -1
      return Math.max(0, n)
    },

    _syncMarks() {
      const k = this._key
      if (!k) return
      const liked = store.isLiked(k)
      const n = this._likeCount()
      const next = {
        liked,
        owned: store.isOwned(k),
        disliked: store.isDisliked(k),
        likeText: n > 0 ? `喜欢 ${n}` : '喜欢',
        likeLabel: liked ? '取消喜欢' : '喜欢这瓶香',
      }
      const d = this.data
      if (Object.keys(next).some((f) => d[f] !== next[f])) this.setData(next)
    },

    _onSynced(res) {
      const counts = res && res.likeCounts
      if (!this._stats || !counts || !Object.prototype.hasOwnProperty.call(counts, this._key)) return
      const op = store.pendingOpsFor('liked').find((o) => o.key === this._key)
      // 同步回执里的计数已包含刚同步上去的操作；还有新的待同步操作时，服务端状态与它相反
      this._stats = { likes: Number(counts[this._key]) || 0, mine: op ? !op.on : store.isLiked(this._key) }
      this._syncMarks()
    },

    onLike() {
      if (!this._key) return
      const on = store.toggleLiked(this._key)
      this._syncMarks()
      util.toast(on ? '已喜欢这瓶香' : '已取消喜欢')
    },

    onOwn() {
      if (!this._key) return Promise.resolve()
      const key = this._key
      if (store.isOwned(key)) {
        // 移出香水库会影响推荐，先确认一下
        return new Promise((resolve) => {
          wx.showModal({
            title: '移出香水库',
            content: '移出后，推荐里将不再参考这瓶香。',
            confirmText: '移出',
            cancelText: '再想想',
            success: (res) => resolve(!!(res && res.confirm)),
            fail: () => resolve(false),
          })
        }).then((ok) => {
          if (!ok || key !== this._key) return
          store.setOwned(key, false)
          this._syncMarks()
          util.toast('已移出香水库')
        })
      }
      const wasDisliked = store.isDisliked(key)
      store.setOwned(key, true)
      this._syncMarks()
      util.toast(wasDisliked ? '已放入香水库，并取消「不喜欢」' : '已放入香水库')
      return Promise.resolve()
    },

    onDislike() {
      if (!this._key) return
      const wasOwned = store.isOwned(this._key)
      const on = store.toggleDisliked(this._key)
      this._syncMarks()
      if (on) util.toast(wasOwned ? '已标记不喜欢，并移出香水库' : '已标记不喜欢，会减少相似香调的推荐')
      else util.toast('已取消「不喜欢」')
    },

    // ------------------------------------------------------------ 内容交互
    onAccord(e) {
      const en = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.en
      if (!en) return
      util.openCatalog({ a: en })
    },

    onToggleIntro() {
      const open = !this.data.introOpen
      const intro = this.data.intro
      this.setData({
        introOpen: open,
        introText: open ? intro : Array.from(intro).slice(0, INTRO_PREVIEW).join('') + '…',
      })
    },

    _similarCards() {
      if (!this._item) return []
      return engine.similarPerfumes(this._item, 6).map((x) => {
        const c = util.cardOf(x)
        c.o = store.isOwned(x.k)
        return c
      })
    },

    _syncSimilarOwned() {
      const list = this.data.similar || []
      const patch = {}
      list.forEach((c, i) => {
        const o = store.isOwned(c.k)
        if (o !== c.o) patch[`similar[${i}].o`] = o
      })
      if (Object.keys(patch).length) this.setData(patch)
    },

    onSimilar(e) {
      const key = e && e.detail && e.detail.key
      if (!key) return
      const url = DETAIL_URL + encodeURIComponent(key)
      const depth = typeof getCurrentPages === 'function' ? getCurrentPages().length : 0
      if (depth >= MAX_STACK) wx.redirectTo({ url })
      else wx.navigateTo({ url })
    },

    goCatalog() {
      wx.switchTab({ url: CATALOG_URL })
    },

    goBack() {
      const depth = typeof getCurrentPages === 'function' ? getCurrentPages().length : 0
      if (depth > 1) wx.navigateBack({ delta: 1 })
      else wx.switchTab({ url: '/pages/home/home' })
    },

    // ------------------------------------------------------------ 互动数据
    loadStats() {
      if (!this._key || !cloud.isEnabled()) return Promise.resolve()
      const key = this._key
      const seq = ++this._statsSeq
      return cloud.call('perfumeStats', { key }).then((data) => {
        if (seq !== this._statsSeq || key !== this._key) return
        const d = data || {}
        const mine = (d.mine && typeof d.mine === 'object') ? d.mine : {}
        this._stats = { likes: Number(d.likes) || 0, mine: !!mine.liked }
        // 以服务端的「我对它的状态」校正本机（换过手机、在别处改过等）；本机有待同步的操作时以本机为准
        if (typeof mine.liked === 'boolean') store.reconcile('liked', key, mine.liked)
        if (typeof mine.owned === 'boolean') store.reconcile('owned', key, mine.owned)
        if (typeof mine.disliked === 'boolean') store.reconcile('disliked', key, mine.disliked)
        if (this.data.statsError) this.setData({ statsError: false })
        this._syncMarks()
      }).catch(() => {
        if (seq !== this._statsSeq) return
        // 统计失败不影响浏览与标记，只给一个重试入口
        this.setData({ statsError: true })
      })
    },

    onRetryStats() {
      return this.loadStats()
    },

    // ------------------------------------------------------------ 评论
    _wantedCommentLikes() {
      const want = new Map(this._localLikes)
      for (const op of store.pendingOpsFor('commentLiked')) want.set(op.key, op.on)
      return want
    },

    _commentView(c, want) {
      let liked = !!c.likedByMe
      let likes = Math.max(0, Number(c.likes) || 0)
      if (want.has(c.id) && want.get(c.id) !== liked) {
        liked = want.get(c.id)
        likes = Math.max(0, likes + (liked ? 1 : -1))
      }
      const nickname = c.nickname || '香友'
      return {
        id: c.id,
        nickname,
        avatar: c.avatar || '',
        content: c.content || '',
        timeText: util.timeAgo(c.createdAt) || '刚刚',
        liked,
        likeText: likes > 0 ? String(likes) : '赞',
        likeLabel: liked ? '取消点赞' : '点赞',
        isMine: !!c.isMine,
      }
    },

    _renderComments(extra) {
      const want = this._wantedCommentLikes()
      const comments = this._comments.map((c) => this._commentView(c, want))
      const total = Math.max(this.data.commentsTotal, 0)
      const left = Math.max(0, total - comments.length)
      const next = Object.assign({
        comments,
        commentsHead: total > 0 ? `${total} 条 · 真实香友分享` : '',
        moreText: left > 0 ? `查看更早的评论（还有 ${left} 条）` : '查看更早的评论',
      }, extra || {})
      this.setData(next)
    },

    _setTotal(total) {
      this.setData({ commentsTotal: Math.max(0, Number(total) || 0) })
    },

    // reset=true（默认）重新拉第一页；reset=false 用游标拉下一页
    loadComments(reset) {
      if (!this._key || !cloud.isEnabled() || !this.data.commentsOn) return Promise.resolve()
      const key = this._key
      const first = reset !== false || !this._cursor
      const seq = ++this._loadSeq
      const params = { key, limit: PAGE_SIZE }
      if (!first) params.cursor = this._cursor
      this.setData({ commentsLoading: true, commentsError: '' })
      return cloud.call('listComments', params).then((data) => {
        if (seq !== this._loadSeq || key !== this._key) return
        const d = data || {}
        const items = Array.isArray(d.items) ? d.items : []
        if (first) {
          this._comments = items
          this._localLikes.clear()
        } else {
          const seen = new Set(this._comments.map((c) => c.id))
          this._comments = this._comments.concat(items.filter((c) => !seen.has(c.id)))
        }
        this._cursor = d.hasMore && d.nextCursor ? d.nextCursor : null
        this.setData({ commentsTotal: Math.max(Number(d.total) || 0, this._comments.length) })
        this._renderComments({ commentsLoading: false, commentsHasMore: !!this._cursor })
      }).catch(() => {
        if (seq !== this._loadSeq) return
        const next = {
          commentsLoading: false,
          commentsError: first ? '评论没加载出来，可能是网络不稳' : '更早的评论没加载出来',
        }
        if (!first) next.moreText = '加载失败，点击重试'
        this.setData(next)
      })
    },

    onRetryComments() {
      return this.loadComments(true)
    },

    loadMore() {
      if (this.data.commentsLoading || !this._cursor) return Promise.resolve()
      return this.loadComments(false)
    },

    onCommentLike(e) {
      const id = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id
      if (!id) return
      const view = this.data.comments.find((c) => c.id === id)
      if (!view) return
      const want = !view.liked
      this._localLikes.set(id, want)
      // 本机记录与服务端可能不一致（例如换了手机）：force 保证这次操作一定进入同步队列
      store.setCommentLiked(id, want, { force: true })
      this._renderComments()
    },

    onDeleteComment(e) {
      const id = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id
      if (!id) return Promise.resolve()
      return new Promise((resolve) => {
        wx.showModal({
          title: '删除评论',
          content: '确定删除这条评论吗？删除后不可恢复。',
          confirmText: '删除',
          confirmColor: '#a44b3a',
          cancelText: '再想想',
          success: (res) => resolve(!!(res && res.confirm)),
          fail: () => resolve(false),
        })
      }).then((ok) => {
        if (!ok) return
        return cloud.call('deleteComment', { id }).then(() => {
          this._removeComment(id)
          util.toast('评论已删除')
          this.loadStats()
        }).catch((err) => {
          if (errCode(err) === 'not_found') {
            this._removeComment(id)
            util.toast('这条评论已经删除了')
          } else if (isNetErr(err)) {
            util.toast('网络不稳，评论没删掉，稍后再试')
          } else {
            util.toast('删除失败，稍后再试')
          }
        })
      })
    },

    _removeComment(id) {
      const before = this._comments.length
      this._comments = this._comments.filter((c) => c.id !== id)
      if (this._comments.length !== before) this.setData({ commentsTotal: Math.max(0, this.data.commentsTotal - 1) })
      this._renderComments()
    },

    _syncProfile() {
      const p = store.getState().profile || {}
      const nickname = p.nickname || ''
      const avatar = p.avatar || ''
      if (nickname === this.data.nickname && avatar === this.data.avatar) return
      this.setData({
        nickname,
        avatar,
        composerHead: nickname ? `以「${nickname}」的身份发表` : '发评论前，先给自己取个昵称',
      })
    },

    onDraft(e) {
      const value = String((e && e.detail && e.detail.value) || '')
      const n = charLen(value)
      this.setData({
        draft: value,
        draftCount: `${n}/${COMMENT_MAX}`,
        canPost: value.trim().length > 0 && n <= COMMENT_MAX,
        composerError: '',
      })
    },

    onPost() {
      if (this.data.posting) return Promise.resolve(false)
      const content = String(this.data.draft || '').trim()
      if (!content) { util.toast('写点什么再发吧'); return Promise.resolve(false) }
      if (charLen(content) < COMMENT_MIN) { util.toast(`评论至少写 ${COMMENT_MIN} 个字`); return Promise.resolve(false) }
      if (charLen(content) > COMMENT_MAX) { util.toast(`评论最多 ${COMMENT_MAX} 字`); return Promise.resolve(false) }
      if (!store.getState().profile.nickname) {
        this._postAfterProfile = true
        this.setData({ showProfile: true, profileHint: '发评论前，先给自己取个昵称' })
        return Promise.resolve(false)
      }
      return this._post(content)
    },

    _requestId(content) {
      const r = this._postReq
      if (r && r.key === this._key && r.content === content) return r.id
      let id = Date.now().toString(36)
      while (id.length < 24) id += Math.random().toString(36).slice(2)
      id = id.replace(/[^a-z0-9]/gi, '').slice(0, 24)
      this._postReq = { key: this._key, content, id }
      return id
    },

    _post(content) {
      const key = this._key
      const requestId = this._requestId(content)
      this.setData({ posting: true, composerError: '' })
      return cloud.call('createComment', { key, content, requestId }, { timeout: POST_TIMEOUT }).then((data) => {
        this._postReq = null
        const item = data && data.item
        if (item && key === this._key) {
          this._comments = [item].concat(this._comments.filter((c) => c.id !== item.id))
          this.setData({ commentsTotal: this.data.commentsTotal + 1 })
        }
        this.setData({ draft: '', draftCount: `0/${COMMENT_MAX}`, canPost: false, posting: false })
        this._renderComments()
        util.toast('评论发布成功')
        this.loadStats()
        return true
      }).catch((err) => {
        const msg = postErrorText(err)
        // 草稿保留，用户改一改或稍后再点发布
        this.setData({ posting: false, composerError: msg })
        util.toast(msg, 3000)
        return false
      })
    },

    onEditProfile() {
      this._postAfterProfile = false
      this.setData({ showProfile: true, profileHint: '' })
    },

    onProfileSaved() {
      this.setData({ showProfile: false })
      this._syncProfile()
      if (!this._postAfterProfile) return Promise.resolve(false)
      this._postAfterProfile = false
      const content = String(this.data.draft || '').trim()
      if (!content) return Promise.resolve(false)
      return this._post(content)
    },

    onProfileClose() {
      this._postAfterProfile = false
      this.setData({ showProfile: false })
    },
  },
})
