// 离线校准「契合度」分档阈值 + 推荐算法回归检查（REC-01 / REC-02 / REC-03）。
// 用法：node scripts/calibrate_fit.mjs
// 通过 Vite SSR 加载前端引擎，与线上完全同一份代码。
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, entries: [] } })
const E = await server.ssrLoadModule('/src/lib/engine.js')
const { ITEMS } = await server.ssrLoadModule('/src/data/index.js')

let seed = 7
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
const pick = (arr) => arr[Math.floor(rnd() * arr.length)]
const pickN = (arr, n) => [...new Set(Array.from({ length: n }, () => pick(arr)))]

function randomProfile() {
  return {
    style: { primary: pick(E.STYLES), secondary: rnd() < 0.5 ? [pick(E.STYLES)] : [] },
    colors: { palette: pick(E.PALETTES), tone: pick(E.TONES) },
    season: pick(E.SEASONS),
    occasions: pickN(E.OCCASIONS, 1 + Math.floor(rnd() * 2)),
    formality: 1 + Math.floor(rnd() * 5),
    materials: rnd() < 0.6 ? pickN(E.MATERIALS, 1 + Math.floor(rnd() * 2)) : [],
    mood_keywords: rnd() < 0.6 ? pickN(E.MOODS, 1 + Math.floor(rnd() * 2)) : [],
  }
}

const q = (arr, p) => arr[Math.min(arr.length - 1, Math.floor(arr.length * p))]
const profiles = [...E.PRESETS.map((p) => p.profile), ...Array.from({ length: 2000 }, randomProfile)]
const top1 = [], top3 = [], all = []
const levels = { high: 0, mid: 0, low: 0 }
for (const pr of profiles) {
  const { fits } = E.scoreAll(pr)
  const sorted = [...fits].sort((a, b) => b - a)
  top1.push(sorted[0]); top3.push(sorted[2])
  for (let i = 0; i < fits.length; i += 37) all.push(fits[i])
  const res = E.matchProfile(pr)
  for (const r of res.catalog) levels[r.fit.level]++
}
for (const a of [top1, top3, all]) a.sort((x, y) => x - y)
const fmt = (a) => [0.1, 0.25, 0.5, 0.75, 0.9].map((p) => q(a, p).toFixed(3)).join(' / ')
console.log('分位 p10/p25/p50/p75/p90')
console.log('  全库随机香水 acc :', fmt(all))
console.log('  每组第 1 名 acc  :', fmt(top1))
console.log('  每组第 3 名 acc  :', fmt(top3))
console.log('当前阈值', E.FIT_LEVELS.map((l) => `${l.label}≥${l.min}`).join('，'), '→ 结果页档位分布', levels)

// 回归：用户在结果里连续点掉 3 支同主香调的香 → 同调香在结果与 Top10 中明显下降
for (const preset of E.PRESETS) {
  const pr = preset.profile
  const base = E.matchProfile(pr)
  const mainAcc = base.catalog[0].item.ae[0]
  const disliked = []
  let res = base
  for (let round = 0; round < 3; round++) {
    const hit = res.catalog.find((r) => r.item.ae[0] === mainAcc)
      || ITEMS.find((it) => it.ae[0] === mainAcc && !disliked.includes(it.k) && { item: it })
    const key = hit.item ? hit.item.k : hit.k
    disliked.push(key)
    res = E.matchProfile(pr, { dislikedKeys: disliked })
  }
  const top10 = (keys) => {
    const prefs = E.buildPrefs({ dislikedKeys: keys })
    const { scores } = E.scoreAll(pr, prefs)
    return [...scores.keys()].filter((i) => !prefs.dislikedSet.has(ITEMS[i].k))
      .sort((a, b) => scores[b] - scores[a]).slice(0, 10).filter((i) => ITEMS[i].ae[0] === mainAcc).length
  }
  const share = (r) => r.catalog.filter((x) => x.item.ae[0] === mainAcc).length
  console.log(`\n不喜欢回归「${preset.name}」主香调=${mainAcc}：结果同调 ${share(base)}/3 → ${share(res)}/3；Top10 同调 ${top10([])} → ${top10(disliked)}`)
  console.log('  前:', base.catalog.map((r) => `${r.item.n}(${r.item.ae[0]}·${r.fit.label})`).join('、'))
  console.log('  后:', res.catalog.map((r) => `${r.item.n}(${r.item.ae[0]}·${r.fit.label})`).join('、'))
}

// 回归：香水库「适合再试」多样性
const woodyOwned = ITEMS.filter((it) => it.ae[0] === 'woody').slice(0, 4).map((it) => it.k)
const ins = E.buildInsights(woodyOwned)
console.log('\n适合再试（4 支木调香水库）:', ins.next.map((r) => `${r.item.n}(${r.item.ae.slice(0, 3).join('/')})`).join('、'))
const mainAccords = ins.next.map((r) => r.item.ae[0])
console.log('  主香调分布:', mainAccords.join(','), ' 新香调覆盖:', ins.next.filter((r) => r.item.ae.slice(0, 3).some((a) => !new Set(ITEMS.filter((i) => woodyOwned.includes(i.k)).flatMap((i) => i.ae.slice(0, 3))).has(a))).length, '/', ins.next.length)
await server.close()
