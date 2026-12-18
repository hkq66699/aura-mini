// 自动生成：mp/scripts/build.mjs（源码在 src/lib/engine.js、src/lib/notes.js、src/data/）。请勿手改。
// 与 scripts/split_data.mjs 的 shardOf 保持一致（FNV-1a 32bit）
const SHARDS = 16
function shardOf(key) {
  let h = 0x811c9dc5
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h % SHARDS
}
function loadShard(n) {
  switch (n) {
    case 0: return require('./detail-00.js')
    case 1: return require('./detail-01.js')
    case 2: return require('./detail-02.js')
    case 3: return require('./detail-03.js')
    case 4: return require('./detail-04.js')
    case 5: return require('./detail-05.js')
    case 6: return require('./detail-06.js')
    case 7: return require('./detail-07.js')
    case 8: return require('./detail-08.js')
    case 9: return require('./detail-09.js')
    case 10: return require('./detail-10.js')
    case 11: return require('./detail-11.js')
    case 12: return require('./detail-12.js')
    case 13: return require('./detail-13.js')
    case 14: return require('./detail-14.js')
    case 15: return require('./detail-15.js')
    default: return {}
  }
}
// 返回 { t: 前调, m: 中调, ba: 后调, i: 简介, p: { u: 购买链接, l: 链接文案 } }，字段可能缺省
function loadDetail(key) {
  const shard = loadShard(shardOf(String(key || '')))
  return shard[key] || {}
}
module.exports = { loadDetail, shardOf }
