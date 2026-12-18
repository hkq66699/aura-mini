// AURA 账号接口：GET /api/auth 查询当前用户；POST /api/auth 注册 / 登录 / 退出 / 改昵称
// 用户、会话保存在 IGA Pages Data 服务中；密码使用 scrypt 加盐哈希，绝不明文落库
import { create, get, list, update, remove } from '@iga-pages/data'
import {
  json, fail, logError, readJson, getAuth, createSession, destroySession,
  buildSessionCookie, clearSessionCookie, makeSalt, hashPassword,
  verifyPassword, toPublicUser, cleanText, SESSION_DAYS,
  clientKey, rateLimit, recordHit, clearHits, errorJson, sha256,
} from './_lib.js'

const USERNAME_RE = /^[a-zA-Z0-9_\u4e00-\u9fa5]{3,20}$/

// 登录 / 注册限频（STB-03）
const LOGIN_WINDOW = 15 * 60 * 1000
const LOGIN_FAIL_PER_ACCOUNT = 6   // 同一 IP + 用户名 15 分钟内最多失败 6 次
const LOGIN_FAIL_PER_IP = 30       // 同一 IP 15 分钟内最多失败 30 次（防撞库）
const REGISTER_WINDOW = 60 * 60 * 1000
const REGISTER_PER_IP = 8          // 同一 IP 每小时最多注册 8 个账号

function tooMany(retryAfter) {
  const mins = Math.max(1, Math.ceil(retryAfter / 60))
  return errorJson('rate_limited', `尝试次数太多了，请 ${mins} 分钟后再试`, 429, { retryAfter })
}

export async function GET(request) {
  try {
    const auth = await getAuth(request)
    return json({ user: auth ? auth.user : null })
  } catch (e) {
    logError('auth.get', e)
    return fail('账号服务暂时不可用，请稍后再试', 500)
  }
}

export async function POST(request) {
  const body = await readJson(request)
  if (!body) return fail('请求格式不正确')
  const action = String(body.action || '')

  try {
    if (action === 'register') return await handleRegister(request, body)
    if (action === 'login') return await handleLogin(request, body)
    if (action === 'logout') {
      await destroySession(request)
      return json({ user: null }, 200, { 'Set-Cookie': clearSessionCookie(request) })
    }
    if (action === 'updateProfile') return await handleUpdateProfile(request, body)
    return fail('未知操作')
  } catch (e) {
    logError(`auth.${action}`, e)
    return fail('账号服务暂时不可用，请稍后再试', 500)
  }
}

async function handleRegister(request, body) {
  const username = String(body.username || '').trim()
  const password = String(body.password || '')
  const nickname = cleanText(body.nickname, 16) || username
  if (!USERNAME_RE.test(username)) {
    return fail('用户名需为 3-20 位中英文、数字或下划线')
  }
  if (password.length < 6 || password.length > 64) {
    return fail('密码长度需为 6-64 位')
  }
  if (!nickname) return fail('昵称不能为空')

  const ipKey = clientKey(request)
  const quota = await rateLimit('register_ip', ipKey, { limit: REGISTER_PER_IP, windowMs: REGISTER_WINDOW, consume: false })
  if (!quota.ok) return tooMany(quota.retryAfter)

  const existed = await list({ filter: { kind: 'user', username }, pageNumber: 1, pageSize: 1 })
  if (existed.TotalCount > 0) return fail('这个用户名已被注册了', 409)

  const salt = makeSalt()
  const passwordHash = hashPassword(password, salt)
  const { ID } = await create({
    kind: 'user',
    username,
    nickname,
    salt,
    passwordHash,
  })
  await recordHit('register_ip', ipKey, { windowMs: REGISTER_WINDOW })
  // 并发同名注册兜底（STB-06）：Data 服务没有唯一索引，创建后复查，只保留最早创建的那条
  try {
    const dup = await list({ filter: { kind: 'user', username }, pageNumber: 1, pageSize: 10 })
    const items = dup.Items || []
    if (items.length > 1) {
      items.sort((a, b) => String(a.CreatedAt || '').localeCompare(String(b.CreatedAt || '')) || String(a.ID).localeCompare(String(b.ID)))
      if (items[0].ID !== ID) {
        await remove(ID)
        return fail('这个用户名已被注册了', 409)
      }
    }
  } catch (e) { logError('auth.register.dupcheck', e) }
  const record = await get(ID)
  const { token } = await createSession(ID)
  return json(
    { user: toPublicUser(record) },
    201,
    { 'Set-Cookie': buildSessionCookie(request, token, SESSION_DAYS * 24 * 60 * 60) },
  )
}

async function handleLogin(request, body) {
  const username = String(body.username || '').trim()
  const password = String(body.password || '')
  if (!username || !password) return fail('请输入用户名和密码', 400)
  const ipKey = clientKey(request)
  const acctKey = `${ipKey}:${sha256(username.toLowerCase()).slice(0, 16)}`
  const [ipQuota, acctQuota] = await Promise.all([
    rateLimit('login_fail_ip', ipKey, { limit: LOGIN_FAIL_PER_IP, windowMs: LOGIN_WINDOW, consume: false }),
    rateLimit('login_fail_acct', acctKey, { limit: LOGIN_FAIL_PER_ACCOUNT, windowMs: LOGIN_WINDOW, consume: false }),
  ])
  if (!ipQuota.ok) return tooMany(ipQuota.retryAfter)
  if (!acctQuota.ok) return tooMany(acctQuota.retryAfter)
  const page = await list({ filter: { kind: 'user', username }, pageNumber: 1, pageSize: 1 })
  const record = page.Items && page.Items[0]
  if (!record || !verifyPassword(password, record.salt, record.passwordHash)) {
    await Promise.all([
      recordHit('login_fail_ip', ipKey, { windowMs: LOGIN_WINDOW }),
      recordHit('login_fail_acct', acctKey, { windowMs: LOGIN_WINDOW }),
    ])
    const left = LOGIN_FAIL_PER_ACCOUNT - acctQuota.count - 1
    return fail(left > 0 && left <= 3 ? `用户名或密码不对，还可以再试 ${left} 次` : '用户名或密码不对', 401)
  }
  await clearHits('login_fail_acct', acctKey, { windowMs: LOGIN_WINDOW })
  const { token } = await createSession(record.ID)
  return json(
    { user: toPublicUser(record) },
    200,
    { 'Set-Cookie': buildSessionCookie(request, token, SESSION_DAYS * 24 * 60 * 60) },
  )
}

async function handleUpdateProfile(request, body) {
  const auth = await getAuth(request)
  if (!auth) return fail('请先登录', 401)
  const nickname = cleanText(body.nickname, 16)
  if (!nickname) return fail('昵称需为 1-16 个字')
  await update(auth.record.ID, { nickname })
  return json({ user: { ...auth.user, nickname } })
}