// AURA 内置识图代理：服务端持有 TokenPlus Key，前端不暴露密钥，也绕开上游无 CORS 的限制。
// 路由：POST /api/vision
// 护栏（STB-03）：
//   1. 请求体大小上限 + 消息结构校验 + 模型白名单（只代理固定模型，防止被换成高价模型）
//   2. 限频：游客按 IP、登录用户按账号，分别设每小时上限；另有每分钟突发上限
//   3. 每日全局调用上限；上游返回欠费 / 鉴权失败 / 限流时触发熔断，期间直接降级
//   4. 上游 fetch 45 秒超时
// 所有拒绝都返回结构化错误 { error: { code, message, retryAfter? } }，前端据此切到手动标签。
import {
  getAuth, clientKey, rateLimit, readGlobal, writeGlobal, errorJson, logError,
} from './_lib.js'

const UPSTREAM = process.env.TOKENPLUS_API_URL || 'https://api.tokenplus.cn/v1/chat/completions'
const DEFAULT_MODEL = 'qwen/qwen4-35b-a3b'
const ALLOWED_MODELS = [DEFAULT_MODEL]
const UPSTREAM_TIMEOUT_MS = Number(process.env.VISION_UPSTREAM_TIMEOUT_MS) || 45000
const MAX_BODY_BYTES = 1200 * 1024 // 前端压缩到 768px JPEG，base64 后通常 < 300KB
const MAX_TEXT_CHARS = 12000

const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d)
const LIMITS = {
  guestPerHour: num(process.env.VISION_GUEST_HOURLY, 10),
  userPerHour: num(process.env.VISION_USER_HOURLY, 30),
  perMinute: num(process.env.VISION_BURST_PER_MINUTE, 4),
  dailyTotal: num(process.env.VISION_DAILY_LIMIT, 800),
}
const HOUR = 3600 * 1000
const MINUTE = 60 * 1000

function dayKey(now = Date.now()) {
  // 按北京时间切日
  return new Date(now + 8 * HOUR).toISOString().slice(0, 10)
}

export async function GET() {
  return Response.json({ ok: true, service: 'aura-vision-proxy' })
}

function validate(body) {
  if (!body || typeof body !== 'object') return '请求格式不正确'
  if (body.model && !ALLOWED_MODELS.includes(String(body.model))) return 'model_not_allowed'
  const messages = body.messages
  if (!Array.isArray(messages) || !messages.length || messages.length > 4) return '消息格式不正确'
  let images = 0
  let textChars = 0
  for (const m of messages) {
    if (!m || !['system', 'user'].includes(m.role)) return '消息角色不受支持'
    const parts = typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content
    if (!Array.isArray(parts)) return '消息内容格式不正确'
    for (const p of parts) {
      if (p?.type === 'text') textChars += String(p.text || '').length
      else if (p?.type === 'image_url') {
        images++
        const url = String(p.image_url?.url || '')
        if (!/^data:image\/(jpeg|jpg|png|webp);base64,/i.test(url)) return '只支持上传 JPG / PNG / WebP 图片'
      } else return '消息内容格式不正确'
    }
  }
  if (images !== 1) return '每次只能识别 1 张图片'
  if (textChars > MAX_TEXT_CHARS) return '提示词过长'
  return ''
}

