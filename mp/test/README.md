# 小程序本地测试

```bash
cd mp && npm test                # 运行 test/**/*.test.js（node --test），最后打印汇总；有失败时退出码非 0
npm test -- pages/home           # 只运行路径里含 "pages/home" 的测试文件
```

环境：Node 22 + `miniprogram-simulate`（在 jsdom 里渲染 WXML、执行 Component）。真机才有的能力
（头像昵称填写、云存储、内容安全、分享、包体积）这里只能模拟，需要在微信开发者工具 / 真机上再验一遍。

## 工具

| 文件 | 作用 |
|---|---|
| `helpers/wx-mock.js` | `installWxMock({ backend })` 装一个假的 `wx` + `getApp` / `getCurrentPages` / `App`，返回 `mock` 句柄 |
| `helpers/load.js` | `freshModules`、`mountPage`、`mount`、`find` / `tap` / `fire` / `listen` / `textOf`、`settle` |
| `helpers/cloud-backend.js` | `createBackend()`：在内存里跑真实的云函数 `aura`（`call(event)` → `{ ok, data }`） |

**`mock` 句柄**：`toasts` / `lastToast()`、`navigations` / `lastNavigation()`、`modals`、`actionSheets`、`clipboard`、
`titles`、`scrolls`、`pullDownStops`、`vibrations`、`calls`（callFunction 的 data）/ `actions()`、`uploads`、`storage`（Map）；
`setBackend(b)`、`setOffline(true|false)`（云调用与上传以网络错误失败，并通知 `onNetworkStatusChange`）、
`setModalConfirm(bool | fn)`、`setActionSheetIndex(n | null | fn)`、`setUploadFail(bool)`、`clearRecords()`。

**`freshModules({ config, init = true, app = false })`**：清掉 `miniprogram/` 的模块缓存（引擎与详情数据除外），
覆盖 config（`{ cloud: true }` 是 `CLOUD_ENV: 'test-env'` 的简写；也可以 `IMAGE_BASE`、`FEATURES: { comments: false }`），
再 `cloud.init()` + `store.init()`；`app: true` 则改为执行 `app.js` 的 `onLaunch`（会 `store.pull()`）。返回 `{ config, cloud, store, util, app? }`。
**先 `installWxMock()` 再 `freshModules()`**，每个测试都重新装一遍，互不影响。

**`mountPage(route, { query, show = true })`**：加载 `miniprogram/<route>`（页面用 `Component({...})`，生命周期写在 `methods`），
执行 `onLoad(query)` → `onShow()`，把页面压入 `getCurrentPages()`。返回句柄：
`data`、`page`（实例）、`onShow/onHide/onUnload/onReachBottom/onPullDownRefresh()`、`call(name, ...args)`、
`find(sel)`、`findAll(sel)`、`tap(sel, detail)`、`text()`、`unmount()`。所有方法都会等异步跑完再返回。

选择器里用 `>>>` 进入子组件：`p.tap('.result-card >>> .madd-hit')`。**模拟器不支持用标签名选自定义组件**（`find('match-card')` 找不到），
请在 WXML 里给子组件加 class（如 `<match-card class="result-card" …/>`），用 class 选。
自定义事件用 `L.fire(comp, sel, 'input', { value })`；组件抛出的事件用 `L.listen(comp, 'saved')` 收集 detail。

## 示例：页面测试

```js
// test/pages/wardrobe.test.js
const { test, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { installWxMock } = require('../helpers/wx-mock')
const { createBackend } = require('../helpers/cloud-backend')
const L = require('../helpers/load')

let mock, m
beforeEach(() => {
  mock = installWxMock({ backend: createBackend() })
  m = L.freshModules({ config: { cloud: true } }) // 纯本机模式：config: { CLOUD_ENV: '' }
})

test('香水库为空时显示引导，加入后出现卡片', async () => {
  const p = await L.mountPage('pages/wardrobe/wardrobe')
  assert.match(p.text(), /还没有/)
  m.store.setOwned('some-perfume-key', true)
  await L.settle()
  assert.equal(p.findAll('.owned-card').length, 1)     // WXML：<perfume-card class="owned-card" …/>
  await p.tap('.owned-card >>> .pcard')
  assert.equal(mock.lastNavigation().url, '/pkg-perfume/pages/perfume/perfume?key=some-perfume-key')
})

test('断网时提示', async () => {
  mock.setOffline(true)
  const p = await L.mountPage('pages/me/me')
  await p.onPullDownRefresh()
  assert.equal(mock.pullDownStops, 1)
})
```

注意：
- 页面 / 组件里的 `setTimeout` 不会自动快进；需要时 `await L.wait(ms)`（store 的同步在改动后约 300ms 触发，也可以直接 `await m.store.flush()`）。
- 组件 `perfume-card` 的点击事件叫 `tap`（detail 是 `{ key }`），页面写 `bindtap="onCard"`，取 `e.detail.key`。
