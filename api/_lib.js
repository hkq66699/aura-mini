// AURA 服务端公共工具：Cookie、会话、密码哈希、统一 JSON 响应
// 数据存储使用 IGA Pages Data SDK（仅在服务端调用，凭证由平台自动注入）
import { create, get, list, remove } from '@iga-pages/data'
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