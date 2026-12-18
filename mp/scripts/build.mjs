// 生成小程序里由 H5 版共享过来的代码与数据（生成物会提交到仓库，开发者工具打开 mp/ 即可运行，无需先构建）：
//   miniprogram/lib/engine.js                配香引擎 + 1,000 支香水轻量索引 + 香料图谱（esbuild 打包为 CommonJS）
//   miniprogram/pkg-perfume/data/detail-XX.js 详情长文本（金字塔、简介），放在详情分包里，16 片按需 require
//     （网页版的购买链接字段 p 不进小程序包：个人主体不做导购，也不在包里带外部交易链接）
//   miniprogram/images/tab/*.png             底部 Tab 图标（小程序 tabBar 只支持本地 png/jpg）
// 并检查主包 / 分包体积是否在微信限制内（单包 ≤ 2 MB）。
// 用法：node scripts/build.mjs          生成
//      node scripts/build.mjs --check  只检查生成物是否最新 + 体积（CI 用，不写文件）
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const MP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ROOT = path.resolve(MP, '..')
const MINI = path.join(MP, 'miniprogram')
const CHECK = process.argv.includes('--check')
const require = createRequire(path.join(ROOT, 'package.json'))
const esbuild = require('esbuild')

let stale = []
function emit(file, content) {
  const old = fs.existsSync(file) ? fs.readFileSync(file) : null
  const buf = Buffer.isBuffer(content) ? content : Buffer.from(content)
  if (old && old.equals(buf)) return
  stale.push(path.relative(MP, file))
  if (!CHECK) {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, buf)
  }
}

// ---------------------------------------------------------------- 0. 源数据拆分（与 H5 版同一份）
execFileSync('node', [path.join(ROOT, 'scripts/split_data.mjs'), ...(CHECK ? ['--check'] : [])], { stdio: 'inherit' })

// ---------------------------------------------------------------- 1. 引擎打包
const HEADER = '// 自动生成：mp/scripts/build.mjs（源码在 src/lib/engine.js、src/lib/notes.js、src/data/）。请勿手改。\n'
const result = await esbuild.build({
  entryPoints: [path.join(MP, 'scripts/engine-entry.js')],
  bundle: true,
  format: 'cjs',
  platform: 'neutral',
  target: 'es2017',
  minify: true,
  legalComments: 'none',
  write: false,
  charset: 'utf8',
  plugins: [{
    name: 'mp-data',
    setup(build) {
      // H5 版的 data/index.js 用了 import.meta.glob（详情懒加载）和 import.meta.env，小程序换成专用的数据入口
      build.onResolve({ filter: /data\/index\.js$/ }, () => ({ path: path.join(MP, 'scripts/mp-data.js') }))
    },
  }],
})
// 引擎里用到 ES2019 的 Object.fromEntries / Array.prototype.flat / flatMap，老机型的 JS 引擎可能没有，这里补上
const POLYFILL = `if(!Object.fromEntries)Object.fromEntries=function(e){var o={};for(var p of e)o[p[0]]=p[1];return o};
if(!Array.prototype.flat)Object.defineProperty(Array.prototype,'flat',{configurable:true,writable:true,value:function(d){d=d===undefined?1:Math.floor(d);var r=[];(function f(a,l){for(var i=0;i<a.length;i++){if(Array.isArray(a[i])&&l>0)f(a[i],l-1);else r.push(a[i])}})(this,d);return r}});
if(!Array.prototype.flatMap)Object.defineProperty(Array.prototype,'flatMap',{configurable:true,writable:true,value:function(fn,t){return this.map(fn,t).flat(1)}});
`
emit(path.join(MINI, 'lib/engine.js'), HEADER + POLYFILL + result.outputFiles[0].text)

