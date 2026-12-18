// 配香引擎单元测试 + 回归基线（不依赖浏览器；通过 Vite SSR 加载与线上同一份代码）。
// 用法：npm test
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, entries: [] } })
const E = await server.ssrLoadModule('/src/lib/engine.js')
const N = await server.ssrLoadModule('/src/lib/notes.js')
const { ITEMS, BY_KEY } = await server.ssrLoadModule('/src/data/index.js')

let passed = 0, failed = 0
function test(name, fn) {
  try { fn(); passed++; console.log(`✅ ${name}`) } catch (e) { failed++; console.log(`❌ ${name}\n   ${String(e.message).split('\n')[0]}`) }
}
const byName = (n) => ITEMS.find((it) => it.n === n)
const mainOf = (r) => r.item.ae[0]
const commute = E.PRESETS[0].profile

// ---------------------------------------------------------------- 香料图谱
test('图谱：词表、边、每支香水都有香料向量', () => {
  const st = N.noteStats()
  assert.ok(st.notes >= 300 && st.perfumes === ITEMS.length && st.edges > 300)
  for (const it of ITEMS) assert.ok(N.noteVecOf(it).norm > 1e-3, `${it.n} 没有香料向量`)
})
test('图谱：雪松的邻居里有其他木质 / 树脂类香料', () => {
  const nb = N.noteNeighbors('雪松').map((x) => x.name)
  assert.ok(nb.length >= 3, '邻居太少')
  assert.ok(!nb.includes('雪松'))
})
test('图谱：稀有香料权重高于常见香料（麝香最常见，权重应最低一档）', () => {
  const terre = byName('大地')
  const notes = N.notesOf(terre)
  assert.ok(notes.length >= 5)
  const musky = ITEMS.find((it) => N.notesOf(it).some((x) => x.name === '麝香' && x.tier === 2) && N.notesOf(it).length >= 6)
  const list = N.notesOf(musky).filter((x) => x.tier === 2)
  const musk = list.find((x) => x.name === '麝香')
  assert.ok(list.every((x) => x.weight >= musk.weight))
})
test('相似度：自身为 1、对称、取值在 0–1', () => {
  const a = ITEMS[0], b = ITEMS[7]
  assert.ok(Math.abs(E.perfumeSimilarity(a, a) - 1) < 1e-3)
  assert.ok(Math.abs(E.perfumeSimilarity(a, b) - E.perfumeSimilarity(b, a)) < 1e-6)
  for (let i = 0; i < 200; i++) { const s = E.perfumeSimilarity(ITEMS[i], ITEMS[i + 300]); assert.ok(s >= 0 && s <= 1.0001) }
})
test('相似度：「大地」与它的系列香比与全库中位数的香更近', () => {
  const terre = byName('大地')
  const all = ITEMS.filter((x) => x !== terre).map((x) => E.perfumeSimilarity(terre, x)).sort((x, y) => x - y)
  const median = all[all.length >> 1]
  for (const n of ['大地清新版', '大地香精版']) assert.ok(E.perfumeSimilarity(terre, byName(n)) > median * 1.5, n)
})
test('回归基线：系列香基准上「香调 + 香料」优于「只看香调」', () => {
  const r = JSON.parse(execFileSync('node', ['scripts/eval_similarity.mjs', '--json'], { encoding: 'utf8' }).trim().split('\n').pop())
  assert.ok(r.pairs >= 80, `基准对数 ${r.pairs}`)
  assert.ok(r.withNotes.median <= r.accordOnly.median * 0.6, `中位排名 ${r.accordOnly.median} → ${r.withNotes.median}`)
  assert.ok(r.withNotes.hit10 >= 0.25 && r.withNotes.mrr > r.accordOnly.mrr)
  console.log(`   中位排名 ${r.accordOnly.median} → ${r.withNotes.median}，前 10 命中 ${(r.accordOnly.hit10 * 100).toFixed(1)}% → ${(r.withNotes.hit10 * 100).toFixed(1)}%`)
})

