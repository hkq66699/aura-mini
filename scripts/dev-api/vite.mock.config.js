// 本地全栈联调：npm run dev:mock  （云函数 + 内存数据库替身 + 可控识图上游）
import { defineConfig, mergeConfig } from 'vite'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import base from '../../vite.config.js'
import mockApi from './plugin.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
process.env.TOKENPLUS_API_KEY ||= 'local-mock-key'
process.env.VISION_UPSTREAM_TIMEOUT_MS ||= '4000'
process.env.TOKENPLUS_API_URL ||= `http://127.0.0.1:${process.env.PORT || 5174}/__mock/upstream`

export default mergeConfig(base, defineConfig({
  root,
  plugins: [mockApi({ root })],
  resolve: { alias: { '@iga-pages/data': path.join(root, 'scripts/dev-api/mock-data.js') } },
  ssr: { noExternal: ['@iga-pages/data'] },
  server: { port: Number(process.env.PORT || 5174), strictPort: true, host: '127.0.0.1' },
}))
