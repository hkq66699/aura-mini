<template>
  <div v-if="item" class="detail">
    <div class="dtop">
      <button class="round-btn" aria-label="返回" @click="goBack"><AppIcon name="left" /></button>
      <span class="dtop-title">香水档案</span>
      <div class="more-wrap">
        <button class="round-btn" :class="{ disliked }" aria-label="更多" @click="showMore = !showMore">
          <AppIcon name="more" />
        </button>
      </div>
    </div>
    <div v-if="showMore" class="more-mask" @click="showMore = false"></div>
    <div v-if="showMore" class="more-menu card">
      <button class="more-item" :class="{ danger: disliked }" @click="onDislike">
        <AppIcon name="heart" /> {{ disliked ? '取消「不喜欢」' : '不喜欢这瓶香' }}
      </button>
      <p class="more-note">标记后，这瓶香不会再被推荐，香调相近的香也会排得更靠后；可在「我的」里随时取消。</p>
    </div>

    <div class="dcontent">
      <div class="dmedia">
        <SafeImage :src="imgUrl(item)" :alt="item.n" :text="item.n" loading="eager" />
        <span v-if="item.r" class="drating"><b>{{ item.r }}</b><i>分</i></span>
      </div>

      <section class="dhead">
        <div class="dmeta-line">
          <span class="pill gold">{{ item.b }}</span>
          <span v-if="item.g" class="pill grey">{{ genderZh(item.g) }}</span>
          <span v-if="item.y" class="pill grey">{{ item.y }} 年</span>
        </div>
        <h1 class="dname">{{ item.n }}</h1>
        <p class="dename">{{ item.e }}<template v-if="item.be && item.be !== item.b"> · {{ item.be }}</template></p>
        <div class="daccords">
          <span v-for="(a, i) in item.a || []" :key="a" :class="{ first: i === 0 }">{{ a }}</span>
        </div>
        <p class="drating-count" v-if="item.rc">已有 {{ item.rc.toLocaleString() }} 人评分<template v-if="item.f"> · {{ item.f }}</template></p>
        <a v-if="detail.p?.u" class="dshop-link" :href="detail.p.u" target="_blank" rel="noopener">
          <AppIcon name="bag" /> {{ detail.p?.v ? '京东已核商品，查看参考价' : '去京东搜同款' }} <AppIcon name="arrow" />
        </a>
      </section>

      <section v-if="detailState === 'loading'" class="card block detail-skel">
        <div class="skeleton sk-line"></div><div class="skeleton sk-line short"></div><div class="skeleton sk-line"></div>
      </section>
      <section v-else-if="detailState === 'error'" class="card block detail-err">
        <p>香调详情没加载出来，可能是网络不稳。</p>
        <button class="btn-ghost" @click="fetchDetail(item.k)">重新加载</button>
      </section>
      <template v-else>
        <section class="card block" v-if="detail.t || detail.m || detail.ba">
          <div class="block-title"><span>香调金字塔</span><small>前 · 中 · 后调</small></div>
          <div class="pyramid">
            <div class="pyramid-row"><label>前调</label><p>{{ detail.t || '—' }}</p></div>
            <div class="pyramid-row"><label>中调</label><p>{{ detail.m || '—' }}</p></div>
            <div class="pyramid-row"><label>后调</label><p>{{ detail.ba || '—' }}</p></div>
          </div>
        </section>

        <section class="card block" v-if="detail.i">
          <div class="block-title"><span>关于这瓶香</span><small>香水故事</small></div>
          <p class="intro">{{ detail.i }}</p>
        </section>
      </template>

      <!-- 香友评论区 -->
      <section class="comments" id="comments">
        <div class="block-title plain">
          <span>香友评论</span>
          <small>{{ commentsTotal }} 条 · 真实香友分享</small>
        </div>

        <div class="card comment-composer">
          <template v-if="auth.user">
            <div class="composer-head">以 <b>{{ auth.user.nickname }}</b> 的身份评论这瓶香</div>
            <textarea
              v-model="draft"
              maxlength="500"
              rows="3"
              placeholder="这瓶香给你什么感觉？说说你的真实体验…"
            ></textarea>
            <div class="composer-foot">
              <span>{{ draft.trim().length }}/500</span>
              <button class="btn-primary composer-btn" :disabled="!canPost || posting" @click="postComment">
                {{ posting ? '发布中…' : '发布评论' }}
              </button>
            </div>
          </template>
          <template v-else>
            <div class="comment-login">
              <div>
                <b>登录后参与讨论</b>
                <p>发表评论、给香友点赞，和大家交流这瓶香的真实感受。</p>
              </div>
              <button class="btn-primary composer-btn" @click="openAuth('login')">登录 / 注册</button>
            </div>
          </template>
        </div>

        <div v-if="commentsLoading && !comments.length" class="comments-empty">评论加载中…</div>
        <div v-else-if="commentsError && !comments.length" class="comments-empty">
          {{ commentsError }}
          <button class="link-btn underline" @click="loadComments(item.k)">重试</button>
        </div>
        <div v-else-if="!comments.length" class="comments-empty">还没有人评论这瓶香，来写第一条吧。</div>
        <ul v-else class="comment-list">
          <li v-for="c in comments" :key="c.id" class="card comment-item">
            <div class="comment-head">
              <div class="comment-avatar">{{ (c.author?.nickname || '香').slice(0, 1) }}</div>
              <div class="comment-meta">
                <b>{{ c.author?.nickname || '香友' }}</b>
                <span>{{ timeAgo(c.createdAt) }}</span>
              </div>
              <button v-if="c.canDelete" class="comment-del icon-btn" aria-label="删除我的评论" :disabled="c.deleting" @click="deleteComment(c)">
                <AppIcon name="trash" />
              </button>
            </div>
            <p class="comment-text">{{ c.content }}</p>
            <div class="comment-foot">
              <button class="comment-like" :class="{ on: c.likedByMe }" :aria-label="c.likedByMe ? '取消点赞' : '点赞'" @click="likeComment(c)">
                <AppIcon name="heart" /> {{ c.likeCount ? c.likeCount : '赞' }}
              </button>
            </div>
          </li>
        </ul>
        <button v-if="commentsHasMore" class="btn-ghost btn-block more-comments" :disabled="commentsLoading" @click="loadMoreComments">
          {{ commentsLoading ? '加载中…' : (commentsError ? '加载失败，点击重试' : `查看更早的评论（还有 ${Math.max(0, commentsTotal - comments.length)} 条）`) }}
        </button>
      </section>

      <section class="similar">
        <div class="block-title plain"><span>气味相近的香</span><small>相似香调</small></div>
        <div class="similar-scroll no-scrollbar">
          <div v-for="s in similar" :key="s.k" class="sim-item">
            <PerfumeCard :item="s" :owned="inWardrobe(s.k)" />
          </div>
        </div>
      </section>
    </div>

    <!-- 底部操作栏 -->
    <div class="dbottom">
      <button class="dact" :class="{ on: liked }" :aria-label="liked ? '取消喜欢' : '喜欢这瓶香'" @click="onLikePerfume">
        <AppIcon name="heart" /><span>喜欢 {{ likeCount || '' }}</span>
      </button>
      <button class="dwardrobe" :class="{ owned }" @click="onToggleWardrobe">
        <AppIcon :name="owned ? 'check' : 'plus'" />{{ owned ? '已在香水库' : '加入香水库' }}
      </button>
      <button class="dcomment" @click="scrollToComments">
        <AppIcon name="comment" /> 评论 {{ commentsTotal || '' }}
      </button>
    </div>
  </div>

  <div v-else class="missing">
    <div class="missing-mark">A</div>
    <h2>没有找到这瓶香水</h2>
    <p>小程序版收录了 1,000 款热门香水，可能这瓶不在其中。</p>
    <button class="btn-primary" @click="router.replace('/catalog')">去香库看看</button>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import PerfumeCard from '@/components/PerfumeCard.vue'
