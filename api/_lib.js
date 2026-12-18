// AURA 服务端公共工具：Cookie、会话、密码哈希、统一 JSON 响应
// 数据存储使用 IGA Pages Data SDK（仅在服务端调用，凭证由平台自动注入）
import { create, get, list, remove, update } from '@iga-pages/data'
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto'

export const SESSION_COOKIE = 'aura_session'
export const SESSION_DAYS = 30
const SESSION_MS = SESSION_DAYS * 24 * 60 * 60 * 1000

export function json(data, status = 200, extraHeaders = {}) {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  })
  return new Response(JSON.stringify(data), { status, headers })
}

export function fail(message, status = 400) {
  return json({ error: message }, status)
}

export function logError(scope, error) {
  try {
    console.error(`[${scope}]`, error?.toJSON ? JSON.stringify(error.toJSON()) : (error?.message || error))
  } catch (e) { /* ignore */ }
}

export function getCookie(request, name) {
  const raw = request.headers.get('cookie') || ''
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=')
    if (idx < 0) continue
    const k = part.slice(0, idx).trim()
    if (k === name) return part.slice(idx + 1).trim()
  }
  return ''
}

export function buildSessionCookie(request, token, maxAgeSec = SESSION_DAYS * 24 * 60 * 60) {
  let secure = ''
  try {
    if (new URL(request.url).protocol === 'https:') secure = '; Secure'
  } catch (e) { /* ignore */ }
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure}`
}

export function clearSessionCookie(request) {
  return buildSessionCookie(request, '', 0)
}

export function sha256(text) {
  return createHash('sha256').update(String(text)).digest('hex')
}

export function makeSalt() {
  return randomBytes(16).toString('hex')
}

export function hashPassword(password, salt) {
  return scryptSync(String(password), String(salt), 64).toString('hex')
}

export function verifyPassword(password, salt, expectedHash) {
  try {
    const got = Buffer.from(hashPassword(password, salt), 'hex')
    const exp = Buffer.from(String(expectedHash || ''), 'hex')
    if (got.length !== exp.length) return false
    return timingSafeEqual(got, exp)
  } catch (e) {
    return false
  }
}

export function toPublicUser(record) {
  if (!record) return null
  return {
    id: record.ID,
    username: record.username || '',
    nickname: record.nickname || record.username || '香友',
    createdAt: record.CreatedAt || '',
  }
}

export async function readJson(request) {
  try {
    const data = await request.json()
    return data && typeof data === 'object' ? data : null
  } catch (e) {
    return null
  }
}

export async function listAll(filter, { pageSize = 100, maxItems = 1000 } = {}) {
  const items = []
  let pageNumber = 1
  while (items.length < maxItems) {
    const res = await list({ filter, pageNumber, pageSize })
    const batch = res.Items || []
    items.push(...batch)
    if (!batch.length || items.length >= res.TotalCount) break
    pageNumber += 1
    if (pageNumber > 50) break
  }
  return items.slice(0, maxItems)
}

export async function createSession(userId) {
  const token = randomBytes(32).toString('hex')
  const { ID } = await create({
    kind: 'session',
    userId,
    tokenHash: sha256(token),
    expiresAt: Date.now() + SESSION_MS,
  })
  return { token, sessionId: ID }
}

export async function getAuth(request) {
  const token = getCookie(request, SESSION_COOKIE)
  if (!token || !/^[a-f0-9]{64}$/i.test(token)) return null
  const page = await list({
    filter: { kind: 'session', tokenHash: sha256(token) },
    pageNumber: 1,
    pageSize: 1,
  })
  const session = page.Items && page.Items[0]
  if (!session) return null
  if (Number(session.expiresAt) < Date.now()) {
    try { await remove(session.ID) } catch (e) { /* ignore */ }
    return null
  }
  const record = await get(session.userId)
  if (!record || record.kind !== 'user') return null
  return { user: toPublicUser(record), record, session }
}

export async function destroySession(request) {
  const token = getCookie(request, SESSION_COOKIE)
  if (!token || !/^[a-f0-9]{64}$/i.test(token)) return
  try {
    const page = await list({
      filter: { kind: 'session', tokenHash: sha256(token) },
      pageNumber: 1,
      pageSize: 5,
    })
    for (const s of page.Items || []) {
      await remove(s.ID)
    }
  } catch (e) { /* ignore */ }
}

export function normalizePerfumeKey(input) {
  const key = String(input || '').trim()
  if (!/^[a-zA-Z0-9_-]{2,90}$/.test(key)) return ''
  return key
}

export function cleanText(input, maxLen) {
  return String(input || '').replace(/\u0000/g, '').trim().slice(0, maxLen)
}
// ---------------------------------------------------------------- 客户端标识与限频（STB-03）
// 限频状态落在 Data 服务里少量固定记录（kind=ratelimit, name=<桶名>，entries 为 {id: [窗口起点, 次数]}），
// 每条记录只保存窗口内活跃的 id，过期条目写入时顺手清理，记录数恒定、单条远小于 1MB。
// Data 服务异常时退回到函数实例内存计数（fail-open，但仍有实例级保护）。
export function clientIp(request) {
  const h = request.headers
  // 优先使用 CDN / 网关写入的真实来源 IP，最后才用可被客户端伪造的 X-Forwarded-For 首段；
  // 即便被伪造绕过单 IP 限频，每日全局上限与熔断仍然兜底额度。
  const direct = h.get('x-real-ip') || h.get('cf-connecting-ip') || h.get('true-client-ip') || h.get('x-client-ip')
  const xff = (h.get('x-forwarded-for') || '').split(',')[0].trim()
  return (direct || xff || '').trim() || 'unknown'
}

export function clientKey(request) {
  return sha256(`aura:${clientIp(request)}`).slice(0, 24)
}

const MAX_ENTRIES = 4000
const memBuckets = new Map()
const recordIds = new Map()

async function loadBucket(name) {
  const cachedId = recordIds.get(name)
  if (cachedId) {
    const rec = await get(cachedId).catch(() => null)
    if (rec && rec.kind === 'ratelimit') return rec
    recordIds.delete(name)
  }
  const page = await list({ filter: { kind: 'ratelimit', name }, pageNumber: 1, pageSize: 1 })
  let rec = page.Items && page.Items[0]
  if (!rec) {
    const { ID } = await create({ kind: 'ratelimit', name, entries: {} })
    rec = { ID, kind: 'ratelimit', name, entries: {} }
  }
  recordIds.set(name, rec.ID)
  return rec
}

function prune(entries, windowMs, now) {
  const out = {}
  const alive = Object.entries(entries || {}).filter(([, v]) => Array.isArray(v) && now - v[0] < windowMs)
  alive.sort((a, b) => b[1][0] - a[1][0])
  for (const [k, v] of alive.slice(0, MAX_ENTRIES)) out[k] = v
  return out
}

/**
 * 检查并（可选）计一次。返回 { ok, count, limit, retryAfter(秒) }
 * consume=false 时只检查不计数（例如登录失败次数：先检查，失败后再 recordHit）
 */
export async function rateLimit(name, id, { limit, windowMs, consume = true }) {
  const now = Date.now()
  let rec = null
  let entries
  try {
    rec = await loadBucket(name)
    entries = prune(rec.entries, windowMs, now)
  } catch (e) {
    logError(`ratelimit.${name}`, e)
    entries = prune(memBuckets.get(name), windowMs, now)
  }
  const cur = entries[id] || [now, 0]
  const retryAfter = Math.max(1, Math.ceil((cur[0] + windowMs - now) / 1000))
  if (cur[1] >= limit) return { ok: false, count: cur[1], limit, retryAfter }
  if (consume) {
    entries[id] = [cur[0], cur[1] + 1]
    memBuckets.set(name, entries)
    if (rec) {
      try { await update(rec.ID, { entries }) } catch (e) { logError(`ratelimit.${name}.update`, e) }
    }
  }
  return { ok: true, count: cur[1] + (consume ? 1 : 0), limit, retryAfter }
}

export async function recordHit(name, id, { windowMs }) {
  return rateLimit(name, id, { limit: Number.MAX_SAFE_INTEGER, windowMs, consume: true })
}

export async function clearHits(name, id, { windowMs }) {
  try {
    const rec = await loadBucket(name)
    const entries = prune(rec.entries, windowMs, Date.now())
    if (!entries[id]) return
    delete entries[id]
    await update(rec.ID, { entries })
  } catch (e) { /* ignore */ }
}

// 全局计数 / 熔断状态（单条记录，字段平铺）
export async function readGlobal(name) {
  try {
    return await loadBucket(name)
  } catch (e) {
    logError(`global.${name}`, e)
    return null
  }
}

export async function writeGlobal(rec, patch) {
  if (!rec) return
  try { await update(rec.ID, patch) } catch (e) { logError(`global.${rec.name}.update`, e) }
}

export function errorJson(code, message, status, extra = {}) {
  const headers = {}
  if (extra.retryAfter) headers['Retry-After'] = String(extra.retryAfter)
  return json({ error: { code, message, ...extra } }, status, headers)
}