// ---------------------------------------------------------------- 2. 详情分片
const GEN = path.join(ROOT, 'src/data/generated')
const shardFiles = fs.readdirSync(GEN).filter((f) => /^detail-\d+\.json$/.test(f)).sort()
for (const f of shardFiles) {
  const shard = JSON.parse(fs.readFileSync(path.join(GEN, f), 'utf8'))
  for (const k of Object.keys(shard)) delete shard[k].p
  emit(path.join(MINI, 'pkg-perfume/data', f.replace(/\.json$/, '.js')), `${HEADER}module.exports = ${JSON.stringify(shard)}\n`)
}
// 小程序的 require 只认静态路径：用 switch 列出 16 片，进入详情时只执行用到的那一片
const cases = shardFiles.map((f, i) => `    case ${i}: return require('./${f.replace(/\.json$/, '.js')}')`).join('\n')
emit(path.join(MINI, 'pkg-perfume/data/detail.js'), `${HEADER}// 与 scripts/split_data.mjs 的 shardOf 保持一致（FNV-1a 32bit）
const SHARDS = ${shardFiles.length}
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
${cases}
    default: return {}
  }
}
// 返回 { t: 前调, m: 中调, ba: 后调, i: 简介, p: { u: 购买链接, l: 链接文案 } }，字段可能缺省
function loadDetail(key) {
  const shard = loadShard(shardOf(String(key || '')))
  return shard[key] || {}
}
module.exports = { loadDetail, shardOf }
`)

// ---------------------------------------------------------------- 3. Tab 图标（81×81 png，灰 / 森林绿两套）
const ICONS = {
  home: '<path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8Z"/><path d="m19 16 .8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8Z"/>',
  catalog: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  wardrobe: '<rect x="7" y="9" width="10" height="12" rx="2"/><path d="M10 9V6h4v3M9 4h6"/>',
  me: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
}
const COLORS = { normal: '#7a7f77', active: '#294b38' }
const iconDir = path.join(MINI, 'images/tab')
const wanted = Object.keys(ICONS).flatMap((k) => Object.keys(COLORS).map((c) => [k, c]))
const missing = wanted.filter(([k, c]) => !fs.existsSync(path.join(iconDir, `${k}${c === 'active' ? '-active' : ''}.png`)))
if (missing.length && !CHECK) {
  let chromium
  try { ({ chromium } = createRequire(import.meta.url)('playwright')) } catch (e) {
    try { ({ chromium } = require('/usr/local/lib/node_modules_global/playwright')) } catch (e2) { chromium = null }
  }
  if (!chromium) {
    console.warn('[mp build] 未找到 playwright，跳过 Tab 图标生成（已有图标不受影响）')
  } else {
    const browser = await chromium.launch()
    const page = await browser.newPage({ viewport: { width: 81, height: 81 }, deviceScaleFactor: 1 })
    for (const [k, c] of missing) {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="81" height="81" fill="none" stroke="${COLORS[c]}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[k]}</svg>`
      await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`)
      const buf = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: 81, height: 81 } })
      emit(path.join(iconDir, `${k}${c === 'active' ? '-active' : ''}.png`), buf)
    }
    await browser.close()
  }
} else if (missing.length) {
  stale.push(...missing.map(([k, c]) => `miniprogram/images/tab/${k}${c === 'active' ? '-active' : ''}.png`))
}

// ---------------------------------------------------------------- 4. 包体积检查
function dirSize(dir, skip = () => false) {
  let total = 0
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name)
    if (skip(p)) continue
    total += ent.isDirectory() ? dirSize(p, skip) : fs.statSync(p).size
  }
  return total
}
const LIMIT = 2 * 1024 * 1024
const app = JSON.parse(fs.readFileSync(path.join(MINI, 'app.json'), 'utf8'))
const subRoots = (app.subpackages || app.subPackages || []).map((s) => path.join(MINI, s.root))
const mainSize = dirSize(MINI, (p) => subRoots.some((r) => p === r || p.startsWith(r + path.sep)))
const report = [`主包 ${(mainSize / 1024).toFixed(0)} KB`]
let tooBig = mainSize > LIMIT
for (const r of subRoots) {
  if (!fs.existsSync(r)) continue
  const s = dirSize(r)
  report.push(`${path.relative(MINI, r)} ${(s / 1024).toFixed(0)} KB`)
  if (s > LIMIT) tooBig = true
}
console.log(`[mp build] ${CHECK ? 'checked' : 'ok'}：${report.join('，')}（单包上限 2048 KB）${stale.length ? `；${CHECK ? '过期' : '更新'} ${stale.length} 个文件` : ''}`)
if (tooBig) { console.error('[mp build] 包体积超出微信 2 MB 单包限制'); process.exit(1) }
if (CHECK && stale.length) { console.error('[mp build] 生成物不是最新：', stale.join('、'), '—— 请运行 npm run build'); process.exit(1) }
