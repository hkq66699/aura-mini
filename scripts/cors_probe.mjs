import puppeteer from 'puppeteer-core'
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--no-sandbox','--disable-gpu'] })
const page = await browser.newPage()
await page.goto(process.env.AURA_PREVIEW || 'about:blank', { waitUntil: 'networkidle0', timeout: 30000 })
const tests = [
  ['zhipu', 'https://open.bigmodel.cn/api/paas/v4/chat/completions', 'glm-4.6v-flash'],
  ['siliconflow', 'https://api.siliconflow.cn/v1/chat/completions', 'THUDM/GLM-4.1V-9B-Thinking'],
  ['dashscope', 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions', 'qwen3-vl-plus'],
  ['modelscope', 'https://api-inference.modelscope.cn/v1/chat/completions', 'Qwen/Qwen3-VL-8B-Instruct'],
  ['openrouter', 'https://openrouter.ai/api/v1/chat/completions', 'google/gemma-4-31b-it:free'],
]
for (const [name, url, model] of tests) {
  const r = await page.evaluate(async (url, model) => {
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer test-invalid-key' }, body: JSON.stringify({ model, messages: [{ role: 'user', content: 'hi' }], max_tokens: 4 }) })
      const text = await res.text()
      return { ok: res.ok, status: res.status, body: text.slice(0, 180) }
    } catch (e) { return { error: String(e && e.message || e) } }
  }, url, model)
  console.log(name, JSON.stringify(r))
}
await browser.close()
