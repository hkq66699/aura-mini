// 香料图谱：把 1,000 支香水的前 / 中 / 后调香料建成一张「香料—香料」共现图，
// 并给每支香水算出一个香料向量，供配香引擎做更细的相似度、口味画像与推荐理由。
//
// 三层结构：香料（392 种）→ 香调（21 种，见 engine.js）→ 香水（1,000 支）
//   · 香料权重 = 层级权重 × 稀有度（IDF）：后调留香最久、最能代表「这支香闻起来像什么」，权重最高；
//     「麝香」这类几乎每支都有的香料区分度低，权重自动变小。
//   · 香料之间的边 = 共现的正点互信息（PPMI）：经常一起出现的香料（如雪松—香根草）互为邻居。
//   · 香水向量 = 自身香料 + 邻居香料的少量扩散：两支香水没有完全相同的香料、但用了相邻香料时，也能算出相似。
import raw from '../data/generated/notes.json'
import { ITEMS, INDEX_OF } from '../data/index.js'

export const NOTE_VOCAB = raw.vocab
const N_NOTES = NOTE_VOCAB.length
const N_ITEMS = raw.items.length

// 前 / 中 / 后调权重；没有分层信息（只有一组香料）的香水统一按 1.0
export const TIER_WEIGHTS = [0.6, 1.0, 1.15]
const NEIGHBOR_K = 6 // 每种香料保留的邻居数
const SPREAD = 0.35 // 向邻居扩散的强度
const MIN_DF = 4 // 出现太少的香料不参与建边（共现统计不可靠）

// ---------------------------------------------------------------- 文档频率 / IDF
const DF = new Uint16Array(N_NOTES)
for (const row of raw.items) {
  const seen = new Set()
  for (const tier of row) for (const id of tier) seen.add(id)
  for (const id of seen) DF[id]++
}
const IDF = new Float32Array(N_NOTES)
for (let i = 0; i < N_NOTES; i++) IDF[i] = Math.log(1 + N_ITEMS / (DF[i] || 1))

// ---------------------------------------------------------------- 每支香水的原始香料权重
function rawWeights(row) {
  const untiered = !row[0].length && !row[2].length
  const w = new Map()
  row.forEach((tier, t) => {
    const tw = untiered ? 1.0 : TIER_WEIGHTS[t]
    for (const id of tier) w.set(id, Math.max(w.get(id) || 0, tw * IDF[id]))
  })
  return w
}
const RAW = raw.items.map(rawWeights)

// ---------------------------------------------------------------- 香料共现图（PPMI）
const NEIGHBORS = (() => {
  const co = new Map() // a * N + b → 共现次数（a < b）
  for (const row of raw.items) {
    const ids = [...new Set(row.flat())].filter((id) => DF[id] >= MIN_DF).sort((a, b) => a - b)
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const key = ids[i] * N_NOTES + ids[j]
        co.set(key, (co.get(key) || 0) + 1)
      }
    }
  }
  const lists = Array.from({ length: N_NOTES }, () => [])
  for (const [key, c] of co) {
    if (c < 3) continue
    const a = Math.floor(key / N_NOTES), b = key % N_NOTES
    const ppmi = Math.log((c * N_ITEMS) / (DF[a] * DF[b]))
    if (ppmi <= 0) continue
    lists[a].push({ id: b, w: ppmi, c })
    lists[b].push({ id: a, w: ppmi, c })
  }
  return lists.map((list) => {
    list.sort((x, y) => y.w - x.w)
    const top = list.slice(0, NEIGHBOR_K)
    const max = top.length ? top[0].w : 1
    return top.map((n) => ({ id: n.id, w: n.w / max, c: n.c }))
  })
})()

// ---------------------------------------------------------------- 香水的香料向量（含邻居扩散）
const VECS = RAW.map((w) => {
  const v = new Float32Array(N_NOTES)
  for (const [id, x] of w) {
    v[id] += x
    for (const nb of NEIGHBORS[id]) v[nb.id] += SPREAD * nb.w * x
  }
  let n2 = 0
  for (let i = 0; i < N_NOTES; i++) n2 += v[i] * v[i]
  return { v, norm: Math.sqrt(n2) + 1e-6 }
})

