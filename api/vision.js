// AURA 内置识图代理：服务端持有 TokenPlus Key，前端不再暴露密钥，也绕开上游无 CORS 的限制。
// 路由：POST /api/vision （仅代理固定模型 qwen/qwen4-35b-a3b，防止被换成高价模型）
const UPSTREAM = 'https://api.tokenplus.cn/v1/chat/completions'
const DEFAULT_MODEL = 'qwen/qwen4-35b-a3b'

export async function GET() {
  return Response.json({ ok: true, service: 'aura-vision-proxy', model: DEFAULT_MODEL })
}

export async function POST(request) {
  const apiKey = process.env.TOKENPLUS_API_KEY
  if (!apiKey) {
    return Response.json({ error: { message: '服务端未配置 TOKENPLUS_API_KEY' } }, { status: 500 })
  }
  let body
  try {
    body = await request.json()
  } catch (e) {
    return Response.json({ error: { message: 'Invalid JSON body' } }, { status: 400 })
  }
  if (!body || !Array.isArray(body.messages) || !body.messages.length) {
    return Response.json({ error: { message: 'messages is required' } }, { status: 400 })
  }
  const payload = {
    model: process.env.TOKENPLUS_MODEL || DEFAULT_MODEL,
    messages: body.messages,
    temperature: typeof body.temperature === 'number' ? Math.max(0, Math.min(1, body.temperature)) : 0.2,
    max_tokens: Math.min(Math.max(Number(body.max_tokens) || 900, 64), 1400),
  }
  if (body.response_format && typeof body.response_format === 'object') {
    payload.response_format = body.response_format
  }
  try {
    const upstream = await fetch(UPSTREAM, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(payload),
    })
    const text = await upstream.text()
    return new Response(text, {
      status: upstream.status,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    })
  } catch (e) {
    return Response.json({ error: { message: `upstream request failed: ${e?.message || e}` } }, { status: 502 })
  }
}