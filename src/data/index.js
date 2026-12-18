// 香水数据入口：首屏只加载轻量索引（generated/lite.json），
// 详情长文本（金字塔、简介、购买链接）按 key 哈希分片，进入详情页时按需懒加载。
// 生成方式见 scripts/split_data.mjs；源数据 perfumes.json 保持不变。
import raw from './generated/lite.json'

const ACCORD_ZH = {
  woody: '木质', citrus: '柑橘', floral: '花香', amber: '琥珀', jasmine: '茉莉', rose: '玫瑰',
  aromatic: '芳香', musky: '麝香', vanilla: '香草', 'warm spicy': '温暖辛香', fruity: '果香',
  green: '绿叶', gourmand: '美食调', leather: '皮革', chypre: '西普', oud: '沉香', smoky: '烟熏',
  powdery: '粉感', watery: '水生', tobacco: '烟草', aldehydic: '醛香',
}

for (const it of raw.items) {
  it.ae = it.ae || []
  it.a = it.ae.map((a) => ACCORD_ZH[a] || a)
  if (it.img === undefined) it.img = `images/${it.k}.webp`
}

export const DATA = raw
export const ITEMS = raw.items
export const BY_KEY = new Map(ITEMS.map((it) => [it.k, it]))
export const INDEX_OF = new Map(ITEMS.map((it, i) => [it.k, i]))

export function imgUrl(item) {
  if (!item || !item.img) return ''
  return `${import.meta.env.BASE_URL}${item.img}`
}

export function genderZh(g) {
  return g === 'men' ? '男士' : g === 'women' ? '女士' : g === 'unisex' ? '中性' : ''
}

// ---------------------------------------------------------------- 详情懒加载
const SHARDS = 16
const SHARD_LOADERS = import.meta.glob('./generated/detail-*.json', { import: 'default' })
const shardCache = new Map()

// 与 scripts/split_data.mjs 的 shardOf 保持一致（FNV-1a 32bit）
function shardOf(key) {
  let h = 0x811c9dc5
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h % SHARDS
}

export function loadDetail(key) {
  const n = shardOf(String(key || ''))
  const file = `./generated/detail-${String(n).padStart(2, '0')}.json`
  if (!shardCache.has(file)) {
    const loader = SHARD_LOADERS[file]
    const p = loader ? loader() : Promise.resolve({})
    // 失败时清掉缓存，下次进入详情可重试
    shardCache.set(file, p.catch((e) => { shardCache.delete(file); throw e }))
  }
  return shardCache.get(file).then((shard) => shard[key] || {})
}
