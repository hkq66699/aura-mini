// 底部弹层：设置头像与昵称（用微信的头像昵称填写能力：button open-type="chooseAvatar" + input type="nickname"）。
// 属性：show、nickname、avatar（当前资料）、hint（顶部说明，可选）
// 事件：close（点遮罩 / 取消）、saved → { nickname, avatar }（已写入 store，组件内部已提示「已保存」）
// 保存流程：
//   · 开通云同步：头像是本机临时文件时先上传（cloud.uploadFile('avatars/...')），再 store.setProfile；
//   · 纯本机模式：临时头像文件过一段时间会失效，所以只保存昵称（不显示头像选择）。
const store = require('../../lib/store')
const cloud = require('../../lib/cloud')
const util = require('../../lib/util')

const MAX_NICK = 20

function charLen(s) {
  return Array.from(String(s || '')).length
}

function suggestName() {
  return '香友' + String(Math.floor(1000 + Math.random() * 9000))
}

// 已经是云存储文件（可长期使用）的头像
function isCloudFile(path) {
  return /^cloud:\/\//.test(String(path || ''))
}

function extOf(path) {
  const m = /\.([a-zA-Z0-9]{1,5})(?:\?.*)?$/.exec(String(path || ''))
  return m ? '.' + m[1].toLowerCase() : '.jpg'
}

function uniqueName() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
}

function errorText(err) {
  const code = err && err.code
  if (code === 'content_risky') return '昵称未通过审核，换一个试试'
  if (code === 'network' || code === 'timeout' || code === 'cloud') return '网络不稳，稍后再试'
  if (code === 'sec_check_unavailable') return '暂时无法保存，稍后再试'
  if (code === 'invalid') return '昵称或头像不符合要求，换一个试试'
  return '保存失败，稍后再试'
}

Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    show: { type: Boolean, value: false },
    nickname: { type: String, value: '' },
    avatar: { type: String, value: '' },
    hint: { type: String, value: '' },
  },
  data: {
    draftNick: '',
    draftAvatar: '',
    placeholder: '',
    avatarEnabled: false,
    avatarLetter: '香',
    saving: false,
    error: '',
  },
  observers: {
    show(show) {
      if (show) this._reset()
    },
  },
  lifetimes: {
    attached() {
      if (this.data.show) this._reset()
    },
  },
  methods: {
    _reset() {
      const nick = this.data.nickname || ''
      const placeholder = suggestName()
      this.setData({
        draftNick: nick,
        draftAvatar: this.data.avatar || '',
        placeholder,
        avatarEnabled: cloud.isEnabled(),
        avatarLetter: Array.from(nick || placeholder)[0] || '香',
        saving: false,
        error: '',
      })
    },
    noop() {},
    onChooseAvatar(e) {
      const url = e && e.detail && e.detail.avatarUrl
      if (!url) return
      this.setData({ draftAvatar: url, error: '' })
    },
    onNickInput(e) {
      const value = (e && e.detail && e.detail.value) || ''
      this.setData({ draftNick: value, error: '' })
    },
    // 微信对 type="nickname" 的输入做了安全校验，未通过时会清空输入框
    onNickReview(e) {
      if (e && e.detail && e.detail.pass === false) {
        this.setData({ draftNick: '', error: '昵称未通过审核，换一个试试' })
      }
    },
    onClose() {
      if (this.data.saving) return
      this.triggerEvent('close')
    },
    onSave() {
      if (this.data.saving) return Promise.resolve(false)
      const nickname = String(this.data.draftNick || '').trim() || this.data.placeholder || suggestName()
      if (charLen(nickname) > MAX_NICK) {
        this.setData({ error: '昵称最多 20 个字' })
        return Promise.resolve(false)
      }
      const draftAvatar = this.data.draftAvatar || ''
      const cloudOn = cloud.isEnabled()
      this.setData({ saving: true, error: '' })

      let avatarTask
      if (cloudOn && draftAvatar && !isCloudFile(draftAvatar)) {
        avatarTask = cloud.uploadFile('avatars/' + uniqueName() + extOf(draftAvatar), draftAvatar)
      } else {
        // 纯本机模式只保留能长期使用的头像（云存储文件），临时文件丢弃
        avatarTask = Promise.resolve(isCloudFile(draftAvatar) ? draftAvatar : '')
      }

      return avatarTask
        .then((avatar) => store.setProfile({ nickname, avatar }))
        .then((saved) => {
          const profile = { nickname: (saved && saved.nickname) || nickname, avatar: (saved && saved.avatar) || '' }
          this.setData({ saving: false })
          util.toast('已保存')
          this.triggerEvent('saved', profile)
          return true
        })
        .catch((err) => {
          const msg = errorText(err)
          this.setData({ saving: false, error: msg })
          util.toast(msg)
          return false
        })
    },
  },
})