// ---------------------------------------------------------------- 配香结果
test('结果：3 支、品牌不重复、结果稳定可复现', () => {
  for (const p of E.PRESETS) {
    const a = E.matchProfile(p.profile), b = E.matchProfile(p.profile)
    assert.equal(a.catalog.length, 3)
    assert.equal(new Set(a.catalog.map((r) => r.item.b)).size, 3)
    assert.deepEqual(a.catalog.map((r) => r.item.k), b.catalog.map((r) => r.item.k))
  }
})
test('结果：已拥有和不喜欢的香不会出现在全库推荐里', () => {
  const base = E.matchProfile(commute)
  const [x, y] = base.catalog.map((r) => r.item.k)
  const res = E.matchProfile(commute, { ownedKeys: [x], dislikedKeys: [y] })
  assert.ok(!res.catalog.some((r) => r.item.k === x || r.item.k === y))
  assert.equal(res.owned[0].item.k, x)
})
test('契合度：分档边界与阈值一致，三档都可能出现', () => {
  assert.equal(E.fitOf(0.9).level, 'high'); assert.equal(E.fitOf(0.82).level, 'high')
  assert.equal(E.fitOf(0.8).level, 'mid'); assert.equal(E.fitOf(0.75).level, 'mid')
  assert.equal(E.fitOf(0.7).level, 'low')
  const seen = new Set()
  for (const p of E.PRESETS) for (const r of E.matchProfile(p.profile).catalog) seen.add(r.fit.level)
  assert.ok(seen.size >= 2, '4 组速配至少应出现两种档位')
})

// ---------------------------------------------------------------- 口味
test('口味：话语权随信号数量增长并封顶', () => {
  assert.equal(E.tasteStrength(0), 0)
  assert.ok(E.tasteStrength(1) < E.tasteStrength(3) && E.tasteStrength(3) < E.tasteStrength(10))
  assert.ok(E.tasteStrength(1000) <= E.TASTE_MAX)
  assert.ok(Math.abs(E.tasteStrength(3) - E.TASTE_MAX / 2) < 1e-9)
})
test('口味：库里放 4 支同类香后，推荐 Top20 明显向口味靠拢（穿搭定方向，口味在方向内挑）', () => {
  // 口味种子取「这套穿搭下排第 40 名」的香：方向说得通，但不靠口味进不了前排
  const { scores: s0 } = E.scoreAll(commute)
  const order = [...s0.keys()].sort((a, b) => s0[b] - s0[a])
  const seed = ITEMS[order[39]]
  const owned = ITEMS.filter((x) => x !== seed).map((x) => ({ x, s: E.perfumeSimilarity(seed, x) }))
    .sort((a, b) => b.s - a.s).slice(0, 3).map((o) => o.x.k).concat(seed.k)
  const prefs = E.buildPrefs({ ownedKeys: owned })
  const top = (pf) => {
    const { scores } = E.scoreAll(commute, pf)
    return [...scores.keys()].filter((i) => !owned.includes(ITEMS[i].k)).sort((a, b) => scores[b] - scores[a]).slice(0, 20)
  }
  const avg = (ids) => ids.reduce((s, i) => s + E.tasteSimilarity(ITEMS[i], prefs), 0) / ids.length
  const before = top(null), after = top(prefs)
  assert.ok(avg(after) > avg(before) * 1.08, `Top20 平均口味相似度 ${avg(before).toFixed(3)} → ${avg(after).toFixed(3)}`)
  // 方向没丢：换进来的香仍然贴合穿搭
  const { fits } = E.scoreAll(commute)
  assert.ok(after.every((i) => fits[i] >= 0.6), '口味把明显不搭的香带进了前 20')
  console.log(`   Top20 平均口味相似度 ${avg(before).toFixed(3)} → ${avg(after).toFixed(3)}`)
})
test('口味：与穿搭方向相反的口味不会喧宾夺主（库里全是花香，通勤穿搭仍不推浓花香）', () => {
  const owned = ITEMS.filter((it) => it.ae[0] === 'floral').slice(0, 5).map((it) => it.k)
  const res = E.matchProfile(commute, { ownedKeys: owned })
  assert.ok(res.catalog.every((r) => r.fit.level !== 'low'))
})
test('口味：只有 1 支时不会把穿搭方向带偏（前 3 支仍以穿搭契合为主）', () => {
  const { fits } = E.scoreAll(commute)
  const odd = ITEMS[[...fits.keys()].sort((a, b) => fits[a] - fits[b])[0]] // 与这套穿搭最不搭的一支
  const base = E.matchProfile(commute)
  const res = E.matchProfile(commute, { ownedKeys: [odd.k] })
  assert.ok(res.catalog.every((r) => r.fit.level !== 'low'))
  const overlap = res.catalog.filter((r) => base.catalog.some((b) => b.item.k === r.item.k)).length
  assert.ok(overlap >= 2, `与无口味时的结果只重合 ${overlap} 支`)
})
test('不喜欢：连续点掉 3 支同主香调后，该香调在 Top10 里减少（4 组速配全部成立）', () => {
  for (const p of E.PRESETS) {
    const pr = p.profile
    const base = E.matchProfile(pr)
    const acc = mainOf(base.catalog[0])
    const disliked = []
    let res = base
    for (let i = 0; i < 3; i++) {
      const hit = res.catalog.find((r) => mainOf(r) === acc) || { item: ITEMS.find((it) => it.ae[0] === acc && !disliked.includes(it.k)) }
      disliked.push(hit.item.k)
      res = E.matchProfile(pr, { dislikedKeys: disliked })
    }
    const top10 = (keys) => {
      const prefs = E.buildPrefs({ dislikedKeys: keys })
      const { scores } = E.scoreAll(pr, prefs)
      return [...scores.keys()].filter((i) => !keys.includes(ITEMS[i].k)).sort((a, b) => scores[b] - scores[a]).slice(0, 10).filter((i) => ITEMS[i].ae[0] === acc).length
    }
    assert.ok(top10(disliked) < top10([]), `${p.name}: ${top10([])} → ${top10(disliked)}`)
  }
})
test('不喜欢：惩罚精确到味道 —— 与被点掉那支香料更像的同香调香，受罚更重', () => {
  const woody = ITEMS.filter((it) => it.ae[0] === 'woody')
  const d = woody[0]
  const prefs = E.buildPrefs({ dislikedKeys: [d.k] })
  const ranked = woody.slice(1).map((x) => ({ x, note: N.noteCosine(N.noteVecOf(d), N.noteVecOf(x)), acc: E.accordSimilarity(d, x) }))
    .filter((o) => o.acc > 0.6).sort((a, b) => b.note - a.note)
  const near = ranked.slice(0, 10), far = ranked.slice(-10)
  const avg = (arr) => arr.reduce((s, o) => s + E.dislikeSimilarity(o.x, prefs), 0) / arr.length
  assert.ok(avg(near) > avg(far) + 0.05, `${avg(near).toFixed(3)} vs ${avg(far).toFixed(3)}`)
})

