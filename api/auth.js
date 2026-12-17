// AURA 账号接口：GET /api/auth 查询当前用户；POST /api/auth 注册 / 登录 / 退出 / 改昵称
// 用户、会话保存在 IGA Pages Data 服务中；密码使用 scrypt 加盐哈希，绝不明文落库
import { create, get, list, update } from '@iga-pages/data'
import {
  json, fail, logError, readJson, getAuth, createSession, destroySession,
  buildSessionCookie, clearSessionCookie, makeSalt, hashPassword,
  verifyPassword, toPublicUser, cleanText, SESSION_DAYS,
} from './_lib.js'

const USERNAME_RE = /^[a-zA-Z0-9_\u4e00-\u9fa5]{3,20}$/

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
  const page = await list({ filter: { kind: 'user', username }, pageNumber: 1, pageSize: 1 })
  const record = page.Items && page.Items[0]
  if (!record || !verifyPassword(password, record.salt, record.passwordHash)) {
    return fail('用户名或密码不对', 401)
  }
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