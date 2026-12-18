// 测试入口：找出 test/ 下所有 *.test.js，用 node --test 运行，打印汇总，失败时退出码非 0。
//   npm test                 运行全部
//   npm test -- components   只运行路径里含 "components" 的测试文件
import { spawn } from 'node:child_process'
import { readdirSync, statSync, readFileSync, rmSync, mkdtempSync } from 'node:fs'
import { join, relative, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

const TEST_DIR = dirname(fileURLToPath(import.meta.url))
const ROOT = dirname(TEST_DIR)

function walk(dir, out = []) {
  for (const name of readdirSync(dir).sort()) {
    if (name === 'node_modules' || name.startsWith('.')) continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (name.endsWith('.test.js')) out.push(p)
  }
  return out
}

const filters = process.argv.slice(2).filter((a) => !a.startsWith('-'))
const files = walk(TEST_DIR).filter((f) => !filters.length || filters.some((s) => relative(ROOT, f).includes(s)))

if (!files.length) {
  console.log(filters.length ? `没有匹配 ${filters.join(', ')} 的测试文件` : '没有找到测试文件（test/**/*.test.js）')
  process.exit(filters.length ? 1 : 0)
}

console.log(`运行 ${files.length} 个测试文件：`)
for (const f of files) console.log('  · ' + relative(ROOT, f))
console.log('')

const tmp = mkdtempSync(join(tmpdir(), 'aura-mp-test-'))
const tapFile = join(tmp, 'result.tap')
const args = [
  '--test',
  '--test-force-exit', // store 的重试定时器等不应让测试进程挂住
  '--test-reporter=spec', '--test-reporter-destination=stdout',
  '--test-reporter=tap', `--test-reporter-destination=${tapFile}`,
  ...files,
]

const child = spawn(process.execPath, args, { cwd: ROOT, stdio: ['ignore', 'inherit', 'inherit'] })
child.on('exit', (code, signal) => {
  let summary = {}
  try {
    const tap = readFileSync(tapFile, 'utf8')
    for (const k of ['tests', 'suites', 'pass', 'fail', 'cancelled', 'skipped', 'todo', 'duration_ms']) {
      const m = new RegExp(`^# ${k} (\\S+)`, 'm').exec(tap)
      if (m) summary[k] = m[1]
    }
  } catch (e) { /* 子进程异常退出时可能没有 tap 输出 */ }
  try { rmSync(tmp, { recursive: true, force: true }) } catch (e) { /* ignore */ }
  const failed = code !== 0 || signal || Number(summary.fail || 0) > 0 || Number(summary.cancelled || 0) > 0
  console.log('')
  console.log('──────── 测试汇总 ────────')
  console.log(`文件 ${files.length}  用例 ${summary.tests ?? '?'}  通过 ${summary.pass ?? '?'}  失败 ${summary.fail ?? '?'}` +
    `  取消 ${summary.cancelled ?? 0}  跳过 ${summary.skipped ?? 0}  耗时 ${summary.duration_ms ? Math.round(Number(summary.duration_ms)) + 'ms' : '?'}`)
  console.log(failed ? '结果：失败' : '结果：全部通过')
  process.exit(failed ? (code || 1) : 0)
})
