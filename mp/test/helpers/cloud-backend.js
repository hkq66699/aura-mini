// 本地「云端」：用内存版 wx-server-sdk 跑真实的 cloudfunctions/aura/index.js。
//
//   const { createBackend } = require('./helpers/cloud-backend')
//   const backend = createBackend({ openid: 'user-a' })
//   await backend.call({ action: 'getState' })   // → { ok:true, data } / { ok:false, code, message }
//   backend.setOpenid('user-b')                   // 切换「当前微信用户」（传空字符串模拟拿不到身份）
//   backend.setSecCheck('risky')                  // 'pass' | 'risky' | 'review' | 'throw' | (params) => 模式或完整响应
//   backend.data.comments                         // 原始集合：{ [集合名]: { [_id]: 文档 } }，可直接读改（例如改 createdAt）
//   backend.reset()                               // 清空所有集合，恢复初始 openid 与内容安全 'pass'
//
// 页面测试可以把 wx.cloud.callFunction 接到这里：
//   callFunction({ name, data, success, fail }) {
//     backend.call(data).then((result) => success && success({ result, errMsg: 'cloud.callFunction:ok' }), fail)
//   }
//
// 每次 call 都重新加载云函数文件（与真实冷启动一致，也保证测试之间互不影响），
// 'wx-server-sdk' 通过 Module._resolveFilename 指向这个 backend 自己的内存 SDK；入参和返回值都过一遍 JSON，
// 与真实云函数的序列化行为一致。
'use strict'

const Module = require('module')
const path = require('path')
const { createMockSdk } = require('./wx-server-sdk-mock')

const FUNCTION_PATH = path.resolve(__dirname, '../../cloudfunctions/aura/index.js')
const VIRTUAL_SDK_PATH = path.join(__dirname, '__mock__wx-server-sdk.js') // 虚拟模块 id，磁盘上不存在

let hooked = false
function installHook() {
  if (hooked) return
  hooked = true
  const original = Module._resolveFilename
  Module._resolveFilename = function resolveWithMock(request, parent, ...rest) {
    if (request === 'wx-server-sdk') return VIRTUAL_SDK_PATH
    return original.call(this, request, parent, ...rest)
  }
}

// 同步完成「指定 SDK + 加载云函数」，多个 backend 交替调用也不会串
function loadFunction(sdk) {
  installHook()
  const mod = new Module(VIRTUAL_SDK_PATH, null)
  mod.filename = VIRTUAL_SDK_PATH
  mod.loaded = true
  mod.exports = sdk
  require.cache[VIRTUAL_SDK_PATH] = mod
  delete require.cache[FUNCTION_PATH]
  try {
    return require(FUNCTION_PATH)
  } finally {
    delete require.cache[FUNCTION_PATH]
    delete require.cache[VIRTUAL_SDK_PATH]
  }
}

const jsonClone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)))

function createBackend(options) {
  const mock = createMockSdk({ openid: options && options.openid !== undefined ? options.openid : 'test-openid-a' })

  return {
    call(event) {
      let fn
      try {
        fn = loadFunction(mock.sdkForCall())
      } catch (e) {
        return Promise.reject(e)
      }
      const payload = jsonClone(event || {})
      return Promise.resolve()
        .then(() => fn.main(payload, {}))
        .then(jsonClone)
    },
    setOpenid(id) {
      mock.state.openid = id
    },
    setSecCheck(mode) {
      mock.state.secCheck = mode
    },
    get data() {
      return mock.state.collections
    },
    reset() {
      mock.reset()
    },
    // 额外的观察口（测试断言用）
    get secCheckCalls() {
      return mock.state.secCheckCalls
    },
    get createCollectionCalls() {
      return mock.state.createCollectionCalls
    },
    get initConfig() {
      return mock.state.initConfig
    },
    sdk: mock.sdk,
  }
}

module.exports = { createBackend, FUNCTION_PATH }
