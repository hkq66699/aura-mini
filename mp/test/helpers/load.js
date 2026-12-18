// 在 Node 里加载小程序页面 / 组件（miniprogram-simulate + jsdom），并提供「干净模块」工具。
// 用法见 test/README.md。
'use strict'
const path = require('path')
const fs = require('fs')
const { JSDOM } = require('jsdom')

const MP_ROOT = path.resolve(__dirname, '../../miniprogram')

// ---------------------------------------------------------------- DOM 环境（miniprogram-simulate 需要）
function setupDom() {
  if (global.__auraDom) return
  const dom = new JSDOM('<!DOCTYPE html><html><head></head><body></body></html>', { url: 'https://servicewechat.com/test/' })
  const win = dom.window
  global.__auraDom = dom
  global.window = win
  global.document = win.document
  // 事件类必须用 jsdom 的（Node 自带的 Event / CustomEvent 不能派发到 jsdom 节点上）
  const names = [
    'Event', 'CustomEvent', 'TouchEvent', 'MouseEvent', 'UIEvent', 'KeyboardEvent', 'FocusEvent',
    'Node', 'Element', 'HTMLElement', 'Text', 'Comment', 'DocumentFragment', 'ShadowRoot',
    'MutationObserver', 'getComputedStyle', 'HTMLStyleElement', 'CSSStyleDeclaration',
  ]
  for (const n of names) if (win[n] !== undefined) global[n] = win[n]
  if (!global.requestAnimationFrame) global.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16)
  if (!global.cancelAnimationFrame) global.cancelAnimationFrame = (id) => clearTimeout(id)
}
setupDom()

// miniprogram-simulate 加载时会把自带的 wx 桩挂到 global.wx；先保存测试已装好的 mock，加载后还原
const savedWx = global.wx
const simulate = require('miniprogram-simulate')
if (savedWx) global.wx = savedWx

// ---------------------------------------------------------------- 干净模块
// 每个测试开头调用：清掉 miniprogram/ 下已缓存的模块（引擎和详情数据这类只读的生成物保留，加载很慢），
// 按需覆盖 config，再初始化 cloud / store（与 app.onLaunch 相同）。
const KEEP = [path.join(MP_ROOT, 'lib', 'engine.js'), path.join(MP_ROOT, 'pkg-perfume', 'data') + path.sep]
let lastStore = null

function clearMiniprogramCache() {
  for (const id of Object.keys(require.cache)) {
    if (!id.startsWith(MP_ROOT + path.sep)) continue
    if (KEEP.some((k) => id === k || (k.endsWith(path.sep) && id.startsWith(k)))) continue
    delete require.cache[id]
  }
}

function applyConfig(config, overrides) {
  const o = Object.assign({}, overrides || {})
  if (o.cloud !== undefined) { // 简写：cloud: true → CLOUD_ENV='test-env'；cloud: false → ''
    if (o.CLOUD_ENV === undefined) o.CLOUD_ENV = o.cloud ? 'test-env' : ''
    delete o.cloud
  }
  for (const k of Object.keys(o)) {
    if (k === 'FEATURES' && o.FEATURES && typeof o.FEATURES === 'object') {
      config.FEATURES = Object.assign({}, config.FEATURES || {}, o.FEATURES)
    } else {
      config[k] = o[k]
    }
  }
  return config
}

/**
 * @param {object} [opts]
 * @param {object} [opts.config]  覆盖 config.js，如 { CLOUD_ENV: 'test-env' } / { cloud: true } / { IMAGE_BASE: 'cloud://x/images/' } / { FEATURES: { comments: false } }
 * @param {boolean} [opts.init=true]  是否执行 cloud.init() + store.init()
 * @param {boolean} [opts.app=false]  改为加载 app.js 并执行 onLaunch（含 store.pull()）
 * @returns {{config, cloud, store, util, app?}}
 */
function freshModules(opts) {
  const o = opts || {}
  if (lastStore && typeof lastStore.__reset === 'function') lastStore.__reset()
  clearMiniprogramCache()
  const config = applyConfig(require(path.join(MP_ROOT, 'config.js')), o.config)
  const cloud = require(path.join(MP_ROOT, 'lib', 'cloud.js'))
  const store = require(path.join(MP_ROOT, 'lib', 'store.js'))
  const util = require(path.join(MP_ROOT, 'lib', 'util.js'))
  lastStore = store
  const out = { config, cloud, store, util }
  if (o.app) {
    out.app = launchApp()
  } else if (o.init !== false) {
    cloud.init()
    store.init()
  }
  return out
}

// 加载 app.js（通过 wx-mock 装好的 global.App 捕获定义）并执行 onLaunch / onShow
function launchApp() {
  if (typeof global.App !== 'function') throw new Error('launchApp: 先调用 installWxMock()')
  let def = null
  const origApp = global.App
  global.App = (d) => { def = d; return origApp(d) }
  try {
    delete require.cache[path.join(MP_ROOT, 'app.js')]
    require(path.join(MP_ROOT, 'app.js'))
  } finally {
    global.App = origApp
  }
  if (!def) throw new Error('app.js 没有调用 App()')
  if (typeof def.onLaunch === 'function') def.onLaunch({ path: 'pages/home/home', query: {}, scene: 1001 })
  if (typeof def.onShow === 'function') def.onShow({ path: 'pages/home/home', query: {}, scene: 1001 })
  return def
}

