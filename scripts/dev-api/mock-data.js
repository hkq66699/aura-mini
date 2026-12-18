// 本地联调用的 @iga-pages/data 内存替身（仅 scripts/dev-api 使用，不参与构建与部署）。
// 行为对齐线上 SDK 文档：create/get/list/update/remove，list 按创建时间升序、filter 为字段全等。
import fs from 'node:fs'

const FILE = process.env.AURA_MOCK_DB || ''
const db = globalThis.__AURA_MOCK_DB__ || (globalThis.__AURA_MOCK_DB__ = { seq: 0, rows: new Map() })
if (FILE && !db.loaded) {
  db.loaded = true
  try {
    const saved = JSON.parse(fs.readFileSync(FILE, 'utf8'))
    db.seq = saved.seq
    for (const r of saved.rows) db.rows.set(r.ID, r)
  } catch (e) { /* 首次启动 */ }
}
function persist() {
  if (FILE) fs.writeFileSync(FILE, JSON.stringify({ seq: db.seq, rows: [...db.rows.values()] }))
}
const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)))
const delay = () => new Promise((r) => setTimeout(r, Number(process.env.AURA_MOCK_LATENCY || 3)))

export async function create(data) {
  await delay()
  const ID = `rec_${String(++db.seq).padStart(6, '0')}`
  const now = new Date(Date.now() + db.seq).toISOString()
  db.rows.set(ID, { ...clone(data), ID, CreatedAt: now, UpdatedAt: now })
  persist()
  return { ID }
}
export async function get(id) {
  await delay()
  return clone(db.rows.get(id) || null)
}
export async function list({ filter = {}, pageNumber = 1, pageSize = 20 } = {}) {
  await delay()
  const all = [...db.rows.values()].filter((r) => Object.entries(filter).every(([k, v]) => r[k] === v))
  all.sort((a, b) => a.CreatedAt.localeCompare(b.CreatedAt))
  const start = (pageNumber - 1) * pageSize
  return { Items: clone(all.slice(start, start + pageSize)), PageNumber: pageNumber, PageSize: pageSize, TotalCount: all.length }
}
export async function update(id, patch) {
  await delay()
  const r = db.rows.get(id)
  if (!r) throw Object.assign(new Error('not found'), { code: 'NotFound', status: 404 })
  Object.assign(r, clone(patch), { UpdatedAt: new Date().toISOString() })
  persist()
}
export async function remove(id) {
  await delay()
  db.rows.delete(id)
  persist()
}
export function __dump() { return [...db.rows.values()] }
