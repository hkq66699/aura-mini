<template>
  <div class="topbar">
    <div class="brand">
      <span class="brand-mark">A</span>
      <span class="brand-name">我的</span>
    </div>
    <button v-if="!auth.user" class="capsule capsule-btn" @click="openAuth('login')">
      <AppIcon name="user" /> 登录 / 注册
    </button>
    <span v-else class="capsule"><AppIcon name="user" /> {{ auth.user.nickname }}</span>
  </div>

  <div class="page me">
    <!-- 个人卡片 -->
    <section class="me-card">
      <template v-if="auth.user">
        <div class="me-head">
          <div class="me-avatar">{{ (auth.user.nickname || '香').slice(0, 1) }}</div>
          <div class="me-account">
            <h1 class="serif">{{ auth.user.nickname }}</h1>
            <p>@{{ auth.user.username }} · {{ auth.syncing || store.syncState === 'syncing' ? '同步中…' : (store.pendingOps.length ? '有操作待同步' : '香水库与喜欢已同步到账号') }}</p>
          </div>
        </div>
        <div class="account-actions">
          <button class="account-btn" @click="editNickname"><AppIcon name="settings" /> 修改昵称</button>
          <button class="account-btn" @click="onLogout"><AppIcon name="logout" /> 退出登录</button>
        </div>
      </template>
      <template v-else>
        <div class="me-head">
          <div class="me-avatar">A</div>
          <div class="me-account">
            <h1 class="serif">加入 AURA 香友</h1>
            <p>登录后香水库、喜欢和评论会保存到账号，换台手机也不丢</p>
          </div>
        </div>
        <div class="guest-actions">
          <button class="guest-login" @click="openAuth('login')">登录</button>
          <button class="guest-register" @click="openAuth('register')">注册新账号</button>
        </div>
      </template>
      <div class="me-stats">
        <router-link to="/wardrobe" class="stat"><b>{{ store.wardrobe.length }}</b><span>香水库</span></router-link>
        <div class="stat"><b>{{ auth.user ? auth.liked.length : store.recent.length }}</b><span>{{ auth.user ? '喜欢' : '最近看过' }}</span></div>
        <div class="stat"><b>{{ store.disliked.length }}</b><span>不喜欢</span></div>
      </div>
    </section>

    <!-- 同步状态（STB-02）：有未同步的操作时才出现 -->
    <section v-if="auth.user && store.pendingOps.length" class="sync-card" role="status">
      <div>
        <b>{{ store.syncState === 'syncing' ? '正在同步…' : `${store.pendingOps.length} 项操作已存本机` }}</b>
        <p>网络恢复后会自动同步到账号，不会丢失；也可以手动重试。</p>
      </div>
      <button class="btn-ghost sync-btn" :disabled="store.syncState === 'syncing'" @click="retrySyncNow">立即重试</button>
    </section>

    <!-- 最近看过 -->
    <template v-if="recentItems.length">
      <div class="section-head">
        <div><div class="eyebrow">足迹</div><h2>最近看过</h2></div>
        <button class="link-btn" @click="store.recent.splice(0)">清空</button>
      </div>
      <div class="recent-scroll no-scrollbar">
        <router-link v-for="it in recentItems" :key="it.k" :to="`/perfume/${it.k}`" class="recent-item">
          <div class="recent-thumb">
            <SafeImage :src="imgUrl(it)" :alt="it.n" :text="it.n" />
          </div>
          <b>{{ it.n }}</b>
          <small>{{ it.b }}</small>
        </router-link>
      </div>
    </template>

    <!-- 不喜欢的香 -->
    <template v-if="dislikedItems.length">
      <div class="section-head"><div><div class="eyebrow">偏好</div><h2>我不喜欢的香</h2></div></div>
      <div class="dislike-list">
        <div v-for="it in dislikedItems" :key="it.k" class="dislike-row">
          <span class="dislike-name">{{ it.n }} <i>{{ it.b }}</i></span>
          <button class="link-btn underline" @click="toggleDislike(it.k)">取消</button>
        </div>
      </div>
      <p class="tip">标记「不喜欢」的香不会再被推荐，香调相近的香也会排得更靠后；在香水详情页右上角也能随时标记。</p>
    </template>

    <!-- 识图设置：默认只说明可用，个性化配置收进高级设置 -->
    <section class="card block vision-card">
      <div class="vision-row">
        <div>
          <div class="eyebrow">拍照识穿搭</div>
          <h2 class="serif">AI 识图</h2>
          <p class="block-desc">已为你开启，无需任何设置。回首页拍一张穿搭照就能配香。</p>
        </div>
        <span class="pill">{{ isBuiltin ? '已开启' : '使用自己的服务' }}</span>
      </div>
      <details class="vision-adv">
        <summary>高级设置 · 使用自己的识图服务</summary>
        <p class="adv-note">一般不需要改。如果你有自己的视觉模型服务（兼容 OpenAI 接口），可以在这里切换。</p>
        <div class="provider-presets">
          <button
            v-for="p in PROVIDERS"
            :key="p.name"
            type="button"
            class="provider-chip"
            :class="{ on: form.visionBase === p.base && (p.base.startsWith('/') || form.visionModel === p.model) }"
            @click="applyProvider(p)"
          >
            <b>{{ p.name }}</b>
            <small>{{ p.note }}</small>
          </button>
        </div>
        <template v-if="!form.visionBase.startsWith('/')">
          <div class="form-row">
            <label>访问密钥</label>
            <div class="input-wrap">
              <input v-model.trim="form.visionKey" :type="showKey ? 'text' : 'password'" placeholder="粘贴服务商提供的密钥" autocomplete="off" />
              <button class="eye" @click="showKey = !showKey">{{ showKey ? '隐藏' : '显示' }}</button>
            </div>
          </div>
          <div class="form-row">
            <label>模型名称</label>
            <input v-model.trim="form.visionModel" placeholder="服务商提供的视觉模型名称" />
          </div>
          <div class="form-row">
            <label>接口地址</label>
            <input v-model.trim="form.visionBase" placeholder="https://…/v1" />
          </div>
        </template>
        <div class="form-actions">
          <button class="btn-primary" @click="save">保存设置</button>
          <router-link to="/" class="btn-ghost">去首页试试 <AppIcon name="arrow" /></router-link>
        </div>
        <p class="privacy">🔒 默认识图由 AURA 服务器代为处理，照片只用于读取穿搭风格，不识别长相与身份，也不会被保存；自己的密钥只保存在这台设备上。</p>
      </details>
    </section>

    <!-- 关于 -->
    <section class="card block about">
      <div class="block-title"><div><div class="eyebrow">关于</div><h2 class="serif">关于 AURA</h2></div></div>
      <ul class="about-list">
        <li><span>数据来源</span><b>香水时代中文香水库</b></li>
        <li><span>收录数量</span><b>{{ ITEMS.length.toLocaleString() }} 款热门香水，全部配真实瓶身图</b></li>
        <li><span>版本</span><b>{{ version }}</b></li>
        <li><span>隐私承诺</span><b>穿搭照片仅用于本次配香、不保存；密码加密存储；不出售任何个人数据</b></li>
      </ul>
      <button class="danger-btn" @click="clearAll">清空本机数据（香水库缓存、足迹与设置，不影响账号）</button>
    </section>
  </div>
