<template>
  <Teleport to="body">
    <transition name="fade">
      <div v-if="auth.modalOpen" class="auth-mask" @click.self="closeAuth">
        <div class="auth-panel">
          <button class="auth-close" aria-label="关闭" @click="closeAuth"><AppIcon name="close" /></button>
          <div class="auth-brand">
            <span class="auth-mark">A</span>
            <div>
              <div class="eyebrow">AURA 香友</div>
              <h2 class="serif">{{ auth.modalMode === 'login' ? '登录你的香氛档案' : '加入 AURA 香友' }}</h2>
            </div>
          </div>

          <p v-if="pendingHint" class="auth-pending">{{ pendingHint }}</p>

          <div class="auth-tabs">
            <button :class="{ on: auth.modalMode === 'login' }" @click="switchMode('login')">登录</button>
            <button :class="{ on: auth.modalMode === 'register' }" @click="switchMode('register')">注册</button>
          </div>

          <form class="auth-form" @submit.prevent="submit">
            <label>
              <span>用户名</span>
              <input
                v-model.trim="form.username"
                type="text"
                autocomplete="username"
                placeholder="3-20 位中英文、数字或下划线"
                maxlength="20"
              />
            </label>
            <label v-if="auth.modalMode === 'register'">
              <span>昵称 <i>（选填，评论时显示）</i></span>
              <input v-model.trim="form.nickname" type="text" placeholder="例如：柚子茶" maxlength="16" />
            </label>
            <label>
              <span>密码</span>
              <input
                v-model="form.password"
                type="password"
                :autocomplete="auth.modalMode === 'login' ? 'current-password' : 'new-password'"
                placeholder="至少 6 位"
                maxlength="64"
              />
            </label>
            <label v-if="auth.modalMode === 'register'">
              <span>确认密码</span>
              <input
                v-model="form.confirm"
                type="password"
                autocomplete="new-password"
                placeholder="再输入一次密码"
                maxlength="64"
              />
            </label>

            <p v-if="error" class="auth-error">{{ error }}</p>

            <button class="btn-primary auth-submit" type="submit" :disabled="loading">
              {{ loading ? '请稍候…' : (auth.modalMode === 'login' ? '登录' : '注册并登录') }}
            </button>
          </form>

          <p class="auth-note">🔒 密码加密保存，评论与香水库同步到云端；未登录也可继续浏览。</p>
        </div>
      </div>
    </transition>
  </Teleport>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import AppIcon from '@/components/AppIcon.vue'
import { auth, closeAuth, login, register } from '@/lib/auth.js'

const form = reactive({ username: '', nickname: '', password: '', confirm: '' })
const error = ref('')
const loading = ref(false)
const pendingHint = computed(() => {
  const a = auth.pendingAction
  if (!a) return ''
  if (a.type === 'likePerfume') return '登录后会自动帮你点亮「喜欢」，不用再点一次'
  if (a.type === 'likeComment') return '登录后会自动帮你给这条评论点赞'
  return ''
})

watch(() => auth.modalOpen, (open) => {
  if (open) {
    error.value = ''
    form.password = ''
    form.confirm = ''
  }
})

function switchMode(mode) {
  auth.modalMode = mode
  error.value = ''
}

async function submit() {
  if (loading.value) return
  error.value = ''
  const username = form.username.trim()
  const password = form.password
  if (!username) { error.value = '请输入用户名'; return }
  if (!password) { error.value = '请输入密码'; return }
  if (auth.modalMode === 'register') {
    if (password.length < 6) { error.value = '密码至少 6 位'; return }
    if (password !== form.confirm) { error.value = '两次输入的密码不一致'; return }
  }
  loading.value = true
  try {
    if (auth.modalMode === 'login') {
      await login(username, password)
    } else {
      await register(username, password, form.nickname.trim())
    }
    form.password = ''
    form.confirm = ''
  } catch (e) {
    error.value = e?.code === 'timeout' || e?.code === 'network'
      ? '网络不太稳定，没有连上服务器，请稍后再试'
      : (e?.message || '操作失败，请稍后再试')
  } finally {
    loading.value = false
  }
}
</script>

<style scoped>
.auth-mask {
  position: fixed; inset: 0; z-index: 300; background: rgba(20, 28, 22, .46);
  display: flex; align-items: center; justify-content: center; padding: 18px;
  backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px);
}
.auth-panel {
  position: relative; width: 100%; max-width: 392px; max-height: 92dvh; overflow-y: auto;
  background: var(--paper); border-radius: 24px; padding: 24px 20px 18px;
  border: 1px solid var(--line); box-shadow: 0 24px 60px rgba(20, 28, 22, .22);
}
.auth-close {
  position: absolute; right: 10px; top: 10px; width: 44px; height: 44px; border-radius: 50%;
  border: 1px solid var(--line); background: #f7f4ee; display: grid; place-items: center;
  color: var(--soft-text); cursor: pointer;
}
.auth-brand { display: flex; align-items: center; gap: 12px; padding-right: 40px; }
.auth-mark {
  width: 42px; height: 52px; border: 1px solid var(--gold); border-radius: 50% 50% 44% 44%;
  display: grid; place-items: center; font-family: var(--serif); font-size: 20px; color: var(--gold);
  flex-shrink: 0;
}
.auth-brand h2 { font-size: 21px; font-weight: 400; margin-top: 4px; }
.auth-tabs {
  display: grid; grid-template-columns: 1fr 1fr; gap: 4px; margin: 18px 0 16px;
  background: #f1eee7; padding: 4px; border-radius: 13px;
}
.auth-tabs button {
  border: 0; background: transparent; min-height: 44px; padding: 0; border-radius: 10px;
  font-size: 14px; color: var(--muted); cursor: pointer; font-weight: 500;
}
.auth-tabs button.on { background: var(--paper); color: var(--forest); box-shadow: 0 2px 8px rgba(33, 48, 38, .08); }
.auth-form { display: grid; gap: 11px; }
.auth-form label { display: grid; gap: 5px; }
.auth-form label span { font-size: 13px; color: var(--soft-text); font-weight: 600; }
.auth-form label span i { font-style: normal; font-weight: 400; color: var(--muted); }
.auth-form input {
  width: 100%; height: 46px; border: 1px solid var(--line); background: #fff; border-radius: 12px;
  padding: 0 13px; font-size: 16px; color: var(--ink); outline: none;
}
.auth-form input:focus { border-color: var(--forest); }
.auth-error {
  font-size: 12px; color: var(--danger); background: #fbeeea; border-radius: 10px;
  padding: 8px 10px; line-height: 1.5;
}
.auth-submit { width: 100%; padding: 13px 16px; margin-top: 2px; }
.auth-pending { margin-top: 14px; font-size: 13px; line-height: 1.6; color: #6b4f1f; background: #fbf3e6; border: 1px solid rgba(179, 149, 97, .35); border-radius: 12px; padding: 9px 12px; }
.auth-note { font-size: 12px; color: var(--muted); line-height: 1.65; margin-top: 13px; text-align: center; }
</style>