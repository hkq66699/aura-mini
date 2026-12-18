// 统一请求封装（STB-01）：
// - 所有请求默认 13 秒超时（AbortController），不会让按钮永久转圈；
// - GET 为幂等请求，网络错误 / 超时 / 5xx 时自动退避重试 1 次；
// - 写操作不自动重试，由调用方决定提示或进入本地同步队列；
// - 错误统一带 code（timeout | network | http）、status、retryable，方便页面给出明确提示。
export const API_TIMEOUT = 13000

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function makeError(message, extra = {}) {
  const err = new Error(message)
  Object.assign(err, extra)
  return err
}

async function once(url, init, timeoutMs, outerSignal) {
  const ctrl = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => { timedOut = true; ctrl.abort() }, timeoutMs)
  const onOuterAbort = () => ctrl.abort()
  outerSignal?.addEventListener('abort', onOuterAbort)
  let res
  try {
    res = await fetch(url, { ...init, signal: ctrl.signal })
  } catch (e) {
    if (outerSignal?.aborted) throw makeError('已取消', { code: 'aborted', retryable: false })
    if (timedOut) throw makeError('请求超时了，请检查网络后重试', { code: 'timeout', retryable: true })
    throw makeError('网络连接失败，请检查网络后重试', { code: 'network', retryable: true })
  } finally {
    clearTimeout(timer)
    outerSignal?.removeEventListener('abort', onOuterAbort)
  }
  let data = null
  try { data = await res.json() } catch (e) { /* 非 JSON 响应 */ }
  if (!res.ok) {
    const errObj = data?.error
    const message = (typeof errObj === 'string' ? errObj : errObj?.message) ||
      (res.status >= 500 ? '服务暂时繁忙，请稍后再试' : `请求失败（${res.status}）`)
    throw makeError(message, {
      code: 'http',
      status: res.status,
      reason: (typeof errObj === 'object' && errObj?.code) || data?.code || '',
      retryAfter: Number(res.headers.get('Retry-After')) || Number(errObj?.retryAfter) || 0,
      retryable: res.status >= 500 || res.status === 429 || res.status === 408,
      data,
    })
  }
  return data
}

export async function apiFetch(url, options = {}) {
  const method = (options.method || 'GET').toUpperCase()
  const init = {
    method,
    headers: { ...(options.headers || {}) },
    credentials: 'same-origin',
  }
  if (options.body !== undefined) {
    init.headers['Content-Type'] = 'application/json'
    init.body = JSON.stringify(options.body)
  }
  const timeoutMs = options.timeout || API_TIMEOUT
  const retries = options.retries ?? (method === 'GET' ? 1 : 0)
  let lastErr
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await once(url, init, timeoutMs, options.signal)
    } catch (e) {
      lastErr = e
      if (!e.retryable || e.status === 429 || attempt >= retries) break
      await sleep(600 * (attempt + 1))
    }
  }
  throw lastErr
}

export function isOfflineError(e) {
  return !!e && (e.code === 'network' || e.code === 'timeout' || (e.status >= 500) || e.status === 429)
}