import SafeImage from '@/components/SafeImage.vue'
import AppIcon from '@/components/AppIcon.vue'
import { BY_KEY, imgUrl, genderZh, loadDetail } from '@/data/index.js'
import { similarPerfumes } from '@/lib/engine.js'
import { store, inWardrobe, addWardrobe, removeWardrobe, toggleDislike, pushRecent, toast } from '@/lib/store.js'
import {
  auth, openAuth, apiFetch, togglePerfumeLike, setCommentLike, pendingOpsFor, onSynced,
} from '@/lib/auth.js'

const route = useRoute()
const router = useRouter()
const showMore = ref(false)
const item = computed(() => BY_KEY.get(String(route.params.key || '')))
const owned = computed(() => !!item.value && inWardrobe(item.value.k))
const disliked = computed(() => !!item.value && store.disliked.includes(item.value.k))
const similar = computed(() => (item.value ? similarPerfumes(item.value, 6) : []))

// 详情长文本按需加载（STB-05）
const detail = ref({})
const detailState = ref('loading') // loading | ok | error
async function fetchDetail(key) {
  detailState.value = 'loading'
  try {
    const d = await loadDetail(key)
    if (item.value?.k !== key) return
    detail.value = d
    detailState.value = 'ok'
  } catch (e) {
    if (item.value?.k === key) detailState.value = 'error'
  }
}

