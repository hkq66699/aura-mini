// 本机状态 + 云同步队列（miniprogram/lib/store.js）：失败重试不丢数据、pull 与 flush 并发、补拉、昵称合并、校正
'use strict'
const { test, describe, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { installWxMock } = require('./helpers/wx-mock')
const { createBackend } = require('./helpers/cloud-backend')
const L = require('./helpers/load')

const K1 = 'store-test-a'
const K2 = 'store-test-b'

let mock, m, real

// 包一层真实云函数：可以让某个 action 失败、或在返回前暂停（模拟慢请求）
function wrapBackend() {
  real = createBackend({ openid: 'user-a' })
  const ctl = {
    fail: {}, // action → code（一直失败）
    gates: {}, // action → Promise（等它 resolve 才真正执行）
    seen: [],
    call(event) {
      ctl.seen.push(event.action)
      const code = ctl.fail[event.action]
      if (code) return Promise.resolve({ ok: false, code, message: '测试失败' })
      const gate = ctl.gates[event.action]
      return Promise.resolve(gate).then(() => real.call(event))
    },
  }
  return ctl
}

function setup(ctl, { app = false } = {}) {
  mock = installWxMock({ backend: ctl })
  m = L.freshModules({ config: { cloud: true }, app })
}

const tick = () => new Promise((r) => setTimeout(r, 0))
// 等到条件成立（后台写云端不返回 Promise，用轮询等它完成）
async function until(fn, ms = 2000) {
  const end = Date.now() + ms
  while (!(await fn())) {
    if (Date.now() > end) throw new Error('等待超时')
    await new Promise((r) => setTimeout(r, 10))
  }
}

describe('flush：失败时不丢数据', () => {
  let ctl
  beforeEach(() => { ctl = wrapBackend(); setup(ctl) })

  test('服务端异常（server_error）保留队列并转为待重试，恢复后同步成功', async () => {
    ctl.fail.applyOps = 'server_error'
    m.store.setOwned(K1, true)
    const ok = await m.store.flush()
    assert.equal(ok, false)
    const s = m.store.getState()
    assert.equal(s.pendingCount, 1, '没有被丢弃')
    assert.equal(s.syncState, 'offline')
    assert.ok(m.store.isOwned(K1))

    delete ctl.fail.applyOps
    assert.equal(await m.store.retryNow(), true)
    assert.equal(m.store.getState().pendingCount, 0)
    assert.deepEqual((await real.call({ action: 'getState' })).data.owned, [K1])
  })

  test('未知错误码同样保留；只有 invalid / unknown_action 才丢弃这一批', async () => {
    ctl.fail.applyOps = 'something_new'
    m.store.setLiked(K1, true)
    await m.store.flush()
    assert.equal(m.store.getState().pendingCount, 1)

    ctl.fail.applyOps = 'invalid'
    await m.store.retryNow()
    assert.equal(m.store.getState().pendingCount, 0, '参数非法的批次重放也不会成功，丢弃')
    assert.equal(m.store.getState().syncState, 'idle')
  })
})

describe('pull 与 flush 并发', () => {
  test('pull 读到的是同步之前的快照时，刚同步成功的操作不会被冲掉', async () => {
    const ctl = wrapBackend()
    setup(ctl)
    await m.store.pull()
    // 让 getState 卡住：它「读到」的是 setOwned 之前的云端数据
    let release
    const snapshot = real.call({ action: 'getState' })
    ctl.gates.getState = new Promise((r) => { release = r })
    const origCall = ctl.call
    ctl.call = (event) => (event.action === 'getState'
      ? ctl.gates.getState.then(() => snapshot)
      : origCall(event))

    const pulling = m.store.pull()
    m.store.setOwned(K1, true)
    await m.store.flush() // 同步成功，队列已清空
    assert.equal(m.store.getState().pendingCount, 0)
    release()
    await pulling
    assert.ok(m.store.isOwned(K1), '旧快照里没有 K1，但它刚同步成功，仍然保留')
  })
})

describe('启动时拉取失败后补拉', () => {
  test('启动拉取失败 → 回到前台（sync）时再拉一次，成功后变回已同步', async () => {
    const ctl = wrapBackend()
    await real.call({ action: 'applyOps', ops: [{ type: 'owned', key: K2, on: true }] })
    ctl.fail.getState = 'server_error'
    setup(ctl, { app: true })
    await tick(); await tick()
    assert.equal(m.store.getState().syncState, 'offline')
    assert.equal(m.store.isOwned(K2), false)

    delete ctl.fail.getState
    await m.store.sync()
    assert.equal(m.store.getState().syncState, 'idle')
    assert.ok(m.store.isOwned(K2), '云端已有的数据拉下来了')
  })

  test('已经拉过一次时，sync 只推队列、不重复拉', async () => {
    const ctl = wrapBackend()
    setup(ctl)
    await m.store.pull()
    ctl.seen.length = 0
    m.store.setLiked(K1, true)
    await m.store.sync()
    assert.deepEqual(ctl.seen, ['applyOps'])
  })
})

describe('第一次连上云端：昵称合并', () => {
  test('本机已取昵称、云端为空 → 保留本机昵称并写到云端', async () => {
    const ctl = wrapBackend()
    mock = installWxMock({ backend: ctl })
    // 先在纯本机模式下取昵称
    m = L.freshModules({ config: { CLOUD_ENV: '' } })
    await m.store.setProfile({ nickname: '阿青', avatar: 'wxfile://tmp/avatar.png' })
    // 开通云开发后重新启动（同一份本机存储）
    m = L.freshModules({ config: { cloud: true } })
    assert.equal(m.store.getState().profile.nickname, '阿青')
    await m.store.pull()
    assert.equal(m.store.getState().profile.nickname, '阿青', '没有被云端的空昵称覆盖')
    await until(async () => (await real.call({ action: 'getState' })).data.profile.nickname)
    const remote = (await real.call({ action: 'getState' })).data.profile
    assert.equal(remote.nickname, '阿青')
    assert.equal(remote.avatar, '', '本机临时头像不是云存储地址，不写到云端')
  })

  test('云端已有昵称时以云端为准', async () => {
    const ctl = wrapBackend()
    await real.call({ action: 'updateProfile', nickname: '云端昵称', avatar: '' })
    mock = installWxMock({ backend: ctl })
    m = L.freshModules({ config: { CLOUD_ENV: '' } })
    await m.store.setProfile({ nickname: '本机昵称', avatar: '' })
    m = L.freshModules({ config: { cloud: true } })
    await m.store.pull()
    await tick()
    assert.equal(m.store.getState().profile.nickname, '云端昵称')
  })
})

describe('reconcile / clearRecent / 评论点赞 force', () => {
  beforeEach(() => setup(wrapBackend()))

  test('reconcile 用服务端状态校正本机，不入队；本机有待同步操作时不动', () => {
    assert.equal(m.store.reconcile('liked', K1, true), true)
    assert.ok(m.store.isLiked(K1))
    assert.equal(m.store.getState().pendingCount, 0)
    // 互斥：服务端说在香水库里 → 本机的「不喜欢」去掉
    m.store.reconcile('disliked', K2, true)
    m.store.reconcile('owned', K2, true)
    assert.ok(m.store.isOwned(K2))
    assert.equal(m.store.isDisliked(K2), false)
    // 本机刚取消喜欢、还没同步：服务端的旧状态不能把它改回来
    m.store.setLiked(K1, false)
    assert.equal(m.store.reconcile('liked', K1, true), false)
    assert.equal(m.store.isLiked(K1), false)
  })

  test('clearRecent 清空最近浏览', () => {
    m.store.addRecent(K1)
    m.store.addRecent(K2)
    assert.equal(m.store.getState().recent.length, 2)
    m.store.clearRecent()
    assert.deepEqual(m.store.getState().recent, [])
  })

  test('setCommentLiked force：本机状态相同也入队', () => {
    m.store.setCommentLiked('c1', false, { force: true })
    assert.equal(m.store.getState().pendingCount, 1)
    assert.equal(m.store.setCommentLiked('c2', false), false, '不带 force 时状态没变不入队')
  })
})
