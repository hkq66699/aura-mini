// 把 src/data/perfumes.json（1,000 款完整数据，源文件不改）拆成：
//   src/data/generated/lite.json         首屏 / 香库 / 配香引擎需要的轻量字段
//   src/data/generated/detail-XX.json    详情页长文本（金字塔、简介、购买链接），按 key 哈希分 16 片，按需懒加载
// 用法：node scripts/split_data.mjs        （npm run build / dev 前会自动执行）
//      node scripts/split_data.mjs --check  （只校验生成文件是否与源数据一致）
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SRC = path.join(ROOT, 'src/data/perfumes.json')
const OUT = path.join(ROOT, 'src/data/generated')
export const SHARDS = 16

// 与 src/data/index.js 中的 shardOf 保持一致（FNV-1a 32bit）
export function shardOf(key) {
  let h = 0x811c9dc5
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h % SHARDS
}

const LITE_FIELDS = ['k', 'n', 'e', 'b', 'be', 'g', 'r', 'rc', 'y', 'ae', 'f']
const DETAIL_FIELDS = ['t', 'm', 'ba', 'i', 'p']

function build() {
  const raw = JSON.parse(fs.readFileSync(SRC, 'utf8'))
  const items = raw.items || []
  const lite = {
    generated: raw.generated,
    source: raw.source,
    total_library: raw.total_library,
    max_rc: raw.max_rc,
    max_rv: raw.max_rv,
    items: items.map((it) => {
      const o = {}
      for (const f of LITE_FIELDS) if (it[f] !== undefined && it[f] !== '') o[f] = it[f]
      // 瓶身图路径统一为 images/<key>.webp，不一致时才显式保留
      if (it.img && it.img !== `images/${it.k}.webp`) o.img = it.img
      if (!it.img) o.img = ''
      return o
    }),
  }
  const shards = Array.from({ length: SHARDS }, () => ({}))
  for (const it of items) {
    const d = {}
    for (const f of DETAIL_FIELDS) if (it[f] !== undefined && it[f] !== '') d[f] = it[f]
    shards[shardOf(it.k)][it.k] = d
  }
  // 香料索引（供配香引擎使用）：词表 + 每支香水的前/中/后调香料编号，顺序与 lite.items 对齐
  const splitNotes = (str) => String(str || '').split(/[,，、]/).map((x) => x.trim()).filter(Boolean)
  const df = new Map()
  const tiers = items.map((it) => {
    const row = [splitNotes(it.t), splitNotes(it.m), splitNotes(it.ba)]
    for (const n of new Set(row.flat())) df.set(n, (df.get(n) || 0) + 1)
    return row
  })
  const vocab = [...df.keys()].sort((a, b) => df.get(b) - df.get(a) || (a < b ? -1 : 1))
  const idOf = new Map(vocab.map((n, i) => [n, i]))
  const notes = { vocab, items: tiers.map((row) => row.map((arr) => [...new Set(arr)].map((n) => idOf.get(n)))) }
  const files = { 'lite.json': JSON.stringify(lite), 'notes.json': JSON.stringify(notes) }
  shards.forEach((s, i) => { files[`detail-${String(i).padStart(2, '0')}.json`] = JSON.stringify(s) })
  return files
}

const files = build()
const check = process.argv.includes('--check')
let stale = 0
fs.mkdirSync(OUT, { recursive: true })
for (const [name, content] of Object.entries(files)) {
  const file = path.join(OUT, name)
  const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null
  if (old === content) continue
  stale++
  if (!check) fs.writeFileSync(file, content)
}
if (check && stale) {
  console.error(`[split_data] ${stale} 个生成文件与 perfumes.json 不一致，请运行 node scripts/split_data.mjs`)
  process.exit(1)
}
console.log(`[split_data] ${check ? 'checked' : 'ok'}: lite ${(files['lite.json'].length / 1024).toFixed(0)} KB, ${SHARDS} detail shards${stale && !check ? `（更新 ${stale} 个文件）` : ''}`)
