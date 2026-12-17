// 可选：纯前端直接调用视觉模型（OpenAI 兼容 /chat/completions）。
// 未配置 Key、跨域失败、超时、返回非 JSON 时统一返回 fallback，由页面引导到手动标签模式。
import { OUTFIT_SYSTEM_PROMPT } from './outfitPrompt.js'
import { normalizeVisionProfile } from './engine.js'

export function compressOutfitImage(file, max = 768) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => {
      try {
        let w = img.naturalWidth || img.width
        let h = img.naturalHeight || img.height
        const scale = Math.min(1, max / Math.max(w, h))
        w = Math.max(1, Math.round(w * scale))
        h = Math.max(1, Math.round(h * scale))
        const c = document.createElement('canvas')
        c.width = w; c.height = h
        const ctx = c.getContext('2d')
        ctx.fillStyle = '#fff'
        ctx.fillRect(0, 0, w, h)
        ctx.drawImage(img, 0, 0, w, h)
        c.toBlob((blob) => {
          URL.revokeObjectURL(url)
          if (!blob) return reject(new Error('图片处理失败'))
          const reader = new FileReader()
          reader.onload = () => resolve(String(reader.result))
          reader.onerror = () => reject(new Error('图片读取失败'))
          reader.readAsDataURL(blob)
        }, 'image/jpeg', 0.86)
      } catch (e) {
        URL.revokeObjectURL(url)
        reject(new Error('图片处理失败'))
      }
    }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('图片读取失败，请换一张')) }
    img.src = url
  })
}

function extractJson(text) {
  if (!text) return null
  let t = String(text).trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  const l = t.indexOf('{'), r = t.lastIndexOf('}')
  if (l < 0 || r <= l) return null
  try { return JSON.parse(t.slice(l, r + 1)) } catch (e) { return null }
}

function contentText(content) {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content.map((it) => (typeof it === 'string' ? it : (typeof it?.text === 'string' ? it.text : (it?.text?.value || '')))).join('')
  }
  return ''
}

export async function analyzeOutfitWithVision(file, settings, timeoutMs = 55000) {
  const rawBase = String(settings?.visionBase || '/api/vision').trim()
  const isProxy = rawBase.startsWith('/')
  if (!isProxy && !settings?.visionKey) {
    return { ok: false, fallback: true, reason: 'vision_not_configured', message: '还没配置视觉模型 Key，先用下面手动标签配香吧（可在「我的」里填 Key 启用识图）。' }
  }
  let dataUrl
  try {
    dataUrl = await compressOutfitImage(file)
  } catch (e) {
    return { ok: false, fallback: true, reason: 'bad_image', message: e.message || '图片读取失败' }
  }
  const base = rawBase.replace(/\/+$/, '')
  const url = isProxy ? base : `${base}/chat/completions`
  const model = isProxy ? 'qwen/qwen4-35b-a3b' : (settings.visionModel || 'qwen/qwen4-35b-a3b')
  const isReasoning = /thinking/i.test(model)
  const payload = {
    model,
    max_tokens: isReasoning ? 1200 : 900,
    messages: [
      { role: 'system', content: OUTFIT_SYSTEM_PROMPT },
      {
        role: 'user',
        content: [
          { type: 'text', text: '请分析这张穿搭照片，严格按系统要求只输出 JSON。' },
          { type: 'image_url', image_url: { url: dataUrl } },
        ],
      },
    ],
  }
  if (isReasoning) payload.thinking_budget = 300
  else payload.temperature = 0.2

  // 依次尝试：带 response_format → 不带 →（推理模型）不带 thinking_budget，兼容不同厂商。
  // 内置代理固定走 TokenPlus Qwen4（不支持 response_format 参数），直接不带该字段，少一次失败请求。
  const bodies = []
  if (!isProxy) bodies.push({ ...payload, response_format: { type: 'json_object' } })
  bodies.push({ ...payload })
  if (isReasoning) {
    const plain = { ...payload }
    delete plain.thinking_budget
    bodies.push(plain)
  }

  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    let resp = null
    for (const body of bodies) {
      const headers = { 'Content-Type': 'application/json' }
      if (!isProxy) headers.Authorization = `Bearer ${settings.visionKey}`
      resp = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: ctrl.signal,
      })
      if (resp.ok) break
      if (resp.status === 400 || resp.status === 422) continue
      break
    }
    if (!resp.ok) {
      if (resp.status === 401 || resp.status === 403) {
        return { ok: false, fallback: true, reason: 'auth', message: '视觉模型鉴权失败，请检查 Key 是否正确；可先用手动标签。' }
      }
      if (resp.status === 402) {
        return { ok: false, fallback: true, reason: 'http_402', message: '视觉模型账户余额不足，已切到手动标签。' }
      }
      return { ok: false, fallback: true, reason: `http_${resp.status}`, message: `视觉模型返回异常（${resp.status}），已切到手动标签。` }
    }
    const data = await resp.json()
    const raw = extractJson(contentText(data?.choices?.[0]?.message?.content))
    if (!raw) return { ok: false, fallback: true, reason: 'bad_response', message: '识图结果解析失败，已切到手动标签。' }
    const profile = normalizeVisionProfile(raw)
    if (!profile) return { ok: false, fallback: true, reason: 'bad_response', message: '识图结果解析失败，已切到手动标签。' }
    if (profile.valid === false) {
      return { ok: false, fallback: true, reason: 'invalid_image', message: `没看清穿搭：${profile.reason}。可以换一张图，或直接用手动标签。` }
    }
    return { ok: true, profile }
  } catch (e) {
    const aborted = e?.name === 'AbortError'
    return {
      ok: false,
      fallback: true,
      reason: aborted ? 'timeout' : 'network',
      message: aborted ? '识图超时了，已切到手动标签模式。' : '识图请求失败（可能是网络或浏览器跨域限制），已切到手动标签模式。',
    }
  } finally {
    clearTimeout(timer)
  }
}