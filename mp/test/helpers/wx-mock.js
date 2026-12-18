// 测试用的假 wx：存储用 Map、界面反馈（toast / modal / 跳转）只记录不渲染、云函数转发给可插拔的后端。
//
//   const { installWxMock } = require('./helpers/wx-mock')
//   const mock = installWxMock({ backend })      // 每个测试开头装一次（会替换 global.wx / getApp / getCurrentPages / App）
//   mock.toasts      → [{ title, icon, duration }]
//   mock.navigations → [{ type: 'navigateTo' | 'redirectTo' | 'switchTab' | 'reLaunch' | 'navigateBack', url?, delta? }]
//   mock.modals      → [{ title, content, confirmText, cancelText, ... }]（mock.setModalConfirm(false) 让用户点「取消」）
//   mock.setBackend(b)   b 是任意带 call(event) → Promise<result> 的对象（如 test/helpers/cloud-backend.js 的 createBackend()）
//   mock.setOffline(true) 之后 callFunction / uploadFile 都以网络错误失败，并通知 onNetworkStatusChange 监听者
'use strict'

let simApi = {}
try {
  // miniprogram-simulate 自带的 wx API 桩（几百个接口，返回默认值）；这里的实现覆盖其上
  simApi = require('miniprogram-simulate/src/api')
} catch (e) { simApi = {} }

const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)))
const later = (fn) => Promise.resolve().then(fn)

// 统一 success / fail / complete 回调 + Promise 返回（与真机一致：不传回调时返回 Promise）
function settle(opts, ok, payload) {
  const o = opts || {}
  return later(() => {
    if (ok) { if (typeof o.success === 'function') o.success(payload) } else if (typeof o.fail === 'function') o.fail(payload)
    if (typeof o.complete === 'function') o.complete(payload)
    if (!ok) throw payload
    return payload
  })
}
function asyncApi(name, impl) {
  return function (opts) {
    let res
    try { res = impl(opts || {}) } catch (err) { res = { ok: false, payload: { errMsg: `${name}:fail ${err && err.message}` } } }
    const p = settle(opts, res.ok !== false, res.payload !== undefined ? res.payload : { errMsg: `${name}:ok` })
    const o = opts || {}
    // 传了回调时吞掉 Promise 拒绝，避免 unhandledRejection
    if (typeof o.success === 'function' || typeof o.fail === 'function' || typeof o.complete === 'function') p.catch(() => {})
    return p
  }
}

function makeSelectorQuery() {
  const queue = []
  const node = {
    boundingClientRect(cb) { queue.push({ cb, value: { id: '', dataset: {}, left: 0, right: 375, top: 0, bottom: 0, width: 375, height: 0 } }); return query },
    scrollOffset(cb) { queue.push({ cb, value: { id: '', dataset: {}, scrollLeft: 0, scrollTop: 0, scrollWidth: 375, scrollHeight: 0 } }); return query },
    fields(f, cb) { queue.push({ cb, value: {} }); return query },
    node(cb) { queue.push({ cb, value: null }); return query },
    context(cb) { queue.push({ cb, value: null }); return query },
  }
  const query = {
    in() { return query },
    select() { return node },
    selectAll() { return node },
    selectViewport() { return node },
    exec(cb) {
      later(() => {
        const results = queue.map((q) => q.value)
        queue.forEach((q, i) => { if (typeof q.cb === 'function') q.cb(results[i]) })
        if (typeof cb === 'function') cb(results)
      })
      return query
    },
  }
  return query
}