// ---------------------------------------------------------------- 加载 / 渲染
// 'pages/home/home'、'/components/x/x' 都相对 miniprogram/；也接受磁盘绝对路径（测试临时页面用）
function absPath(p) {
  const s = String(p).replace(/\.(js|json|wxml|wxss)$/, '')
  if (path.isAbsolute(s) && fs.existsSync(s + '.json')) return s
  return path.join(MP_ROOT, s.replace(/^\/+/, ''))
}

// 只注册不渲染，返回 simulate 的组件 id
function load(p, options) {
  return simulate.load(absPath(p), Object.assign({ rootPath: MP_ROOT, compiler: 'simulate' }, options || {}))
}

// 注册 + 渲染 + 挂载（触发 attached），返回 j-component 包装对象（.data / .instance / .dom / querySelector …）
function mount(p, props, options) {
  const id = load(p, options)
  const comp = simulate.render(id, props || {})
  const parent = document.createElement('parent-wrapper')
  document.body.appendChild(parent)
  comp.attach(parent)
  return comp
}

// 让 Promise / setTimeout(0) 链跑完
async function settle(rounds) {
  const n = rounds || 6
  for (let i = 0; i < n; i++) {
    await new Promise((r) => setImmediate(r))
    await new Promise((r) => setTimeout(r, 0))
  }
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms || 0))

/**
 * 加载页面（页面用 Component({...}) 构造，生命周期写在 methods 里）。
 * 默认执行 onLoad(query) → onShow()，并把页面压入 getCurrentPages()。
 * @returns 页面句柄：{ comp, page, data, onLoad, onShow, onHide, onUnload, onReachBottom, onPullDownRefresh, call, find, findAll, tap, text, unmount }
 */
async function mountPage(route, opts) {
  const o = opts || {}
  const query = o.query || {}
  const comp = mount(route, o.props || {}, o.options)
  const page = comp.instance
  const r = String(route).replace(/^\/+/, '')
  page.route = r
  page.options = query
  const stack = typeof global.getCurrentPages === 'function' ? global.getCurrentPages() : null
  if (Array.isArray(stack)) stack.push(page)

  const call = async (name, ...args) => {
    const fn = page[name]
    if (typeof fn !== 'function') return undefined
    const res = await fn.apply(page, args)
    await settle()
    return res
  }
  const handle = {
    comp,
    page,
    route: r,
    get data() { return comp.data },
    call,
    onLoad: (q) => call('onLoad', q || query),
    onShow: () => call('onShow'),
    onHide: () => call('onHide'),
    onUnload: () => call('onUnload'),
    onReachBottom: () => call('onReachBottom'),
    onPullDownRefresh: () => call('onPullDownRefresh'),
    onShareAppMessage: (arg) => (typeof page.onShareAppMessage === 'function' ? page.onShareAppMessage(arg || { from: 'menu' }) : undefined),
    find: (sel) => find(comp, sel),
    findAll: (sel) => findAll(comp, sel),
    tap: (sel, detail) => tap(comp, sel, detail),
    text: () => textOf(comp),
    async unmount() {
      await call('onUnload')
      comp.detach()
      if (Array.isArray(stack)) { const i = stack.indexOf(page); if (i >= 0) stack.splice(i, 1) }
    },
  }
  if (o.load !== false) await call('onLoad', query)
  if (o.show !== false && o.load !== false) await call('onShow')
  await settle()
  return handle
}

// ---------------------------------------------------------------- 查询 / 交互
// 选择器里用 ' >>> ' 进入子组件，例如 find(page, '.list match-card >>> .madd-hit')（子组件用标签名或 class 选中）
function find(comp, selector) {
  const parts = String(selector).split(/\s*>>>\s*/)
  let cur = comp
  for (const part of parts) {
    if (!cur) return null
    cur = cur.querySelector(part) || null
  }
  return cur
}
function findAll(comp, selector) {
  const parts = String(selector).split(/\s*>>>\s*/)
  let list = [comp]
  for (const part of parts) {
    const next = []
    for (const c of list) next.push(...(c.querySelectorAll(part) || []))
    list = next
  }
  return list
}

// 触发事件（默认 tap），等异步处理跑完
async function tap(comp, selector, detail) {
  return fire(comp, selector, 'tap', detail)
}
async function fire(comp, selector, eventName, detail) {
  const node = selector ? find(comp, selector) : comp
  if (!node) throw new Error(`找不到节点：${selector}`)
  node.dispatchEvent(eventName, { detail: detail || {} })
  await settle()
  return node
}

// 收集组件抛出的自定义事件的 detail
function listen(comp, eventName) {
  const got = []
  comp.addEventListener(eventName, (e) => got.push(e.detail))
  return got
}

function textOf(comp) {
  return comp && comp.dom ? comp.dom.textContent.replace(/\s+/g, ' ').trim() : ''
}

module.exports = {
  MP_ROOT, simulate,
  freshModules, launchApp, clearMiniprogramCache, applyConfig,
  load, mount, mountPage,
  find, findAll, tap, fire, listen, textOf,
  settle, wait,
}