</template>

<script setup>
import { computed, reactive, ref } from 'vue'
import AppIcon from '@/components/AppIcon.vue'
import SafeImage from '@/components/SafeImage.vue'
import { ITEMS, BY_KEY, imgUrl } from '@/data/index.js'
import { store, saveSettings, toggleDislike, toast, VISION_DEFAULT } from '@/lib/store.js'
import { auth, openAuth, logout, updateNickname, retrySyncNow } from '@/lib/auth.js'

// eslint-disable-next-line no-undef
const version = __APP_VERSION__

const PROVIDERS = [
  { name: 'AURA 内置识图（推荐）', note: '免设置，开箱即用', base: '/api/vision', model: VISION_DEFAULT.model },
  { name: '阿里云百炼', note: '需自备密钥', base: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen3-vl-plus' },
  { name: '硅基流动', note: '需自备密钥', base: 'https://api.siliconflow.cn/v1', model: 'Qwen/Qwen3-VL-8B-Instruct' },
]

const isBuiltin = computed(() => String(store.settings.visionBase || '').startsWith('/'))
const showKey = ref(false)
const form = reactive({
  visionKey: store.settings.visionKey,
  visionModel: store.settings.visionModel,
  visionBase: store.settings.visionBase,
})

function applyProvider(p) {
  form.visionBase = p.base
  form.visionModel = p.model
  toast(p.base.startsWith('/') ? '已切回 AURA 内置识图，保存后生效' : `已选择「${p.name}」，填入密钥后保存`)
}

const recentItems = computed(() => store.recent.map((k) => BY_KEY.get(k)).filter(Boolean).slice(0, 10))
const dislikedItems = computed(() => store.disliked.map((k) => BY_KEY.get(k)).filter(Boolean))

function save() {
  saveSettings({
    visionKey: form.visionBase.startsWith('/') ? '' : form.visionKey,
    visionModel: form.visionModel || VISION_DEFAULT.model,
    visionBase: form.visionBase || VISION_DEFAULT.base,
  })
}

function clearAll() {
  if (!window.confirm('确定清空这台设备上的香水库缓存、浏览足迹、不喜欢记录和识图设置吗？不会删除账号、评论和已同步的数据。')) return
  store.wardrobe.splice(0)
  store.disliked.splice(0)
  store.recent.splice(0)
  store.settings.visionKey = ''
  form.visionKey = ''
  toast('已清空本机数据')
}

async function onLogout() {
  const pending = store.pendingOps.length
  const msg = pending
    ? `还有 ${pending} 项操作没同步到账号，退出后需重新登录才能继续同步。确定退出吗？`
    : '确定退出当前账号吗？本机香水库缓存仍会保留。'
  if (!window.confirm(msg)) return
  await logout()
}

async function editNickname() {
  const val = window.prompt('输入新的昵称（1-16 个字）', auth.user?.nickname || '')
  if (val == null) return
  const nickname = val.trim()
  if (!nickname) {
    toast('昵称不能为空')
    return
  }
  try {
    await updateNickname(nickname)
  } catch (e) {
    toast(e?.message || '修改昵称失败')
  }
}
</script>

<style scoped>
.me { padding-top: 4px; }
.me-card { margin-top: 8px; background: var(--forest); color: #fff; border-radius: 22px; padding: 18px 16px 14px; position: relative; overflow: hidden; }
.me-card:before { content: ''; position: absolute; width: 180px; height: 180px; border: 1px solid rgba(255, 255, 255, .1); border-radius: 50%; right: -70px; top: -60px; }
.me-head { display: flex; align-items: center; gap: 12px; position: relative; }
.me-avatar { width: 46px; height: 56px; border: 1px solid #e3cfa5; border-radius: 50% 50% 44% 44%; display: grid; place-items: center; font-family: var(--serif); font-size: 22px; color: #e3cfa5; flex-shrink: 0; }
.me-account { min-width: 0; }
.me-head h1 { font-size: 21px; font-weight: 400; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.me-head p { font-size: 12px; color: #c9d6cc; margin-top: 3px; line-height: 1.5; }
.capsule-btn { border: 1px solid var(--forest); background: var(--forest); color: #fff; cursor: pointer; }
.account-actions { display: flex; gap: 8px; margin-top: 13px; position: relative; }
.account-btn {
  display: inline-flex; align-items: center; gap: 4px; border: 1px solid rgba(255, 255, 255, .26);
  background: rgba(255, 255, 255, .1); color: #fff; border-radius: 999px; min-height: 40px; padding: 0 14px;
  font-size: 13px; cursor: pointer; position: relative;
}
.account-btn svg { font-size: 14px; }
.account-btn:after { content: ''; position: absolute; inset: -2px 0; }
.guest-actions { display: flex; gap: 8px; margin-top: 14px; position: relative; }
.guest-login, .guest-register {
  flex: 1; height: 44px; border-radius: 12px; font-size: 14px; font-weight: 600; cursor: pointer;
}
.guest-login { border: 0; background: #f3e7cf; color: #5f4a25; }
.guest-register { border: 1px solid rgba(255, 255, 255, .35); background: rgba(255, 255, 255, .1); color: #fff; }
.me-stats { display: grid; grid-template-columns: repeat(3, 1fr); margin-top: 16px; padding-top: 13px; border-top: 1px solid rgba(255, 255, 255, .12); position: relative; }
.stat { text-align: center; }
.stat b { display: block; font-family: var(--serif); font-size: 22px; font-weight: 400; line-height: 1.2; }
.stat { min-height: 48px; }
.stat span { font-size: 12px; color: #c9d6cc; }
.vision-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
.vision-row h2 { font-size: 19px; font-weight: 400; margin-top: 3px; }
.vision-row .block-desc { margin-bottom: 0; }
.vision-row .pill { flex-shrink: 0; white-space: nowrap; padding: 4px 10px; font-size: 12px; }
.vision-adv { margin-top: 10px; border-top: 1px dashed var(--line); padding-top: 2px; }
.vision-adv summary { font-size: 14px; font-weight: 600; color: var(--forest); cursor: pointer; min-height: 44px; display: flex; align-items: center; }
.vision-adv[open] summary { margin-bottom: 10px; }
.adv-note { font-size: 12px; line-height: 1.65; color: var(--muted); margin-bottom: 12px; }
.block { margin-top: 14px; padding: 16px 14px; }
.block-title { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; margin-bottom: 8px; }
.block-title h2 { font-size: 19px; font-weight: 400; margin-top: 3px; }
.block-desc { font-size: 13px; line-height: 1.75; color: var(--muted); margin-bottom: 14px; }
.provider-presets { display: grid; gap: 7px; margin-bottom: 14px; }
.provider-chip { text-align: left; border: 1px solid var(--line); background: #fff; border-radius: 12px; min-height: 48px; padding: 9px 12px; cursor: pointer; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.provider-chip b { font-size: 14px; font-weight: 600; color: var(--ink); }
.provider-chip small { font-size: 12px; color: var(--muted); text-align: right; }
.provider-chip.on { border-color: var(--forest); background: #eef4ef; }
.provider-chip.on b { color: var(--forest); }
.form-row { margin-bottom: 12px; }
.form-row label { display: block; font-size: 13px; font-weight: 600; margin-bottom: 6px; }
.form-row input { width: 100%; height: 46px; border: 1px solid var(--line); background: #fff; border-radius: 12px; padding: 0 12px; font-size: 15px; color: var(--ink); outline: none; }
.form-row input:focus { border-color: var(--forest); }
.input-wrap { position: relative; }
.input-wrap input { padding-right: 64px; }
.eye { position: absolute; right: 2px; top: 50%; transform: translateY(-50%); border: 0; background: transparent; color: var(--forest); font-size: 13px; min-height: 44px; min-width: 56px; border-radius: 8px; cursor: pointer; }
.adv { margin: 2px 0 14px; font-size: 11px; color: var(--forest); }
.adv summary { cursor: pointer; margin-bottom: 10px; }
.form-actions { display: flex; gap: 8px; }
.form-actions .btn-primary { flex: 1; min-height: 44px; padding: 0 12px; font-size: 14px; border-radius: 12px; }
.form-actions .btn-ghost { padding: 0 12px; font-size: 14px; border-radius: 12px; }
.privacy { font-size: 12px; line-height: 1.7; color: var(--muted); margin-top: 12px; background: #f4f1e8; border-radius: 10px; padding: 9px 10px; }
.recent-scroll { display: flex; gap: 10px; overflow-x: auto; margin: 0 -16px; padding: 2px 16px 6px; }
.recent-item { flex: 0 0 96px; }
.recent-thumb { width: 96px; height: 112px; border-radius: 13px; overflow: hidden; background: #f2eee5; border: 1px solid var(--line); }
.recent-thumb img { width: 100%; height: 100%; object-fit: cover; }
.recent-thumb { font-size: 16px; }
.recent-item b { display: block; font-family: var(--serif); font-size: 13px; font-weight: 400; margin-top: 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.recent-item small { display: block; font-size: 12px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dislike-list { background: var(--paper); border: 1px solid var(--line); border-radius: 16px; padding: 4px 14px; }
.dislike-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 2px 0; border-bottom: 1px solid var(--line); }
.dislike-row:last-child { border-bottom: 0; }
.dislike-name { font-size: 14px; }
.dislike-name i { font-style: normal; font-size: 12px; color: var(--muted); margin-left: 5px; }
.tip { font-size: 12px; color: var(--muted); line-height: 1.6; margin-top: 8px; }
.about-list { display: grid; gap: 10px; margin-top: 4px; }
.about-list li { display: flex; justify-content: space-between; gap: 12px; font-size: 13px; line-height: 1.6; border-bottom: 1px dashed var(--line); padding-bottom: 9px; }
.about-list li:last-child { border-bottom: 0; padding-bottom: 0; }
.about-list span { color: var(--muted); flex-shrink: 0; }
.about-list b { font-weight: 500; text-align: right; color: var(--soft-text); }
.sync-card { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 12px; padding: 13px 14px; border-radius: 16px; background: #fbf3e6; border: 1px solid rgba(179, 149, 97, .35); }
.sync-card b { display: block; font-size: 14px; color: #6b4f1f; }
.sync-card p { font-size: 12px; line-height: 1.6; color: var(--soft-text); margin-top: 2px; }
.sync-btn { flex-shrink: 0; font-size: 13px; padding: 0 14px; border-radius: 12px; }
.danger-btn { width: 100%; margin-top: 14px; border: 1px solid rgba(164, 75, 58, .3); background: #fbf1ee; color: var(--danger); border-radius: 12px; min-height: 46px; padding: 10px; font-size: 13px; cursor: pointer; }
</style>