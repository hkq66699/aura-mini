// 内存版 wx-server-sdk（只覆盖云函数 aura 用到的部分），行为尽量贴近真实 SDK：
//   · cloud.init / DYNAMIC_CURRENT_ENV / getWXContext / database / openapi.security.msgSecCheck
//   · db.collection(name)：doc(id).get/set/update/remove、add、where/orderBy/skip/limit/field/get/count/update/remove
//   · db.command：查询 eq/neq/gt/gte/lt/lte/in/nin/exists/and/or，更新 inc/set/remove/push/pull/pullAll/addToSet
//   · db.createCollection(name)
// 与真实 SDK 一致的错误语义：
//   · 集合不存在：任何读写都 reject，errCode -502005，message 含 "database collection not exists"
//   · doc(id).get() 记录不存在：reject，errCode -1，message "document.get:fail document with _id X does not exist"
//   · add 撞 _id：reject，errCode -502001，message 含 "E11000 duplicate key error"
//   · doc(id).set 不撞 _id（存在即整体替换，返回 stats.updated / stats.created）
//   · doc(id).update 记录不存在不报错，stats.updated = 0；doc(id).remove 不存在 stats.removed = 0
//   · 未指定 limit 的 get() 最多返回 100 条（服务端 SDK 默认值），limit 上限 1000
//   · stats.updated 与 MongoDB 的 nModified 一致：值没有变化（如 addToSet 已存在的元素）计 0
'use strict'

const crypto = require('crypto')

class MockSdkError extends Error {
  constructor(errCode, message) {
    super(message)
    this.errCode = errCode
    this.errMsg = message
  }
}

const ERR = {
  collectionMissing: (api, name) => new MockSdkError(-502005,
    `${api}:fail -502005 database collection not exists. [ResourceNotFound] Db or Table not exist: ${name}. Please check your request, but if the problem persists, contact us.`),
  docMissing: (id) => new MockSdkError(-1, `document.get:fail document with _id ${id} does not exist`),
  duplicate: (api, name, id) => new MockSdkError(-502001,
    `${api}:fail -502001 database request fail. [FailedOperation] E11000 duplicate key error collection: ${name} index: _id_ dup key: { _id: "${id}" }`),
  collectionExists: (name) => new MockSdkError(-501001,
    `createCollection:fail -501001 resource system error. [ResourceInUse] Table exist: ${name}`),
  invalidParam: (api, msg) => new MockSdkError(-501007, `${api}:fail -501007 invalid parameters. ${msg}`),
}

// ---------------------------------------------------------------- 命令
class QueryCmd {
  constructor(op, operand) { this.op = op; this.operand = operand }
  and(...args) { return new QueryCmd('and', [this].concat(flatArgs(args))) }
  or(...args) { return new QueryCmd('or', [this].concat(flatArgs(args))) }
}
class UpdateCmd {
  constructor(op, operand) { this.op = op; this.operand = operand }
}
const flatArgs = (args) => (args.length === 1 && Array.isArray(args[0]) ? args[0] : args)

function createCommand() {
  return {
    eq: (v) => new QueryCmd('eq', v),
    neq: (v) => new QueryCmd('neq', v),
    gt: (v) => new QueryCmd('gt', v),
    gte: (v) => new QueryCmd('gte', v),
    lt: (v) => new QueryCmd('lt', v),
    lte: (v) => new QueryCmd('lte', v),
    in: (arr) => {
      if (!Array.isArray(arr)) throw ERR.invalidParam('command.in', 'in 的参数必须是数组')
      return new QueryCmd('in', arr)
    },
    nin: (arr) => {
      if (!Array.isArray(arr)) throw ERR.invalidParam('command.nin', 'nin 的参数必须是数组')
      return new QueryCmd('nin', arr)
    },
    exists: (b) => new QueryCmd('exists', !!b),
    and: (...args) => new QueryCmd('and', flatArgs(args)),
    or: (...args) => new QueryCmd('or', flatArgs(args)),
    inc: (n) => {
      if (typeof n !== 'number') throw ERR.invalidParam('command.inc', 'inc 的参数必须是数字')
      return new UpdateCmd('inc', n)
    },
    set: (v) => new UpdateCmd('set', v),
    remove: () => new UpdateCmd('remove'),
    push: (v) => new UpdateCmd('push', v),
    pull: (v) => new UpdateCmd('pull', v),
    pullAll: (arr) => new UpdateCmd('pullAll', arr),
    addToSet: (v) => new UpdateCmd('addToSet', v),
  }
}

