// 用微信官方命令行工具 miniprogram-ci 预览 / 上传小程序、部署云函数、上传瓶身图。
// 在 GitHub Actions 里运行（.github/workflows/miniprogram.yml），代码上传密钥放在仓库 Secrets，不进代码、不进聊天记录。
//
// 用法：node scripts/ci.mjs <preview|upload|deploy-function|upload-images> [...]
// 环境变量：
//   MP_PRIVATE_KEY       代码上传密钥的完整内容（-----BEGIN RSA PRIVATE KEY----- ...），二选一
//   MP_PRIVATE_KEY_PATH  代码上传密钥文件路径，二选一
//   MP_APPID             默认读 project.config.json 的 appid
//   MP_CLOUD_ENV         云开发环境 ID（deploy-function / upload-images 需要）
//   MP_VERSION           上传版本号，默认 config.js 的 APP_VERSION（会转成微信要求的 x.y.z 形式）
//   MP_DESC              版本备注
//   MP_QR_OUT            预览二维码输出路径，默认 mp/preview-qrcode.jpg
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const MP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)
let ci
try {
  ci = require('miniprogram-ci')
} catch (e) {
  console.error('缺少 miniprogram-ci：cd mp && npm install --no-save miniprogram-ci@2 --registry=https://registry.npmjs.org')
  process.exit(2)
}

const cmd = process.argv[2]
const projectConfig = JSON.parse(fs.readFileSync(path.join(MP, 'project.config.json'), 'utf8'))
const appid = process.env.MP_APPID || projectConfig.appid
const appConfig = require(path.join(MP, 'miniprogram/config.js'))

function keyPath() {
  if (process.env.MP_PRIVATE_KEY_PATH) return process.env.MP_PRIVATE_KEY_PATH
  const key = process.env.MP_PRIVATE_KEY
  if (!key || !key.includes('PRIVATE KEY')) {
    console.error('没有找到代码上传密钥：请在 GitHub 仓库 Settings → Secrets and variables → Actions 里添加 MP_PRIVATE_KEY')
    process.exit(3)
  }
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mpkey-')), `private.${appid}.key`)
  fs.writeFileSync(file, key.trim() + '\n', { mode: 0o600 })
  process.on('exit', () => { try { fs.rmSync(path.dirname(file), { recursive: true, force: true }) } catch (e) { /* ignore */ } })
  return file
}

// 微信要求版本号形如 1.0.0；对外版本号 261218V1.0 → 1.0.<YYMMDD>，备注里保留原版本号
function wxVersion() {
  if (process.env.MP_VERSION) return process.env.MP_VERSION
  const m = /^(\d{6})V(\d+)\.(\d+)$/.exec(appConfig.APP_VERSION || '')
  return m ? `${m[2]}.${m[3]}.${m[1]}` : '1.0.0'
}

function project() {
  return new ci.Project({
    appid,
    type: 'miniProgram',
    projectPath: MP,
    privateKeyPath: keyPath(),
    ignores: ['node_modules/**/*', 'test/**/*', 'scripts/**/*', 'cloudfunctions/**/*', '*.md', 'package*.json'],
  })
}

const setting = { useProjectConfig: true }
const desc = process.env.MP_DESC || `AURA ${appConfig.APP_VERSION}`
const quiet = { onProgressUpdate: () => {} }

async function main() {
  if (cmd === 'preview') {
    const out = process.env.MP_QR_OUT || path.join(MP, 'preview-qrcode.jpg')
    const res = await ci.preview({ project: project(), desc, setting, qrcodeFormat: 'image', qrcodeOutputDest: out, robot: 1, ...quiet })
    console.log('预览二维码已生成：', out)
    console.log(JSON.stringify(res.subPackageInfo || res, null, 1))
  } else if (cmd === 'upload') {
    const version = wxVersion()
    const res = await ci.upload({ project: project(), version, desc, setting, robot: 1, ...quiet })
    console.log(`已上传开发版 ${version}（${appConfig.APP_VERSION}），在公众平台「版本管理」里可设为体验版或提交审核`)
    console.log(JSON.stringify(res.subPackageInfo || res, null, 1))
  } else if (cmd === 'deploy-function') {
    const env = process.env.MP_CLOUD_ENV || appConfig.CLOUD_ENV
    if (!env) { console.error('缺少云开发环境 ID（MP_CLOUD_ENV 或 config.js 的 CLOUD_ENV）'); process.exit(4) }
    const res = await ci.cloud.uploadFunction({ project: project(), env, name: 'aura', path: path.join(MP, 'cloudfunctions/aura'), remoteNpmInstall: true })
    console.log('云函数 aura 已部署', JSON.stringify(res))
  } else if (cmd === 'upload-images') {
    const env = process.env.MP_CLOUD_ENV || appConfig.CLOUD_ENV
    if (!env) { console.error('缺少云开发环境 ID（MP_CLOUD_ENV 或 config.js 的 CLOUD_ENV）'); process.exit(4) }
    const res = await ci.cloud.uploadStorage({ project: project(), env, path: path.resolve(MP, '../public/images'), remotePath: 'images' })
    console.log('瓶身图已上传到云存储 images/', JSON.stringify(res).slice(0, 500))
  } else {
    console.error('用法：node scripts/ci.mjs <preview|upload|deploy-function|upload-images>')
    process.exit(1)
  }
}

main().catch((e) => {
  // 只打印错误信息，不打印可能带密钥路径以外内容的对象
  console.error('失败：', e && (e.message || e.errMsg || String(e)))
  process.exit(1)
})