// 互动：喜欢数（乐观更新，见 auth.likeCounts）、评论区（分页 20 条）
const PAGE_SIZE = 20
const likeCount = computed(() => (item.value ? auth.likeCounts[item.value.k] || 0 : 0))
const liked = computed(() => !!item.value && auth.liked.includes(item.value.k))
const comments = ref([])
const commentsTotal = ref(0)
const commentsAnchor = ref(0)
const commentsPage = ref(0)
const commentsHasMore = ref(false)
const commentsLoading = ref(false)
const commentsError = ref('')
const draft = ref('')
const posting = ref(false)
const canPost = computed(() => {
  const n = draft.value.trim().length
  return n >= 2 && n <= 500
})

watch(item, (it) => {
  showMore.value = false
  if (it) {
    pushRecent(it.k)
    fetchDetail(it.k)
    loadStats(it.k)
    loadComments(it.k)
  } else {
    comments.value = []
    commentsTotal.value = 0
  }
}, { immediate: true })

// 登录 / 退出后刷新评论里的「我的点赞 / 可删除」状态
watch(() => auth.user?.id || '', (id, oldId) => {
  if (id === oldId || !item.value) return
  loadStats(item.value.k)
  loadComments(item.value.k)
})

// 同步队列回执：用服务端返回的真实计数校正乐观更新
const offSynced = onSynced((op, data) => {
  if (op.type === 'commentLike' && data) {
    const c = comments.value.find((x) => x.id === op.key)
    if (c && !pendingOpsFor('commentLike').some((o) => o.key === op.key)) {
      c.likedByMe = !!data.liked
      c.likeCount = data.likeCount ?? c.likeCount
    }
  }
  if (op.type === 'commentLikeLocal') {
    const c = comments.value.find((x) => x.id === op.key)
    if (c && c.likedByMe !== op.active) {
      c.likedByMe = op.active
      c.likeCount = Math.max(0, (c.likeCount || 0) + (op.active ? 1 : -1))
    }
  }
})
onBeforeUnmount(offSynced)

async function loadStats(key) {
  try {
    const data = await apiFetch(`/api/interactions?perfumeKey=${encodeURIComponent(key)}`)
    if (item.value?.k !== key) return
    // 还有未同步的喜欢操作时保留本机的乐观计数
    if (!pendingOpsFor('like').some((o) => o.key === key)) auth.likeCounts[key] = data.stats?.likes || 0
    if (auth.user && data.mine && !pendingOpsFor('like').some((o) => o.key === key)) {
      const has = auth.liked.includes(key)
      if (data.mine.liked && !has) auth.liked = [key, ...auth.liked]
      if (!data.mine.liked && has) auth.liked = auth.liked.filter((k) => k !== key)
    }
  } catch (e) { /* 统计失败不阻塞详情页 */ }
}

// 本机还没同步成功的评论点赞，叠加到服务端数据上，刷新后状态一致
function overlayCommentLikes(list) {
  const pending = new Map(pendingOpsFor('commentLike').map((o) => [o.key, o.active]))
  for (const c of list) {
    if (!pending.has(c.id)) continue
    const want = pending.get(c.id)
    if (c.likedByMe !== want) {
      c.likedByMe = want
      c.likeCount = Math.max(0, (c.likeCount || 0) + (want ? 1 : -1))
    }
  }
  return list
}

async function loadComments(key, page = 1) {
  commentsLoading.value = true
  commentsError.value = ''
  try {
    const anchor = page > 1 ? `&anchor=${commentsAnchor.value}` : ''
    const data = await apiFetch(`/api/comments?perfumeKey=${encodeURIComponent(key)}&page=${page}&limit=${PAGE_SIZE}${anchor}`)
    if (item.value?.k !== key) return
    const items = overlayCommentLikes(data.items || [])
    if (page === 1) {
      comments.value = items
      commentsAnchor.value = data.anchor ?? data.total ?? items.length
    } else {
      const seen = new Set(comments.value.map((c) => c.id))
      comments.value.push(...items.filter((c) => !seen.has(c.id)))
    }
    commentsTotal.value = data.total ?? comments.value.length
    commentsPage.value = page
    commentsHasMore.value = !!data.hasMore
  } catch (e) {
    if (item.value?.k === key) {
      if (page === 1) { comments.value = []; commentsTotal.value = 0 }
      commentsError.value = e?.message || '评论加载失败，请稍后再试'
    }
  } finally {
    if (item.value?.k === key) commentsLoading.value = false
  }
}