export async function POST(request) {
  const apiKey = process.env.TOKENPLUS_API_KEY
  if (!apiKey) {
    return errorJson('not_configured', '识图服务暂未开放，先用手动标签配香吧', 503)
  }

  // 1) 体积与格式
  const declared = Number(request.headers.get('content-length') || 0)
  if (declared > MAX_BODY_BYTES) return errorJson('payload_too_large', '图片太大了，请换一张小一点的', 413)
  let raw
  try {
    raw = await request.text()
  } catch (e) {
    return errorJson('bad_request', '请求读取失败', 400)
  }
  if (Buffer.byteLength(raw) > MAX_BODY_BYTES) return errorJson('payload_too_large', '图片太大了，请换一张小一点的', 413)
  let body
  try { body = JSON.parse(raw) } catch (e) { return errorJson('bad_request', '请求格式不正确', 400) }
  const invalid = validate(body)
  if (invalid === 'model_not_allowed') return errorJson('model_not_allowed', '不支持的模型', 400)
  if (invalid) return errorJson('bad_request', invalid, 400)

  // 2) 熔断与每日预算
  const now = Date.now()
  const global = await readGlobal('vision_global')
  if (global && Number(global.trippedUntil) > now) {
    const retryAfter = Math.ceil((Number(global.trippedUntil) - now) / 1000)
    return errorJson('circuit_open', '识图服务暂时繁忙，已为你切到手动标签', 503, { retryAfter })
  }
  const today = dayKey(now)
  const usedToday = global && global.day === today ? Number(global.count) || 0 : 0
  if (usedToday >= LIMITS.dailyTotal) {
    return errorJson('daily_limit', '今天的 AI 识图名额已用完，明天再来；现在可以先用手动标签配香', 429, { retryAfter: 3600 })
  }

  // 3) 限频：登录用户按账号，游客按 IP；外加每分钟突发上限
  let auth = null
  try { auth = await getAuth(request) } catch (e) { /* 账号服务异常时按游客处理 */ }
  const who = auth ? `u:${auth.user.id}` : `ip:${clientKey(request)}`
  const burst = await rateLimit('vision_minute', who, { limit: LIMITS.perMinute, windowMs: MINUTE })
  if (!burst.ok) {
    return errorJson('rate_limited', `识图太频繁了，${burst.retryAfter} 秒后再试，先用手动标签配香吧`, 429, { retryAfter: burst.retryAfter })
  }
  const hourly = await rateLimit('vision_hour', who, {
    limit: auth ? LIMITS.userPerHour : LIMITS.guestPerHour,
    windowMs: HOUR,
  })
  if (!hourly.ok) {
    const mins = Math.max(1, Math.ceil(hourly.retryAfter / 60))
    const tip = auth ? '' : '登录后每小时可用次数更多；'
    return errorJson('rate_limited', `这一小时识图次数用完了，${mins} 分钟后再试；${tip}现在可以先用手动标签配香`, 429, { retryAfter: hourly.retryAfter })
  }
  await writeGlobal(global, { day: today, count: usedToday + 1 })

  // 4) 调用上游（45 秒超时）
  const payload = {
    model: process.env.TOKENPLUS_MODEL || DEFAULT_MODEL,
    messages: body.messages,
    temperature: typeof body.temperature === 'number' ? Math.max(0, Math.min(1, body.temperature)) : 0.2,
    max_tokens: Math.min(Math.max(Number(body.max_tokens) || 900, 64), 1400),
  }
  if (body.response_format && typeof body.response_format === 'object') {
    payload.response_format = body.response_format
  }
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), UPSTREAM_TIMEOUT_MS)
  try {
    const upstream = await fetch(UPSTREAM, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    })
    const text = await upstream.text()
    if (upstream.ok) {
      return new Response(text, { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } })
    }
    logError('vision.upstream', `status=${upstream.status} ${text.slice(0, 300)}`)
    if ([401, 402, 403].includes(upstream.status)) {
      // 欠费 / Key 失效：熔断 30 分钟，避免持续打上游
      const g = await readGlobal('vision_global')
      await writeGlobal(g, { trippedUntil: Date.now() + 30 * MINUTE, trippedReason: `upstream_${upstream.status}` })
      return errorJson('circuit_open', '识图服务暂时不可用，已为你切到手动标签', 503, { retryAfter: 1800 })
    }
    if (upstream.status === 429) {
      const g = await readGlobal('vision_global')
      await writeGlobal(g, { trippedUntil: Date.now() + 2 * MINUTE, trippedReason: 'upstream_429' })
      return errorJson('upstream_busy', '识图服务排队中，稍后再试；现在可以先用手动标签配香', 503, { retryAfter: 120 })
    }
    return errorJson('upstream_error', '识图服务返回异常，已为你切到手动标签', 502)
  } catch (e) {
    if (ctrl.signal.aborted) {
      return errorJson('upstream_timeout', '识图服务响应太慢，已为你切到手动标签', 504)
    }
    logError('vision.fetch', e)
    return errorJson('upstream_error', '识图服务连接失败，已为你切到手动标签', 502)
  } finally {
    clearTimeout(timer)
  }
}
