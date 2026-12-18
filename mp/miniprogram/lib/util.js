// 小工具：图片地址、性别文案、提示、时间格式化
const config = require('../config')

// 瓶身图：未配置 IMAGE_BASE 时返回空串，由 safe-image 组件显示首字母占位
function imgUrl(itemOrKey) {
  const key = typeof itemOrKey === 'string' ? itemOrKey : itemOrKey && itemOrKey.k
  if (!key || !config.IMAGE_BASE) return ''
  return `${config.IMAGE_BASE}${key}.webp`
}

function genderZh(g) {
  return g === 'men' ? '男士' : g === 'women' ? '女士' : g === 'unisex' ? '中性' : ''
}

// 轻提示；wx.showToast 的 none 图标最多两行，文案尽量短
function toast(title, duration) {
  if (!title) return
  wx.showToast({ title: String(title), icon: 'none', duration: duration || 2200 })
}

const pad = (n) => (n < 10 ? '0' + n : '' + n)
// 「刚刚 / 3 分钟前 / 2 小时前 / 昨天 / 12-18 / 2025-12-18」
function timeAgo(ts, now) {
  const t = typeof ts === 'number' ? ts : new Date(ts).getTime()
  if (!t || isNaN(t)) return ''
  const n = now || Date.now()
  const diff = Math.max(0, n - t)
  if (diff < 60e3) return '刚刚'
  if (diff < 3600e3) return `${Math.floor(diff / 60e3)} 分钟前`
  if (diff < 86400e3) return `${Math.floor(diff / 3600e3)} 小时前`
  const d = new Date(t), today = new Date(n)
  const y = new Date(n - 86400e3)
  if (d.getFullYear() === y.getFullYear() && d.getMonth() === y.getMonth() && d.getDate() === y.getDate()) return '昨天'
  if (d.getFullYear() === today.getFullYear()) return `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function debounce(fn, wait) {
  let t = null
  return function (...args) {
    clearTimeout(t)
    t = setTimeout(() => fn.apply(this, args), wait)
  }
}

// 把引擎里的香水对象压成页面 data 需要的精简字段（setData 体积越小越流畅）
function cardOf(item) {
  if (!item) return null
  return {
    k: item.k, n: item.n, e: item.e || '', b: item.b || '', g: item.g || '', gz: genderZh(item.g),
    r: item.r || 0, rc: item.rc || 0, y: item.y || 0, a: (item.a || []).slice(0, 3), f: item.f || '',
    img: imgUrl(item),
  }
}

module.exports = { imgUrl, genderZh, toast, timeAgo, debounce, cardOf }