function installWxMock(options) {
  const opts = options || {}
  const storage = new Map()
  const netListeners = new Set()

  const handle = {
    wx: null,
    storage,
    toasts: [],
    modals: [],
    actionSheets: [],
    loadings: [],
    navigations: [],
    clipboard: [],
    titles: [],
    scrolls: [],
    vibrations: 0,
    pullDownStops: 0,
    cloudInits: [],
    calls: [], // callFunction 的 data（含 action）
    uploads: [], // [{ cloudPath, filePath, fileID }]
    app: null,
    pages: [],
    backend: opts.backend || null,
    offline: !!opts.offline,
    modalConfirm: opts.modalConfirm === undefined ? true : opts.modalConfirm,
    actionSheetIndex: opts.actionSheetIndex === undefined ? 0 : opts.actionSheetIndex,
    uploadFail: false,
    fileIdPrefix: 'cloud://test-env.7465-test-env/',

    setBackend(b) { handle.backend = b || null; return handle },
    // true：callFunction / uploadFile 以网络错误失败；默认同时通知 onNetworkStatusChange
    setOffline(flag, { emit = true } = {}) {
      handle.offline = !!flag
      if (emit) handle.emitNetwork(!flag)
      return handle
    },
    emitNetwork(isConnected) {
      const res = { isConnected: !!isConnected, networkType: isConnected ? 'wifi' : 'none' }
      netListeners.forEach((fn) => { try { fn(res) } catch (e) { /* ignore */ } })
    },
    // true / false，或 (opts) => boolean；showModal 时据此决定 confirm
    setModalConfirm(v) { handle.modalConfirm = v; return handle },
    // 数字，或 (opts) => 数字；null 表示用户取消
    setActionSheetIndex(v) { handle.actionSheetIndex = v; return handle },
    setUploadFail(flag) { handle.uploadFail = !!flag; return handle },
    lastToast() { const t = handle.toasts[handle.toasts.length - 1]; return t ? t.title : '' },
    lastNavigation() { return handle.navigations[handle.navigations.length - 1] || null },
    actions() { return handle.calls.map((c) => c.action) },
    // 清空记录（不清存储）
    clearRecords() {
      for (const k of ['toasts', 'modals', 'actionSheets', 'loadings', 'navigations', 'clipboard', 'titles', 'scrolls', 'calls', 'uploads', 'cloudInits']) handle[k].length = 0
      handle.vibrations = 0
      handle.pullDownStops = 0
    },
    uninstall() {
      delete global.wx
      delete global.getApp
      delete global.getCurrentPages
      delete global.App
    },
  }

  const nav = (type) => asyncApi(type, (o) => {
    const rec = { type }
    if (o.url !== undefined) rec.url = o.url
    if (type === 'navigateBack') rec.delta = o.delta || 1
    handle.navigations.push(rec)
    return { payload: { errMsg: `${type}:ok` } }
  })

  const cloud = {
    init(o) { handle.cloudInits.push(o || {}) },
    callFunction(o) {
      const data = clone((o && o.data) || {})
      handle.calls.push(data)
      const run = () => {
        if (handle.offline) return Promise.reject({ errMsg: 'cloud.callFunction:fail request:fail network error' })
        if (!handle.backend || typeof handle.backend.call !== 'function') {
          return Promise.reject({ errMsg: 'cloud.callFunction:fail test backend not set (mock.setBackend)' })
        }
        return Promise.resolve()
          .then(() => handle.backend.call(clone(data), { name: o && o.name }))
          .then((result) => ({ result: clone(result), errMsg: 'cloud.callFunction:ok', requestID: 'test-' + handle.calls.length }),
            (err) => { throw { errMsg: 'cloud.callFunction:fail ' + ((err && (err.errMsg || err.message)) || 'error') } })
      }
      const p = run().then((res) => {
        if (o && typeof o.success === 'function') o.success(res)
        if (o && typeof o.complete === 'function') o.complete(res)
        return res
      }, (err) => {
        if (o && typeof o.fail === 'function') o.fail(err)
        if (o && typeof o.complete === 'function') o.complete(err)
        throw err
      })
      if (o && (o.success || o.fail || o.complete)) p.catch(() => {})
      return p
    },
    uploadFile: asyncApi('cloud.uploadFile', (o) => {
      if (handle.offline || handle.uploadFail) return { ok: false, payload: { errMsg: 'cloud.uploadFile:fail request:fail network error' } }
      const fileID = handle.fileIdPrefix + o.cloudPath
      handle.uploads.push({ cloudPath: o.cloudPath, filePath: o.filePath, fileID })
      return { payload: { fileID, statusCode: 200, errMsg: 'cloud.uploadFile:ok' } }
    }),
    getTempFileURL: asyncApi('cloud.getTempFileURL', (o) => ({
      payload: { fileList: (o.fileList || []).map((id) => ({ fileID: id, tempFileURL: 'https://tmp.test/' + encodeURIComponent(id), status: 0 })) },
    })),
  }

  const windowInfo = {
    pixelRatio: 2, screenWidth: 375, screenHeight: 812, windowWidth: 375, windowHeight: 812,
    statusBarHeight: 44, screenTop: 0, safeArea: { left: 0, right: 375, top: 44, bottom: 778, width: 375, height: 734 },
  }
  const systemInfo = Object.assign({
    brand: 'devtools', model: 'iPhone X', system: 'iOS 16.0', platform: 'devtools', version: '8.0.50',
    SDKVersion: '3.4.0', language: 'zh_CN', theme: 'light', fontSizeSetting: 16,
  }, windowInfo)

  const ours = {
    // 存储（同步 + 异步）；与真机一致：读取不存在的 key 返回空串；写入时做一次 JSON 序列化
    getStorageSync(key) { return storage.has(key) ? clone(storage.get(key)) : '' },
    setStorageSync(key, value) { storage.set(key, clone(value)) },
    removeStorageSync(key) { storage.delete(key) },
    clearStorageSync() { storage.clear() },
    getStorageInfoSync() { return { keys: Array.from(storage.keys()), currentSize: 0, limitSize: 10240 } },
    getStorage: asyncApi('getStorage', (o) => (storage.has(o.key) ? { payload: { data: clone(storage.get(o.key)), errMsg: 'getStorage:ok' } } : { ok: false, payload: { errMsg: 'getStorage:fail data not found' } })),
    setStorage: asyncApi('setStorage', (o) => { storage.set(o.key, clone(o.data)); return {} }),
    removeStorage: asyncApi('removeStorage', (o) => { storage.delete(o.key); return {} }),

    // 界面反馈
    showToast: asyncApi('showToast', (o) => { handle.toasts.push({ title: o.title, icon: o.icon, duration: o.duration }); return {} }),
    hideToast: asyncApi('hideToast', () => ({})),
    showLoading: asyncApi('showLoading', (o) => { handle.loadings.push({ type: 'show', title: o.title }); return {} }),
    hideLoading: asyncApi('hideLoading', () => { handle.loadings.push({ type: 'hide' }); return {} }),
    showModal: asyncApi('showModal', (o) => {
      handle.modals.push(Object.assign({}, o, { success: undefined, fail: undefined, complete: undefined }))
      const c = typeof handle.modalConfirm === 'function' ? !!handle.modalConfirm(o) : !!handle.modalConfirm
      return { payload: { confirm: c, cancel: !c, content: o.editable ? (o.content || '') : undefined, errMsg: 'showModal:ok' } }
    }),
    showActionSheet: asyncApi('showActionSheet', (o) => {
      handle.actionSheets.push({ itemList: (o.itemList || []).slice(), alertText: o.alertText })
      const i = typeof handle.actionSheetIndex === 'function' ? handle.actionSheetIndex(o) : handle.actionSheetIndex
      if (i === null || i === undefined || i < 0) return { ok: false, payload: { errMsg: 'showActionSheet:fail cancel' } }
      return { payload: { tapIndex: i, errMsg: 'showActionSheet:ok' } }
    }),
    setNavigationBarTitle: asyncApi('setNavigationBarTitle', (o) => { handle.titles.push(o.title); return {} }),
    stopPullDownRefresh: asyncApi('stopPullDownRefresh', () => { handle.pullDownStops++; return {} }),
    startPullDownRefresh: asyncApi('startPullDownRefresh', () => ({})),
    pageScrollTo: asyncApi('pageScrollTo', (o) => { handle.scrolls.push({ scrollTop: o.scrollTop, selector: o.selector }); return {} }),
    vibrateShort: asyncApi('vibrateShort', () => { handle.vibrations++; return {} }),
    showShareMenu: asyncApi('showShareMenu', () => ({})),
    hideShareMenu: asyncApi('hideShareMenu', () => ({})),

    // 路由
    navigateTo: nav('navigateTo'),
    redirectTo: nav('redirectTo'),
    switchTab: nav('switchTab'),
    reLaunch: nav('reLaunch'),
    navigateBack: nav('navigateBack'),

    // 剪贴板
    setClipboardData: asyncApi('setClipboardData', (o) => { handle.clipboard.push(o.data); return {} }),
    getClipboardData: asyncApi('getClipboardData', () => ({ payload: { data: handle.clipboard[handle.clipboard.length - 1] || '', errMsg: 'getClipboardData:ok' } })),

    // 网络
    onNetworkStatusChange(fn) { if (typeof fn === 'function') netListeners.add(fn) },
    offNetworkStatusChange(fn) { if (fn) netListeners.delete(fn); else netListeners.clear() },
    getNetworkType: asyncApi('getNetworkType', () => ({ payload: { networkType: handle.offline ? 'none' : 'wifi', errMsg: 'getNetworkType:ok' } })),

    // 系统信息
    getSystemInfoSync() { return clone(systemInfo) },
    getSystemInfo: asyncApi('getSystemInfo', () => ({ payload: clone(systemInfo) })),
    getWindowInfo() { return clone(windowInfo) },
    getAppBaseInfo() { return { SDKVersion: systemInfo.SDKVersion, language: 'zh_CN', version: systemInfo.version, theme: 'light' } },
    getDeviceInfo() { return { brand: systemInfo.brand, model: systemInfo.model, system: systemInfo.system, platform: systemInfo.platform, pixelRatio: 2 } },
    getMenuButtonBoundingClientRect() { return { width: 87, height: 32, top: 48, right: 365, bottom: 80, left: 278 } },

    nextTick(fn) { later(fn) },
    createSelectorQuery: makeSelectorQuery,
    createIntersectionObserver() {
      const ob = { relativeTo() { return ob }, relativeToViewport() { return ob }, observe() { return ob }, disconnect() {} }
      return ob
    },

    cloud,
  }

  const wx = Object.assign({}, simApi, ours)
  handle.wx = wx
  global.wx = wx
  global.App = function (def) { handle.app = def; return def }
  global.getApp = function () { return handle.app || (handle.app = { globalData: {} }) }
  global.getCurrentPages = function () { return handle.pages }
  return handle
}

module.exports = { installWxMock }