const EMPTY = { v: new Float32Array(N_NOTES), norm: 1e-6 }

export function noteVecOf(item) {
  const idx = INDEX_OF.get(item?.k)
  return idx === undefined ? EMPTY : VECS[idx]
}

export function noteCosine(a, b) {
  if (a.norm < 1e-5 || b.norm < 1e-5) return 0
  let dot = 0
  const av = a.v, bv = b.v
  for (let i = 0; i < N_NOTES; i++) if (av[i] && bv[i]) dot += av[i] * bv[i]
  return dot / (a.norm * b.norm)
}

// 把若干支香水（可带权重）合成一个口味向量
export function aggregateNotes(entries) {
  const v = new Float32Array(N_NOTES)
  let count = 0
  for (const { item, weight = 1 } of entries) {
    const c = noteVecOf(item)
    if (c === EMPTY) continue
    count++
    for (let i = 0; i < N_NOTES; i++) if (c.v[i]) v[i] += (weight * c.v[i]) / c.norm
  }
  let n2 = 0
  for (let i = 0; i < N_NOTES; i++) n2 += v[i] * v[i]
  return { v, norm: Math.sqrt(n2) + 1e-6, count }
}

// ---------------------------------------------------------------- 给界面 / 理由用的查询
// 一支香水的全部香料：[{ name, tier(0 前 /1 中 /2 后), weight }]，按代表性从高到低
export function notesOf(item) {
  const idx = INDEX_OF.get(item?.k)
  if (idx === undefined) return []
  const out = []
  const seen = new Set()
  const row = raw.items[idx]
  for (let t = row.length - 1; t >= 0; t--) {
    for (const id of row[t]) {
      if (seen.has(id)) continue
      seen.add(id)
      out.push({ id, name: NOTE_VOCAB[id], tier: t, weight: RAW[idx].get(id) || 0 })
    }
  }
  return out.sort((a, b) => b.weight - a.weight)
}

// 最能代表这支香的几种香料：优先中后调；太冷僻（全库不足 3 支）的名字用户不认识，放到最后
export function signatureNotes(item, n = 2) {
  const list = notesOf(item)
  const known = list.filter((x) => DF[x.id] >= 3 && x.tier >= 1)
  const rest = list.filter((x) => !(DF[x.id] >= 3 && x.tier >= 1))
  return [...known, ...rest].slice(0, n).map((x) => x.name)
}

// 两支香水共有的香料（按代表性排序）
export function sharedNotes(a, b, n = 3) {
  const mine = new Map(notesOf(a).map((x) => [x.id, x]))
  const out = []
  for (const x of notesOf(b)) {
    const m = mine.get(x.id)
    if (m) out.push({ name: x.name, w: m.weight + x.weight })
  }
  return out.sort((x, y) => y.w - x.w).slice(0, n).map((x) => x.name)
}

// 图谱查询：某种香料的相邻香料与代表香水（供后续「香料图谱」页面使用）
export function noteNeighbors(name) {
  const id = NOTE_VOCAB.indexOf(name)
  if (id < 0) return []
  return NEIGHBORS[id].map((n) => ({ name: NOTE_VOCAB[n.id], strength: n.w, together: n.c }))
}

export function perfumesWithNote(name, limit = 12) {
  const id = NOTE_VOCAB.indexOf(name)
  if (id < 0) return []
  const out = []
  for (let i = 0; i < N_ITEMS; i++) {
    const w = RAW[i].get(id)
    if (w) out.push({ item: ITEMS[i], w })
  }
  return out.sort((a, b) => b.w - a.w || (b.item.rc || 0) - (a.item.rc || 0)).slice(0, limit).map((x) => x.item)
}

export function noteStats() {
  return { notes: N_NOTES, perfumes: N_ITEMS, edges: NEIGHBORS.reduce((s, l) => s + l.length, 0) / 2 }
}
