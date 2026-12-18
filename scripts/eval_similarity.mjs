// 离线评估「香料层」对相似度的提升。
// 基准：同品牌、名字互为前缀的「系列香」（如 本体 / 淡香精 / 极致版）通常共享主干香料，应当彼此相近。
// 指标：对每一对系列香，看 B 在 A 的全库相似度排名（越靠前越好），比较「只看香调」与「香调 + 香料」。
// 用法：node scripts/eval_similarity.mjs   （--json 输出机器可读结果，供 test_engine.mjs 做回归）
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, entries: [] } })
const E = await server.ssrLoadModule('/src/lib/engine.js')
const { ITEMS } = await server.ssrLoadModule('/src/data/index.js')

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, ' ').trim()
const pairs = []
const byBrand = new Map()
for (const it of ITEMS) {
  const b = it.be || it.b
  if (!byBrand.has(b)) byBrand.set(b, [])
  byBrand.get(b).push(it)
}
for (const list of byBrand.values()) {
  for (const a of list) {
    for (const b of list) {
      if (a === b) continue
      const ea = norm(a.e), eb = norm(b.e)
      if (ea.length >= 5 && eb.length > ea.length && eb.startsWith(ea + ' ')) pairs.push([a, b])
    }
  }
}

function rankOf(a, b, simFn) {
  const target = simFn(a, b)
  let rank = 1
  for (const o of ITEMS) if (o !== a && o !== b && simFn(a, o) > target) rank++
  return rank
}

function evaluate(simFn) {
  const ranks = []
  for (const [a, b] of pairs) { ranks.push(rankOf(a, b, simFn)); ranks.push(rankOf(b, a, simFn)) }
  ranks.sort((x, y) => x - y)
  const hit = (k) => ranks.filter((r) => r <= k).length / ranks.length
  return {
    n: ranks.length,
    median: ranks[Math.floor(ranks.length / 2)],
    mrr: ranks.reduce((s, r) => s + 1 / r, 0) / ranks.length,
    hit10: hit(10), hit30: hit(30),
  }
}

const result = { pairs: pairs.length, accordOnly: evaluate(E.accordSimilarity), withNotes: evaluate(E.perfumeSimilarity) }
if (process.argv.includes('--json')) console.log(JSON.stringify(result))
else {
  const row = (name, r) => `${name}  中位排名 ${String(r.median).padStart(3)}  MRR ${r.mrr.toFixed(3)}  前10命中 ${(r.hit10 * 100).toFixed(1)}%  前30命中 ${(r.hit30 * 100).toFixed(1)}%`
  console.log(`系列香基准：${pairs.length} 对（双向共 ${result.accordOnly.n} 次查询，候选 ${ITEMS.length - 1} 支）`)
  console.log(row('只看香调      ', result.accordOnly))
  console.log(row('香调 + 香料   ', result.withNotes))
  console.log('示例：', pairs.slice(0, 5).map(([a, b]) => `${a.n} ↔ ${b.n}`).join('；'))
}
await server.close()
