// 云函数调用封装：所有后端能力都在一个云函数 aura 里，按 action 分发（见 cloudfunctions/aura/index.js）。
// 约定：云函数返回 { ok: true, data } 或 { ok: false, code, message }；这里统一成 Promise<data> / reject(CloudError)。
// 未配置云开发环境（config.CLOUD_ENV 为空）时，isEnabled() 为 false，call() 直接以 code='local' 拒绝，
// 调用方据此进入「纯本机模式」。
const config = require('../config')

const FUNCTION_NAME = 'aura'
let enabled = false

function init() {
  if (enabled) return true
  if (!config.CLOUD_ENV || typeof wx === 'undefined' || !wx.cloud) return false
  try {
    wx.cloud.init({ env: config.CLOUD_ENV, traceUser: true })
    enabled = true
  } catch (e) {
    enabled = false
  }
  return enabled
}

function isEnabled() {
  return enabled
}

// code: local（未启用云开发）| timeout | network | cloud（云函数异常）| 云函数返回的业务错误码（如 rate_limited、invalid）
class CloudError extends Error {
  constructor(code, message, extra) {
    super(message || code)
    this.code = code
    this.retryable = code === 'timeout' || code === 'network' || code === 'cloud'
    Object.assign(this, extra || {})
  }
}

const NETWORK_HINTS = /network|timeout|request:fail|errcode:-1|ERR_/i

function call(action, data, opts) {
  const options = opts || {}
  const timeout = options.timeout || 12000 // 云函数自身超时 20 秒；需要更久的调用（发评论）显式传 timeout
  if (!enabled) return Promise.reject(new CloudError('local', '云同步未开启'))
  return new Promise((resolve, reject) => {
    let done = false
    const timer = setTimeout(() => {
      if (done) return
      done = true
      reject(new CloudError('timeout', '请求超时'))
    }, timeout)
    wx.cloud.callFunction({
      name: FUNCTION_NAME,
      data: Object.assign({}, data || {}, { action }),
      success(res) {
        if (done) return
        done = true
        clearTimeout(timer)
        const r = (res && res.result) || {}
        if (r.ok === false) reject(new CloudError(r.code || 'error', r.message || '操作失败', { retryAfter: r.retryAfter }))
        else resolve(r.data !== undefined ? r.data : r)
      },
      fail(err) {
        if (done) return
        done = true
        clearTimeout(timer)
        const msg = (err && (err.errMsg || err.message)) || ''
        reject(new CloudError(NETWORK_HINTS.test(msg) ? 'network' : 'cloud', msg || '云函数调用失败'))
      },
    })
  })
}

// 上传本地临时文件到云存储（头像）；返回 fileID
function uploadFile(cloudPath, filePath) {
  if (!enabled) return Promise.reject(new CloudError('local', '云同步未开启'))
  return new Promise((resolve, reject) => {
    wx.cloud.uploadFile({
      cloudPath,
      filePath,
      success: (res) => resolve(res.fileID),
      fail: (err) => reject(new CloudError('network', (err && err.errMsg) || '上传失败')),
    })
  })
}

module.exports = { init, isEnabled, call, uploadFile, CloudError, FUNCTION_NAME }