function loadMoreComments() {
  if (!item.value || commentsLoading.value) return
  loadComments(item.value.k, commentsError.value ? commentsPage.value + 1 : commentsPage.value + 1)
}

function goBack() {
  if (window.history.state?.back) router.back()
  else router.push('/')
}

function scrollToComments() {
  document.getElementById('comments')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function onLikePerfume() {
  if (!item.value) return
  togglePerfumeLike(item.value.k) // 未登录时会弹登录，并在登录成功后自动完成「喜欢」
}

async function postComment() {
  if (!item.value || posting.value) return
  if (!auth.user) {
    openAuth('login')
    return
  }
  const content = draft.value.trim()
  if (content.length < 2) {
    toast('评论至少写 2 个字')
    return
  }
  posting.value = true
  try {
    const data = await apiFetch('/api/comments', {
      method: 'POST',
      body: { action: 'create', perfumeKey: item.value.k, content },
    })
    comments.value.unshift(data.item)
    commentsTotal.value += 1
    commentsAnchor.value += 1
    draft.value = ''
    toast('评论发布成功')
  } catch (e) {
    toast(e?.code === 'timeout' || e?.code === 'network'
      ? '网络不稳，评论没发出去，内容已保留，稍后再点发布'
      : (e?.message || '发布失败，请稍后再试'), 3200)
  } finally {
    posting.value = false
  }
}

function likeComment(c) {
  if (!auth.user) {
    openAuth('login', { type: 'likeComment', key: c.id, perfumeKey: item.value?.k })
    return
  }
  setCommentLike(c.id, !c.likedByMe) // 乐观更新由 onSynced 的本地回执完成
}

async function deleteComment(c) {
  if (!window.confirm('确定删除这条评论吗？删除后不可恢复。')) return
  c.deleting = true
  try {
    await apiFetch('/api/comments', {
      method: 'POST',
      body: { action: 'delete', id: c.id },
    })
    const idx = comments.value.findIndex((x) => x.id === c.id)
    if (idx >= 0) comments.value.splice(idx, 1)
    commentsTotal.value = Math.max(0, commentsTotal.value - 1)
    toast('评论已删除')
  } catch (e) {
    toast(e?.message || '删除失败，请稍后再试')
  } finally {
    c.deleting = false
  }
}

function timeAgo(iso) {
  const t = new Date(iso).getTime()
  if (!t) return '刚刚'
  const diff = Date.now() - t
  if (diff < 60 * 1000) return '刚刚'
  if (diff < 3600 * 1000) return `${Math.floor(diff / 60000)} 分钟前`
  if (diff < 86400 * 1000) return `${Math.floor(diff / 3600000)} 小时前`
  if (diff < 7 * 86400 * 1000) return `${Math.floor(diff / 86400000)} 天前`
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function onToggleWardrobe() {
  if (!item.value) return
  if (inWardrobe(item.value.k)) removeWardrobe(item.value.k)
  else addWardrobe(item.value.k) // 加入香水库时自动取消「不喜欢」
}

function onDislike() {
  if (!item.value) return
  toggleDislike(item.value.k)
  showMore.value = false
}
</script>

<style scoped>
.detail { padding-bottom: 96px; }
.dtop {
  position: sticky; top: 0; z-index: 30; display: flex; align-items: center; justify-content: space-between;
  height: 56px; padding: 0 10px; background: rgba(250, 248, 244, .9); backdrop-filter: blur(16px);
}
.round-btn {
  width: 44px; height: 44px; border-radius: 50%; border: 1px solid var(--line); background: var(--paper);
  display: grid; place-items: center; cursor: pointer; color: var(--ink); padding: 0;
}
.round-btn.disliked { color: var(--danger); border-color: rgba(164, 75, 58, .35); background: #fbeeea; }
.dtop-title { font-family: var(--serif); font-size: 16px; letter-spacing: .06em; }
.more-wrap { position: relative; }
.more-mask { position: fixed; inset: 0; z-index: 45; background: transparent; }
.more-menu { position: fixed; z-index: 60; top: 54px; right: max(16px, calc((100vw - 480px) / 2 + 16px)); width: 220px; padding: 8px; }
.more-item { display: flex; align-items: center; gap: 7px; width: 100%; min-height: 44px; border: 0; background: transparent; padding: 0 8px; border-radius: 10px; font-size: 14px; color: var(--soft-text); cursor: pointer; text-align: left; }
.more-item svg { font-size: 15px; }
.more-item.danger { color: var(--danger); }
.more-item:hover { background: #f6f3ec; }
.more-note { font-size: 12px; line-height: 1.6; color: var(--muted); padding: 4px 8px 4px; margin: 0; }
.dshop-link { display: inline-flex; align-items: center; gap: 5px; margin-top: 4px; min-height: 44px; font-size: 13px; color: var(--forest); text-decoration: underline; text-underline-offset: 4px; text-decoration-color: rgba(41, 75, 56, .3); }
.dshop-link svg { font-size: 13px; }
.dcontent { padding: 6px 16px 0; }
.dmedia {
  position: relative; width: 100%; aspect-ratio: 1 / .92; border-radius: 22px; overflow: hidden;
  background: linear-gradient(160deg, #f3efe5, #e7e1d4); border: 1px solid var(--line);
}
.dmedia { font-size: 34px; }
.dmedia img { width: 100%; height: 100%; object-fit: contain; padding: 8px; }
.drating {
  position: absolute; right: 14px; bottom: 14px; background: rgba(41, 75, 56, .92); color: #fff;
  display: flex; align-items: baseline; gap: 3px; padding: 6px 12px; border-radius: 999px; backdrop-filter: blur(6px);
}
.drating b { font-family: var(--serif); font-size: 20px; font-weight: 500; line-height: 1; }
.drating i { font-style: normal; font-size: 11px; opacity: .9; }
.dhead { padding: 16px 2px 4px; }
.dmeta-line { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 9px; }
.dname { font-family: var(--serif); font-size: 28px; font-weight: 400; line-height: 1.25; }
.dename { font-size: 13px; color: var(--muted); margin-top: 4px; letter-spacing: .02em; }
.daccords { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 12px; }
.daccords span { font-size: 12px; padding: 4px 10px; border-radius: 999px; background: var(--forest-soft); color: var(--forest); border: 1px solid rgba(41, 75, 56, .1); }
.daccords span.first { background: var(--forest); color: #fff; border-color: var(--forest); }
.drating-count { font-size: 12px; color: var(--muted); margin-top: 9px; }
.block { margin-top: 14px; padding: 16px 14px; }
.block-title { display: flex; align-items: baseline; justify-content: space-between; margin-bottom: 11px; }
.block-title.plain { margin-bottom: 10px; padding: 0 2px; }
.block-title span { font-family: var(--serif); font-size: 17px; }
.block-title small { font-size: 11px; letter-spacing: .06em; color: var(--gold-text); }
.pyramid { display: grid; gap: 10px; }
.pyramid-row { display: grid; grid-template-columns: 42px 1fr; gap: 10px; align-items: start; }
.pyramid-row label { font-size: 12px; color: var(--forest); background: var(--forest-soft); border-radius: 8px; padding: 4px 0; text-align: center; }
.pyramid-row p { font-size: 13px; line-height: 1.75; color: var(--soft-text); margin: 0; }
.intro { font-size: 13px; line-height: 1.85; color: var(--soft-text); white-space: pre-line; }
.similar { margin-top: 20px; }
.similar-scroll { display: flex; gap: 10px; overflow-x: auto; margin: 0 -16px; padding: 2px 16px 8px; }
.sim-item { flex: 0 0 138px; }
.dbottom {
  position: fixed; left: 50%; bottom: 0; transform: translateX(-50%); width: 100%; max-width: 480px; z-index: 40;
  display: flex; align-items: center; gap: 6px; padding: 10px 12px calc(10px + env(safe-area-inset-bottom));
  background: rgba(250, 248, 244, .94); backdrop-filter: blur(18px); border-top: 1px solid var(--line);
}
.dact {
  flex: 0 0 52px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
  border: 0; background: transparent; font-size: 11px; color: var(--muted); cursor: pointer; padding: 4px 0;
  white-space: nowrap; min-height: 44px;
}
.dact:disabled { opacity: .6; }
.dact.on { color: var(--danger); }
.dact.on svg { fill: rgba(164, 75, 58, .16); }
.dact svg { font-size: 18px; }
.dwardrobe {
  flex: 1; min-width: 0; height: 46px; border-radius: 13px; border: 1px solid var(--forest); background: var(--paper); color: var(--forest);
  display: flex; align-items: center; justify-content: center; gap: 4px; font-size: 14px; font-weight: 500; cursor: pointer;
  white-space: nowrap;
}
.dwardrobe.owned { background: var(--forest-soft); }
.dcomment {
  flex: 1; min-width: 0; height: 46px; border-radius: 13px; border: 0; background: var(--forest); color: #fff;
  display: flex; align-items: center; justify-content: center; gap: 4px; font-size: 14px; font-weight: 500;
  white-space: nowrap; cursor: pointer;
}
.comments { margin-top: 20px; scroll-margin-top: 58px; }
.comment-composer { padding: 13px; }
.composer-head { font-size: 12px; color: var(--muted); margin-bottom: 8px; }
.composer-head b { color: var(--forest); font-weight: 600; }
.comment-composer textarea {
  display: block; width: 100%; min-height: 78px; resize: vertical; outline: none;
  border: 1px solid var(--line); background: #fff; border-radius: 12px; padding: 10px 12px;
  font-size: 14px; line-height: 1.7; color: var(--ink);
}
.comment-composer textarea:focus { border-color: var(--forest); }
.composer-foot { display: flex; align-items: center; justify-content: space-between; margin-top: 9px; }
.composer-foot span { font-size: 12px; color: var(--muted); }
.composer-btn { min-height: 44px; padding: 0 16px; font-size: 14px; border-radius: 11px; }
.comment-login { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.comment-login b { font-size: 13px; color: var(--ink); }
.comment-login p { font-size: 12px; color: var(--muted); margin-top: 3px; line-height: 1.55; }
.comment-login .composer-btn { flex-shrink: 0; }
.comments-empty {
  text-align: center; font-size: 13px; color: var(--muted); padding: 20px 0 6px;
}
.comment-list { display: grid; gap: 9px; margin-top: 10px; }
.comment-item { padding: 12px 13px 10px; }
.comment-head { display: flex; align-items: center; gap: 9px; }
.comment-avatar {
  width: 30px; height: 30px; border-radius: 50%; background: var(--forest-soft); color: var(--forest);
  display: grid; place-items: center; font-family: var(--serif); font-size: 13px; flex-shrink: 0;
  border: 1px solid rgba(41, 75, 56, .12);
}
.comment-meta { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.comment-meta b { font-size: 13px; font-weight: 600; color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.comment-meta span { font-size: 11px; color: var(--muted); }
.comment-del { color: var(--muted); margin: -8px -10px -8px 0; }
.comment-del:hover { color: var(--danger); }
.comment-text {
  font-size: 14px; line-height: 1.75; color: var(--soft-text); margin: 9px 0 2px;
  white-space: pre-wrap; word-break: break-word;
}
.comment-foot { display: flex; justify-content: flex-end; }
.comment-like {
  display: inline-flex; align-items: center; gap: 4px; border: 0; background: transparent;
  color: var(--muted); font-size: 12px; cursor: pointer; padding: 0 8px; min-height: 44px; min-width: 56px; justify-content: center;
  margin: 0 -8px -6px 0;
}
.comment-like svg { font-size: 15px; }
.comment-like.on { color: var(--danger); }
.comment-like.on svg { fill: rgba(164, 75, 58, .18); }
.detail-skel { display: grid; gap: 10px; }
.sk-line { height: 14px; border-radius: 6px; }
.sk-line.short { width: 60%; }
.detail-err { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.detail-err p { font-size: 13px; color: var(--soft-text); }
.more-comments { margin-top: 12px; font-size: 14px; }
.missing { text-align: center; padding: 110px 30px; }
.missing-mark { width: 48px; height: 58px; border: 1px solid var(--gold); border-radius: 50% 50% 44% 44%; display: grid; place-items: center; font-family: var(--serif); color: var(--gold); margin: 0 auto 16px; font-size: 22px; }
.missing h2 { font-family: var(--serif); font-size: 22px; font-weight: 400; margin-bottom: 8px; }
.missing p { color: var(--muted); font-size: 13px; margin-bottom: 20px; }
</style>