// ---------------------------------------------------------------- 理由 / 香水库
test('理由：包含香调与代表香料；库里有相近的香时点名并列出共有香料', () => {
  const base = E.matchProfile(commute)
  for (const r of base.catalog) assert.match(r.reason, /主打/)
  const first = base.catalog[0].item
  const twin = ITEMS.filter((x) => x !== first && x.b !== first.b).map((x) => ({ x, s: E.perfumeSimilarity(first, x) })).sort((a, b) => b.s - a.s)[0].x
  const res = E.matchProfile(commute, { ownedKeys: [twin.k] })
  const hit = res.catalog.find((r) => r.reason.includes(`「${twin.n}」`))
  assert.ok(hit, '没有任何一支点名库里的香')
  assert.match(hit.reason, /同有/)
  assert.ok(hit.taste, '应带「合你口味」标记')
})
test('香水库分析：给 4 支、排除已有和不喜欢、主香调不单一', () => {
  const owned = ITEMS.filter((it) => it.ae[0] === 'woody').slice(0, 4).map((it) => it.k)
  const ins = E.buildInsights(owned, [ITEMS[900].k])
  assert.equal(ins.next.length, 4)
  assert.ok(!ins.next.some((r) => owned.includes(r.item.k) || r.item.k === ITEMS[900].k))
  assert.ok(new Set(ins.next.map(mainOf)).size >= 2)
  for (const r of ins.next) assert.ok(r.reason.length > 8)
})
test('相似香水：6 支、不含自己、品牌不重复', () => {
  const list = E.similarPerfumes(byName('大地'), 6)
  assert.equal(list.length, 6)
  assert.ok(!list.some((x) => x.n === '大地'))
  assert.equal(new Set(list.map((x) => x.b)).size, 6)
})

await server.close()
console.log(`\n共 ${passed + failed} 项，通过 ${passed}，失败 ${failed}`)
process.exit(failed ? 1 : 0)
