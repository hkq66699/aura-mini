<template>
  <div v-if="item" class="detail">
    <div class="dtop">
      <button class="round-btn" @click="goBack"><AppIcon name="left" /></button>
      <span class="dtop-title">香水档案</span>
      <div class="more-wrap">
        <button class="round-btn" :class="{ disliked }" title="更多" @click="showMore = !showMore">
          <AppIcon name="more" />
        </button>
      </div>
    </div>
    <div v-if="showMore" class="more-mask" @click="showMore = false"></div>
    <div v-if="showMore" class="more-menu card">
      <button class="more-item" :class="{ danger: disliked }" @click="onDislike">
        <AppIcon name="heart" /> {{ disliked ? '取消「不喜欢」' : '不喜欢这瓶香' }}
      </button>
      <p class="more-note">标记后会在推荐里减少相似香，可在「我的」里随时取消。</p>
    </div>

    <div class="dcontent">
      <div class="dmedia">
        <img v-if="item.img && !broken" :src="imgUrl(item)" :alt="item.n" @error="broken = true" />
        <div v-else class="dfallback">{{ item.n.slice(0, 1) }}</div>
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
        <a v-if="item.p?.u" class="dshop-link" :href="item.p.u" target="_blank" rel="noopener">
          <AppIcon name="bag" /> {{ item.p?.v ? '京东已核商品，查看参考价' : '去京东搜同款' }} <AppIcon name="arrow" />
        </a>
      </section>

      <section class="card block" v-if="item.t || item.m || item.ba">
        <div class="block-title"><span>香调金字塔</span><small>FRAGRANCE PYRAMID</small></div>
        <div class="pyramid">
          <div class="pyramid-row"><label>前调</label><p>{{ item.t || '—' }}</p></div>
          <div class="pyramid-row"><label>中调</label><p>{{ item.m || '—' }}</p></div>
          <div class="pyramid-row"><label>后调</label><p>{{ item.ba || '—' }}</p></div>
        </div>
      </section>

      <section class="card block" v-if="item.i">
        <div class="block-title"><span>关于这瓶香</span><small>STORY</small></div>
        <p class="intro">{{ item.i }}</p>
      </section>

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

        <div v-if="commentsLoading" class="comments-empty">评论加载中…</div>
        <div v-else-if="commentsError" class="comments-empty">{{ commentsError }}</div>
        <div v-else-if="!comments.length" class="comments-empty">还没有人评论这瓶香，来写第一条吧。</div>
        <ul v-else class="comment-list">
          <li v-for="c in comments" :key="c.id" class="card comment-item">
            <div class="comment-head">
              <div class="comment-avatar">{{ (c.author?.nickname || '香').slice(0, 1) }}</div>
              <div class="comment-meta">
                <b>{{ c.author?.nickname || '香友' }}</b>
                <span>{{ timeAgo(c.createdAt) }}</span>
              </div>
              <button v-if="c.canDelete" class="comment-del" title="删除我的评论" @click="deleteComment(c)">
                <AppIcon name="trash" />
              </button>
            </div>
            <p class="comment-text">{{ c.content }}</p>
            <div class="comment-foot">
              <button class="comment-like" :class="{ on: c.likedByMe }" @click="likeComment(c)">
                <AppIcon name="heart" /> {{ c.likeCount ? c.likeCount : '赞' }}
              </button>
            </div>
          </li>
        </ul>
      </section>

      <section class="similar">
        <div class="block-title plain"><span>气味相近的香</span><small>SIMILAR SCENTS</small></div>
        <div class="similar-scroll no-scrollbar">
          <div v-for="s in similar" :key="s.k" class="sim-item">
            <PerfumeCard :item="s" :owned="inWardrobe(s.k)" />
          </div>
        </div>
      </section>
    </div>

    <!-- 底部操作栏 -->
    <div class="dbottom">
      <button class="dact" :class="{ on: liked }" :disabled="likedBusy" title="喜欢这瓶香" @click="onLikePerfume">
        <AppIcon name="heart" /><span>喜欢 {{ likeCount || '' }}</span>
      </button>
      <button class="dwardrobe" :class="{ owned }" @click="onToggleWardrobe">
        <AppIcon :name="owned ? 'check' : 'plus'" />{{ owned ? '已在香水库' : '加入香水库' }}
      </button>
      <button class="dcomment" title="查看评论" @click="scrollToComments">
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
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import PerfumeCard from '@/components/PerfumeCard.vue'
import AppIcon from '@/components/AppIcon.vue'
import { BY_KEY, imgUrl, genderZh } from '@/data/index.js'
import { similarPerfumes } from '@/lib/engine.js'
import { store, inWardrobe, addWardrobe, removeWardrobe, toggleDislike, pushRecent, toast } from '@/lib/store.js'
import { auth, openAuth, apiFetch, togglePerfumeLike } from '@/lib/auth.js'

