// Vite 插件：本地把 /api/* 路由到 api/ 下的云函数（Web Request/Response 规范），
// 并提供可控的「上游识图模型」替身 /__mock/upstream，用于验证超时、限频、熔断与降级。
import path from 'node:path'
import fs from 'node:fs'

export const mockState = globalThis.__AURA_MOCK_STATE__ || (globalThis.__AURA_MOCK_STATE__ = {
  visionMode: 'ok', // ok | slow | 402 | 500
  apiDelayMs: 0,
  apiFail: '', // 设置为路径前缀时该前缀的接口直接 503
})

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => resolve(Buffer.concat(chunks)))
  })
}

const VISION_JSON = {
  valid: true, confidence: 0.86, outfit_summary: '黑色西装外套配白衬衫，干净利落的通勤穿搭',
  season: '四季皆宜', temperature_feel: '适中', formality: 3, formality_label: '通勤 / 约会',
  style: { primary: '极简通勤', secondary: ['商务休闲'] },
  colors: { palette: '黑白灰', tone: '冷', items: ['黑', '白'] },
  materials: ['西装面料'], occasions: ['通勤'], mood_keywords: ['利落', '清冷'], uncertain_fields: [],
}

export default function mockApi({ root }) {
  return {
    name: 'aura-mock-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url, 'http://localhost')
        if (url.pathname === '/__mock/control') {
          const body = await readBody(req)
          if (body.length) Object.assign(mockState, JSON.parse(body.toString()))
          res.setHeader('Content-Type', 'application/json')
          const data = await server.ssrLoadModule(path.join(root, 'scripts/dev-api/mock-data.js'))
          res.end(JSON.stringify({ ...mockState, rows: url.searchParams.has('dump') ? data.__dump() : undefined }))
          return
        }
        if (url.pathname === '/__mock/upstream') {
          await readBody(req)
          const mode = mockState.visionMode
          if (mode === 'slow') await new Promise((r) => setTimeout(r, 60000))
          if (mode === '402') { res.statusCode = 402; res.end('{"error":{"message":"insufficient balance"}}'); return }
          if (mode === '500') { res.statusCode = 500; res.end('{"error":{"message":"boom"}}'); return }
          await new Promise((r) => setTimeout(r, 1200))
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(VISION_JSON) } }] }))
          return
        }
        if (!url.pathname.startsWith('/api/')) return next()
        const rel = url.pathname.replace(/^\/api\//, '').replace(/\/$/, '')
        const file = path.join(root, 'api', `${rel}.js`)
        if (!fs.existsSync(file) || rel.startsWith('_')) { res.statusCode = 404; res.end('{"error":"not found"}'); return }
        if (mockState.apiDelayMs) await new Promise((r) => setTimeout(r, mockState.apiDelayMs))
        if (mockState.apiFail && url.pathname.startsWith(mockState.apiFail)) {
          res.statusCode = 503; res.setHeader('Content-Type', 'application/json'); res.end('{"error":"服务暂时繁忙"}'); return
        }
        try {
          const mod = await server.ssrLoadModule(file)
          const handler = mod[req.method]
          if (!handler) { res.statusCode = 405; res.end(); return }
          const body = ['GET', 'HEAD'].includes(req.method) ? undefined : await readBody(req)
          const headers = new Headers()
          for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v)
          const request = new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers, body })
          const response = await handler(request)
          res.statusCode = response.status
          response.headers.forEach((v, k) => res.setHeader(k, v))
          res.end(Buffer.from(await response.arrayBuffer()))
        } catch (e) {
          console.error('[mock-api]', e)
          res.statusCode = 500
          res.end(JSON.stringify({ error: String(e?.message || e) }))
        }
      })
    },
  }
}