// ---------------------------------------------------------------- 工具
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) &&
  !(v instanceof QueryCmd) && !(v instanceof UpdateCmd) && !(v instanceof Date)

function clone(v) {
  if (v instanceof Date) return new Date(v.getTime())
  if (Array.isArray(v)) return v.map(clone)
  if (v && typeof v === 'object') {
    const out = {}
    for (const k of Object.keys(v)) out[k] = clone(v[k])
    return out
  }
  return v
}

function deepEqual(a, b) {
  if (a === b) return true
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime()
  if (typeof a !== typeof b || !a || !b || typeof a !== 'object') return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const ka = Object.keys(a)
  const kb = Object.keys(b)
  if (ka.length !== kb.length) return false
  return ka.every((k) => deepEqual(a[k], b[k]))
}

function getPath(doc, path) {
  let cur = doc
  for (const p of path.split('.')) {
    if (cur == null || typeof cur !== 'object') return undefined
    cur = cur[p]
  }
  return cur
}

function setPath(doc, path, value) {
  const parts = path.split('.')
  let cur = doc
  for (let i = 0; i < parts.length - 1; i++) {
    if (cur[parts[i]] == null || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {}
    cur = cur[parts[i]]
  }
  cur[parts[parts.length - 1]] = value
}

function deletePath(doc, path) {
  const parts = path.split('.')
  let cur = doc
  for (let i = 0; i < parts.length - 1; i++) {
    if (cur == null || typeof cur !== 'object') return
    cur = cur[parts[i]]
  }
  if (cur && typeof cur === 'object') delete cur[parts[parts.length - 1]]
}

const cmpVal = (v) => (v instanceof Date ? v.getTime() : v)
function compare(a, b) {
  const x = cmpVal(a)
  const y = cmpVal(b)
  if (x === undefined || x === null || y === undefined || y === null) return NaN
  if (typeof x !== typeof y) return NaN
  return x < y ? -1 : x > y ? 1 : 0
}

// 单个字段值是否满足条件（Mongo 语义：数组字段对标量条件按「任一元素满足」）
function matchField(value, cond) {
  if (cond instanceof QueryCmd) {
    const o = cond.operand
    switch (cond.op) {
      case 'eq': return matchField(value, o)
      case 'neq': return !matchField(value, o)
      case 'gt': return anyElem(value, (v) => compare(v, o) > 0)
      case 'gte': return anyElem(value, (v) => compare(v, o) >= 0)
      case 'lt': return anyElem(value, (v) => compare(v, o) < 0)
      case 'lte': return anyElem(value, (v) => compare(v, o) <= 0)
      case 'in': return o.some((x) => matchField(value, x))
      case 'nin': return !o.some((x) => matchField(value, x))
      case 'exists': return (value !== undefined) === o
      case 'and': return o.every((c) => matchField(value, c))
      case 'or': return o.some((c) => matchField(value, c))
      default: throw new Error(`mock: unsupported query command ${cond.op}`)
    }
  }
  if (cond instanceof UpdateCmd) throw ERR.invalidParam('collection.where', '查询条件里不能使用更新指令')
  if (Array.isArray(value) && !Array.isArray(cond)) return value.some((v) => deepEqual(v, cond))
  return deepEqual(value, cond)
}

function anyElem(value, pred) {
  if (Array.isArray(value)) return value.some(pred)
  return pred(value)
}

// 把嵌套对象条件拍平成点路径（与真实 SDK 一致：{a:{b:1}} 等价于 {'a.b':1}）
function flattenCond(obj, prefix, out) {
  for (const k of Object.keys(obj)) {
    const path = prefix ? `${prefix}.${k}` : k
    const v = obj[k]
    if (v === undefined) throw ERR.invalidParam('collection.where', `查询条件 ${path} 的值不能为 undefined`)
    if (isPlainObject(v)) flattenCond(v, path, out)
    else out[path] = v
  }
  return out
}

function matchDoc(doc, cond) {
  if (cond == null) return true
  if (cond instanceof QueryCmd) {
    if (cond.op === 'and') return cond.operand.every((c) => matchDoc(doc, c))
    if (cond.op === 'or') return cond.operand.some((c) => matchDoc(doc, c))
    throw new Error(`mock: top-level command ${cond.op} not supported`)
  }
  const flat = flattenCond(cond, '', {})
  return Object.keys(flat).every((path) => matchField(getPath(doc, path), flat[path]))
}

// 更新数据拍平：普通嵌套对象按点路径更新字段，指令 / 数组 / 标量原样
function flattenUpdate(obj, prefix, out) {
  for (const k of Object.keys(obj)) {
    const path = prefix ? `${prefix}.${k}` : k
    const v = obj[k]
    if (isPlainObject(v) && Object.keys(v).length) flattenUpdate(v, path, out)
    else out[path] = v
  }
  return out
}

function containsUpdateCmd(v) {
  if (v instanceof UpdateCmd) return true
  if (Array.isArray(v)) return v.some(containsUpdateCmd)
  if (isPlainObject(v)) return Object.keys(v).some((k) => containsUpdateCmd(v[k]))
  return false
}

function resolveValue(v) {
  if (v && v.__mockServerDate) return new Date(Date.now() + (v.offset || 0))
  if (Array.isArray(v)) return v.map(resolveValue)
  if (isPlainObject(v)) {
    const out = {}
    for (const k of Object.keys(v)) out[k] = resolveValue(v[k])
    return out
  }
  return v
}

function applyUpdate(doc, data, api) {
  if (!isPlainObject(data) || !Object.keys(data).length) throw ERR.invalidParam(api, 'data 不能为空')
  if (Object.prototype.hasOwnProperty.call(data, '_id')) throw ERR.invalidParam(api, '不能更新 _id 的值')
  const before = clone(doc)
  const flat = flattenUpdate(data, '', {})
  for (const path of Object.keys(flat)) {
    const v = flat[path]
    if (v === undefined) continue
    if (!(v instanceof UpdateCmd)) { setPath(doc, path, clone(resolveValue(v))); continue }
    const cur = getPath(doc, path)
    switch (v.op) {
      case 'inc': {
        if (cur !== undefined && typeof cur !== 'number') throw new MockSdkError(-502001, `${api}:fail -502001 database request fail. Cannot apply $inc to a value of non-numeric type`)
        setPath(doc, path, (cur || 0) + v.operand)
        break
      }
      case 'set': setPath(doc, path, clone(resolveValue(v.operand))); break
      case 'remove': deletePath(doc, path); break
      case 'push':
      case 'addToSet': {
        if (cur !== undefined && !Array.isArray(cur)) throw new MockSdkError(-502001, `${api}:fail -502001 database request fail. Cannot apply $${v.op} to a non-array field`)
        const arr = Array.isArray(cur) ? cur : []
        const items = isPlainObject(v.operand) && Array.isArray(v.operand.each) ? v.operand.each : [v.operand]
        for (const it of items) {
          if (v.op === 'addToSet' && arr.some((x) => deepEqual(x, it))) continue
          arr.push(clone(it))
        }
        setPath(doc, path, arr)
        break
      }
      case 'pull': {
        if (Array.isArray(cur)) setPath(doc, path, cur.filter((x) => !matchField(x, v.operand)))
        break
      }
      case 'pullAll': {
        if (Array.isArray(cur)) setPath(doc, path, cur.filter((x) => !v.operand.some((y) => deepEqual(x, y))))
        break
      }
      default: throw new Error(`mock: unsupported update command ${v.op}`)
    }
  }
  return !deepEqual(before, doc)
}

function project(doc, fields) {
  if (!fields) return clone(doc)
  const keys = Object.keys(fields)
  const include = keys.filter((k) => fields[k])
  if (include.length) {
    const out = { _id: doc._id }
    for (const k of include) {
      const v = getPath(doc, k)
      if (v !== undefined) setPath(out, k, clone(v))
    }
    if (fields._id === false) delete out._id
    return out
  }
  const out = clone(doc)
  for (const k of keys) deletePath(out, k)
  return out
}

const tick = () => new Promise((r) => setImmediate(r))
const newId = () => crypto.randomBytes(16).toString('hex')

// ---------------------------------------------------------------- 数据库
function createDatabase(state) {
  const command = createCommand()

  function store(name, api) {
    const c = state.collections[name]
    if (!c) throw ERR.collectionMissing(api, name)
    return c
  }

  // 每个操作都异步完成，模拟真实网络往返
  function op(fn) {
    return tick().then(() => { state.dbCalls++; return fn() })
  }

  class Query {
    constructor(name, opts) {
      this._name = name
      this._o = Object.assign({ where: [], order: [], skip: 0, limit: null, fields: null }, opts || {})
    }
    _with(patch) { return new Query(this._name, Object.assign({}, this._o, patch)) }
    where(cond) {
      if (cond == null || typeof cond !== 'object') throw ERR.invalidParam('collection.where', 'where 的参数必须是对象')
      if (isPlainObject(cond)) flattenCond(cond, '', {}) // 立即校验 undefined
      return this._with({ where: this._o.where.concat([cond]) })
    }
    orderBy(field, dir) {
      if (dir !== 'asc' && dir !== 'desc') throw ERR.invalidParam('collection.orderBy', 'orderBy 的方向只能是 asc 或 desc')
      return this._with({ order: this._o.order.concat([[field, dir]]) })
    }
    skip(n) {
      if (typeof n !== 'number' || n < 0) throw ERR.invalidParam('collection.skip', 'skip 必须是非负数')
      return this._with({ skip: n })
    }
    limit(n) {
      if (typeof n !== 'number' || n < 1) throw ERR.invalidParam('collection.limit', 'limit 必须是正数')
      return this._with({ limit: n })
    }
    field(fields) {
      if (!isPlainObject(fields)) throw ERR.invalidParam('collection.field', 'field 的参数必须是对象')
      return this._with({ fields })
    }
    _match(api) {
      const c = store(this._name, api)
      return Object.keys(c).map((id) => c[id]).filter((d) => this._o.where.every((w) => matchDoc(d, w)))
    }
    get() {
      return op(() => {
        let rows = this._match('collection.get')
        const order = this._o.order
        if (order.length) {
          rows = rows.slice().sort((a, b) => {
            for (const [f, dir] of order) {
              const r = compare(getPath(a, f), getPath(b, f))
              const x = Number.isNaN(r) ? 0 : r
              if (x) return dir === 'desc' ? -x : x
            }
            return 0
          })
        }
        const limit = Math.min(this._o.limit == null ? 100 : this._o.limit, 1000)
        rows = rows.slice(this._o.skip, this._o.skip + limit)
        return { data: rows.map((d) => project(d, this._o.fields)), errMsg: 'collection.get:ok' }
      })
    }
    count() {
      return op(() => ({ total: this._match('collection.count').length, errMsg: 'collection.count:ok' }))
    }
    update(opts) {
      return op(() => {
        const data = opts && opts.data
        const rows = this._match('collection.update')
        let updated = 0
        for (const d of rows) if (applyUpdate(d, data, 'collection.update')) updated++
        return { stats: { updated }, errMsg: 'collection.update:ok' }
      })
    }
    remove() {
      return op(() => {
        const c = store(this._name, 'collection.remove')
        const rows = this._match('collection.remove')
        for (const d of rows) delete c[d._id]
        return { stats: { removed: rows.length }, errMsg: 'collection.remove:ok' }
      })
    }
  }

  class Collection extends Query {
    constructor(name) { super(name) }
    doc(id) {
      if (typeof id !== 'string' && typeof id !== 'number') throw ERR.invalidParam('collection.doc', 'docId 必须是字符串或数字')
      return new DocumentRef(this._name, String(id))
    }
    add(opts) {
      return op(() => {
        const data = opts && opts.data
        if (!isPlainObject(data)) throw ERR.invalidParam('collection.add', 'data 必须是对象')
        if (containsUpdateCmd(data)) throw ERR.invalidParam('collection.add', 'add 不能使用更新指令')
        const c = store(this._name, 'collection.add')
        const id = data._id != null ? String(data._id) : newId()
        if (c[id]) throw ERR.duplicate('collection.add', this._name, id)
        const doc = clone(resolveValue(data))
        doc._id = id
        c[id] = doc
        return { _id: id, errMsg: 'collection.add:ok' }
      })
    }
  }

  class DocumentRef {
    constructor(name, id) { this._name = name; this._id = id }
    get() {
      return op(() => {
        const c = store(this._name, 'document.get')
        if (!c[this._id]) throw ERR.docMissing(this._id)
        return { data: clone(c[this._id]), errMsg: 'document.get:ok' }
      })
    }
    set(opts) {
      return op(() => {
        const data = opts && opts.data
        if (!isPlainObject(data) || !Object.keys(data).length) throw ERR.invalidParam('document.set', 'data 不能为空')
        if (Object.prototype.hasOwnProperty.call(data, '_id')) throw ERR.invalidParam('document.set', '不能更新 _id 的值')
        if (containsUpdateCmd(data)) throw ERR.invalidParam('document.set', 'set 不能使用更新指令')
        const c = store(this._name, 'document.set')
        const existed = !!c[this._id]
        const doc = clone(resolveValue(data))
        doc._id = this._id
        c[this._id] = doc
        return { _id: this._id, stats: { updated: existed ? 1 : 0, created: existed ? 0 : 1 }, errMsg: 'document.set:ok' }
      })
    }
    update(opts) {
      return op(() => {
        const c = store(this._name, 'document.update')
        const data = opts && opts.data
        const doc = c[this._id]
        if (!doc) {
          if (!isPlainObject(data) || !Object.keys(data).length) throw ERR.invalidParam('document.update', 'data 不能为空')
          return { stats: { updated: 0 }, errMsg: 'document.update:ok' }
        }
        const changed = applyUpdate(doc, data, 'document.update')
        return { stats: { updated: changed ? 1 : 0 }, errMsg: 'document.update:ok' }
      })
    }
    remove() {
      return op(() => {
        const c = store(this._name, 'document.remove')
        const existed = !!c[this._id]
        delete c[this._id]
        return { stats: { removed: existed ? 1 : 0 }, errMsg: 'document.remove:ok' }
      })
    }
  }

  return {
    command,
    collection(name) {
      if (typeof name !== 'string' || !name) throw ERR.invalidParam('db.collection', '集合名不能为空')
      return new Collection(name)
    },
    createCollection(name) {
      return op(() => {
        state.createCollectionCalls.push(name)
        if (state.collections[name]) throw ERR.collectionExists(name)
        state.collections[name] = {}
        return { errMsg: 'createCollection:ok' }
      })
    },
    serverDate(opts) { return { __mockServerDate: true, offset: (opts && opts.offset) || 0 } },
  }
}

// ---------------------------------------------------------------- 内容安全
function secResponse(suggest) {
  const label = suggest === 'pass' ? 100 : 20001
  return {
    errCode: 0,
    errMsg: 'openapi.security.msgSecCheck:ok',
    result: { suggest, label },
    detail: [{ strategy: 'content_model', errcode: 0, suggest, label, prob: 90 }],
    traceId: newId(),
  }
}

async function runSecCheck(state, params) {
  await tick()
  state.secCheckCalls.push(clone(params))
  const p = params || {}
  if (typeof p.openid !== 'string' || !p.openid || p.version !== 2 || [1, 2, 3, 4].indexOf(p.scene) < 0 ||
    typeof p.content !== 'string' || !p.content) {
    throw new MockSdkError(47001, 'openapi.security.msgSecCheck:fail data format error')
  }
  let mode = state.secCheck
  if (typeof mode === 'function') {
    mode = await mode(clone(p))
    if (mode && typeof mode === 'object') return mode // 自定义完整响应
  }
  if (mode === 'throw') throw new MockSdkError(-604101, 'openapi.security.msgSecCheck:fail system error')
  if (mode === 'risky' || mode === 'review' || mode === 'pass') return secResponse(mode)
  return secResponse('pass')
}

// ---------------------------------------------------------------- SDK
function createMockSdk(options) {
  const opts = options || {}
  const initialOpenid = opts.openid === undefined ? 'test-openid-a' : opts.openid
  const state = {
    openid: initialOpenid,
    collections: {},
    secCheck: 'pass', // 'pass' | 'risky' | 'review' | 'throw' | (params) => mode | response
    secCheckCalls: [],
    createCollectionCalls: [],
    initConfig: null,
    dbCalls: 0,
  }
  const db = createDatabase(state)
  const DYNAMIC_CURRENT_ENV = Symbol('DYNAMIC_CURRENT_ENV')

  const contextOf = (openid) => ({
    OPENID: openid || undefined,
    APPID: 'wx-mock-appid',
    UNIONID: undefined,
    ENV: 'mock-env',
    SOURCE: 'wx_client',
  })

  const sdk = {
    DYNAMIC_CURRENT_ENV,
    init(config) { state.initConfig = config || {} },
    getWXContext() { return contextOf(state.openid) },
    database() { return db },
    openapi: {
      security: {
        msgSecCheck: (params) => runSecCheck(state, params),
      },
    },
  }

  function reset() {
    state.openid = initialOpenid
    state.collections = {}
    state.secCheck = 'pass'
    state.secCheckCalls = []
    state.createCollectionCalls = []
    state.dbCalls = 0
  }

  // 单次调用用的 SDK：身份在发起调用时确定（真实环境里每次调用都有自己的上下文），其余能力与 sdk 共享
  function sdkForCall() {
    const openid = state.openid
    return Object.assign({}, sdk, { getWXContext: () => contextOf(openid) })
  }

  return { sdk, state, reset, sdkForCall }
}

module.exports = { createMockSdk, MockSdkError, ERR }