const route = useRoute()
const router = useRouter()
const broken = ref(false)
const showMore = ref(false)
const item = computed(() => BY_KEY.get(String(route.params.key || '')))
const owned = computed(() => !!item.value && inWardrobe(item.value.k))
const disliked = computed(() => !!item.value && store.disliked.includes(item.value.k))
const similar = computed(() => (item.value ? similarPerfumes(item.value, 6) : []))

// 真实互动：喜欢数、评论区
const likeCount = ref(0)
const liked = computed(() => !!item.value && auth.liked.includes(item.value.k))
const likedBusy = ref(false)
const comments = ref([])
const commentsTotal = ref(0)
const commentsLoading = ref(false)
const commentsError = ref('')
const draft = ref('')
const posting = ref(false)
const canPost = computed(() => {
  const n = draft.value.trim().length
  return n >= 2 && n <= 500
})

watch(item, (it) => {
  broken.value = false
  if (it) {
    pushRecent(it.k)
    window.scrollTo({ top: 0 })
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

async function loadStats(key) {
  try {
    const data = await apiFetch(`/api/interactions?perfumeKey=${encodeURIComponent(key)}`)
    if (item.value?.k !== key) return
    likeCount.value = data.stats?.likes || 0
    if (auth.user && Array.isArray(data.user?.liked)) auth.liked = data.user.liked
  } catch (e) { /* 游客或服务波动时不阻塞详情页 */ }
}

async function loadComments(key) {
  commentsLoading.value = true
  commentsError.value = ''
  try {
    const data = await apiFetch(`/api/comments?perfumeKey=${encodeURIComponent(key)}`)
    if (item.value?.k !== key) return
    comments.value = data.items || []
    commentsTotal.value = data.total ?? comments.value.length
  } catch (e) {
    if (item.value?.k === key) {
      comments.value = []
      commentsTotal.value = 0
      commentsError.value = e?.message || '评论加载失败，请稍后再试'
    }
  } finally {
    if (item.value?.k === key) commentsLoading.value = false
  }
}

function goBack() {
  if (window.history.length > 1) router.back()
  else router.push('/')
}

function scrollToComments() {
  document.getElementById('comments')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

async function onLikePerfume() {
  if (!item.value || likedBusy.value) return
  if (!auth.user) {
    openAuth('login')
    return
  }
  likedBusy.value = true
  try {
    const data = await togglePerfumeLike(item.value.k)
    if (data) {
      likeCount.value = data.stats?.likes ?? Math.max(0, likeCount.value + (data.active ? 1 : -1))
      toast(data.active ? '已喜欢这瓶香' : '已取消喜欢')
    }
  } catch (e) {
    toast(e?.message || '操作失败，请稍后再试')
  } finally {
    likedBusy.value = false
  }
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
    draft.value = ''
    toast('评论发布成功')
  } catch (e) {
    toast(e?.message || '发布失败，请稍后再试')
  } finally {
    posting.value = false
  }
}

async function likeComment(c) {
  if (!auth.user) {
    openAuth('login')
    return
  }
  try {
    const data = await apiFetch('/api/comments', {
      method: 'POST',
      body: { action: 'like', id: c.id },
    })
    c.likedByMe = !!data.liked
    c.likeCount = data.likeCount || 0
  } catch (e) {
    toast(e?.message || '点赞失败')
  }
}

async function deleteComment(c) {
  if (!window.confirm('确定删除这条评论吗？删除后不可恢复。')) return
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
    toast(e?.message || '删除失败')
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
  else {
    addWardrobe(item.value.k)
    if (store.disliked.includes(item.value.k)) toggleDislike(item.value.k)
  }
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
  height: 52px; padding: 0 12px; background: rgba(250, 248, 244, .9); backdrop-filter: blur(16px);
}
.round-btn {
  width: 34px; height: 34px; border-radius: 50%; border: 1px solid var(--line); background: var(--paper);
  display: grid; place-items: center; cursor: pointer; color: var(--ink); padding: 0;
}
.round-btn.disliked { color: var(--danger); border-color: rgba(164, 75, 58, .35); background: #fbeeea; }
.dtop-title { font-family: var(--serif); font-size: 16px; letter-spacing: .06em; }
.more-wrap { position: relative; }
.more-mask { position: fixed; inset: 0; z-index: 45; background: transparent; }
.more-menu { position: fixed; z-index: 60; top: 48px; right: max(16px, calc((100vw - 480px) / 2 + 16px)); width: 196px; padding: 8px; }
.more-item { display: flex; align-items: center; gap: 7px; width: 100%; border: 0; background: transparent; padding: 9px 8px; border-radius: 10px; font-size: 12px; color: var(--soft-text); cursor: pointer; text-align: left; }
.more-item svg { font-size: 15px; }
.more-item.danger { color: var(--danger); }
.more-item:hover { background: #f6f3ec; }
.more-note { font-size: 10px; line-height: 1.55; color: var(--muted); padding: 4px 8px 4px; margin: 0; }
.dshop-link { display: inline-flex; align-items: center; gap: 5px; margin-top: 10px; font-size: 11px; color: var(--forest); border-bottom: 1px solid rgba(41, 75, 56, .25); padding-bottom: 2px; }
.dshop-link svg { font-size: 13px; }
.dcontent { padding: 6px 16px 0; }
.dmedia {
  position: relative; width: 100%; aspect-ratio: 1 / .92; border-radius: 22px; overflow: hidden;
  background: linear-gradient(160deg, #f3efe5, #e7e1d4); border: 1px solid var(--line);
}
.dmedia img { width: 100%; height: 100%; object-fit: contain; padding: 8px; }
.dfallback { width: 100%; height: 100%; display: grid; place-items: center; font-family: var(--serif); font-size: 64px; color: #fff; background: linear-gradient(140deg, #d9cbb8, #8f7a5e); }
.drating {
  position: absolute; right: 14px; bottom: 14px; background: rgba(41, 75, 56, .92); color: #fff;
  display: flex; align-items: baseline; gap: 3px; padding: 6px 12px; border-radius: 999px; backdrop-filter: blur(6px);
}
.drating b { font-family: var(--serif); font-size: 20px; font-weight: 500; line-height: 1; }
.drating i { font-style: normal; font-size: 9px; opacity: .85; }
.dhead { padding: 16px 2px 4px; }
.dmeta-line { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 9px; }
.dname { font-family: var(--serif); font-size: 28px; font-weight: 400; line-height: 1.25; }
.dename { font-size: 11px; color: var(--muted); margin-top: 4px; letter-spacing: .02em; }
.daccords { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 12px; }
.daccords span { font-size: 11px; padding: 4px 10px; border-radius: 999px; background: var(--forest-soft); color: var(--forest); border: 1px solid rgba(41, 75, 56, .1); }
.daccords span.first { background: var(--forest); color: #fff; border-color: var(--forest); }
.drating-count { font-size: 10px; color: var(--muted); margin-top: 9px; }
.block { margin-top: 14px; padding: 16px 14px; }
.block-title { display: flex; align-items: baseline; justify-content: space-between; margin-bottom: 11px; }
.block-title.plain { margin-bottom: 10px; padding: 0 2px; }
.block-title span { font-family: var(--serif); font-size: 17px; }
.block-title small { font-size: 9px; letter-spacing: .14em; color: var(--gold); }
.pyramid { display: grid; gap: 10px; }
.pyramid-row { display: grid; grid-template-columns: 42px 1fr; gap: 10px; align-items: start; }
.pyramid-row label { font-size: 10px; color: var(--forest); background: var(--forest-soft); border-radius: 8px; padding: 4px 0; text-align: center; }
.pyramid-row p { font-size: 12px; line-height: 1.75; color: var(--soft-text); margin: 0; }
.intro { font-size: 12px; line-height: 1.85; color: var(--soft-text); white-space: pre-line; }
.similar { margin-top: 20px; }
.similar-scroll { display: flex; gap: 10px; overflow-x: auto; margin: 0 -16px; padding: 2px 16px 8px; }
.sim-item { flex: 0 0 138px; }
.dbottom {
  position: fixed; left: 50%; bottom: 0; transform: translateX(-50%); width: 100%; max-width: 480px; z-index: 40;
  display: flex; align-items: center; gap: 6px; padding: 10px 12px calc(10px + env(safe-area-inset-bottom));
  background: rgba(250, 248, 244, .94); backdrop-filter: blur(18px); border-top: 1px solid var(--line);
}
.dact {
  flex: 0 0 44px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
  border: 0; background: transparent; font-size: 9px; color: var(--muted); cursor: pointer; padding: 4px 0;
  white-space: nowrap;
}
.dact:disabled { opacity: .6; }
.dact.on { color: var(--danger); }
.dact.on svg { fill: rgba(164, 75, 58, .16); }
.dact svg { font-size: 18px; }
.dwardrobe {
  flex: 1; min-width: 0; height: 44px; border-radius: 13px; border: 1px solid var(--forest); background: var(--paper); color: var(--forest);
  display: flex; align-items: center; justify-content: center; gap: 4px; font-size: 12px; font-weight: 500; cursor: pointer;
  white-space: nowrap;
}
.dwardrobe.owned { background: var(--forest-soft); }
.dcomment {
  flex: 1; min-width: 0; height: 44px; border-radius: 13px; border: 0; background: var(--forest); color: #fff;
  display: flex; align-items: center; justify-content: center; gap: 4px; font-size: 12px; font-weight: 500;
  white-space: nowrap; cursor: pointer;
}
.comments { margin-top: 20px; scroll-margin-top: 58px; }
.comment-composer { padding: 13px; }
.composer-head { font-size: 11px; color: var(--muted); margin-bottom: 8px; }
.composer-head b { color: var(--forest); font-weight: 600; }
.comment-composer textarea {
  display: block; width: 100%; min-height: 78px; resize: vertical; outline: none;
  border: 1px solid var(--line); background: #fff; border-radius: 12px; padding: 10px 12px;
  font-size: 12px; line-height: 1.7; color: var(--ink);
}
.comment-composer textarea:focus { border-color: var(--forest); }
.composer-foot { display: flex; align-items: center; justify-content: space-between; margin-top: 9px; }
.composer-foot span { font-size: 10px; color: var(--muted); }
.composer-btn { padding: 9px 16px; font-size: 12px; border-radius: 11px; }
.comment-login { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.comment-login b { font-size: 13px; color: var(--ink); }
.comment-login p { font-size: 10px; color: var(--muted); margin-top: 3px; line-height: 1.55; }
.comment-login .composer-btn { flex-shrink: 0; }
.comments-empty {
  text-align: center; font-size: 11px; color: var(--muted); padding: 20px 0 6px;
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
.comment-meta b { font-size: 12px; font-weight: 600; color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.comment-meta span { font-size: 9px; color: var(--muted); }
.comment-del {
  border: 0; background: transparent; color: #b0b4ab; cursor: pointer; padding: 4px; display: grid; place-items: center;
}
.comment-del:hover { color: var(--danger); }
.comment-text {
  font-size: 12px; line-height: 1.8; color: var(--soft-text); margin: 9px 0 8px;
  white-space: pre-wrap; word-break: break-word;
}
.comment-foot { display: flex; justify-content: flex-end; }
.comment-like {
  display: inline-flex; align-items: center; gap: 4px; border: 0; background: transparent;
  color: var(--muted); font-size: 10px; cursor: pointer; padding: 3px 4px;
}
.comment-like svg { font-size: 13px; }
.comment-like.on { color: var(--danger); }
.comment-like.on svg { fill: rgba(164, 75, 58, .18); }
.missing { text-align: center; padding: 110px 30px; }
.missing-mark { width: 48px; height: 58px; border: 1px solid var(--gold); border-radius: 50% 50% 44% 44%; display: grid; place-items: center; font-family: var(--serif); color: var(--gold); margin: 0 auto 16px; font-size: 22px; }
.missing h2 { font-family: var(--serif); font-size: 22px; font-weight: 400; margin-bottom: 8px; }
.missing p { color: var(--muted); font-size: 12px; margin-bottom: 20px; }
</style>