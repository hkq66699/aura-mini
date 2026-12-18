# AURA 小程序原生版 · 架构与接口约定

本文件是小程序各模块之间的约定，改动任何一方都要同步更新这里。

## 目录

```
mp/
├── project.config.json        微信开发者工具项目配置（AppID wx5979d02b3841dff7）
├── ARCHITECTURE.md            本文件
├── README.md                  给项目负责人看的上线步骤
├── scripts/build.mjs          生成 lib/engine.js、详情分片、Tab 图标，并检查包体积
├── test/                      本地测试（Node 环境，模拟 wx 与云函数）
├── miniprogram/               小程序代码（主包 + pkg-perfume 分包）
│   ├── app.js / app.json / app.wxss / config.js / sitemap.json
│   ├── lib/
│   │   ├── engine.js          【生成物】配香引擎 + 1,000 支香水索引 + 香料图谱（与 H5 版同一份源码）
│   │   ├── store.js           本机状态 + 云同步队列（香水库 / 不喜欢 / 喜欢 / 评论点赞 / 最近浏览 / 昵称头像）
│   │   ├── cloud.js           云函数调用封装
│   │   └── util.js            图片地址、性别文案、toast、时间格式化、cardOf
│   ├── components/            safe-image、perfume-card、match-card、profile-sheet
│   ├── pages/                 home（配香）、catalog（香库）、wardrobe（香水库）、me（我的）—— 4 个 Tab
│   └── pkg-perfume/           分包：pages/perfume（详情）+ data/detail-XX.js【生成物】
└── cloudfunctions/aura/       唯一的云函数，按 action 分发
```

## 设计原则

- **用户身份 = 微信 openid**，由云函数 `cloud.getWXContext()` 识别，没有注册 / 登录 / 密码。
- **本机优先**：所有「标记」类操作先改本机、立即生效，再经 `store` 的队列同步到云端（幂等、可重放、断网可恢复）。
- **纯本机模式**：`config.CLOUD_ENV` 为空时整个小程序仍可用（配香、香库、详情、香水库、不喜欢、喜欢都存本机），只有评论区显示「评论功能即将开放」。
- **识图（拍照配香）不在本版本范围内**：首页只提供「一键速配」与「标签配香」，不出现拍照入口。
- **页面统一用 `Component({...})` 构造**（页面生命周期写在 `methods` 里：`onLoad/onShow/onHide/onUnload/onPullDownRefresh/onReachBottom/onShareAppMessage`），这样测试可以用 miniprogram-simulate 直接加载页面。

## 界面规范（与 H5 版一致，审核与可访问性要求）

- 只用中文文案；不出现开发 / 成本术语（API、token、模型、密钥、云函数、openid 等）。
- 字号：最小 22rpx（11px），正文 ≥ 26rpx。颜色只用 app.wxss 里的变量；`--muted`、`--gold-text` 用于文字，`--gold` 只用于描边 / 装饰。
- 所有可点元素 ≥ 88rpx × 88rpx（视觉小于 88rpx 的用 padding / 负 margin 撑大热区）。
- 尺寸用 rpx；圆角、阴影参考 app.wxss 的 `.card`、`.btn`、`.chip`。
- 图片一律走 `safe-image` 组件（无图 / 加载失败时显示品牌首字母）。
- 列表 setData 只放 `util.cardOf()` 压缩后的字段，避免一次 setData 超过 256KB。
- 不在 WXML 里写复杂表达式；需要的展示字段在 JS 里算好。

## 共享模块 API

### lib/engine.js（生成物，只读）
导出 H5 版 `src/lib/engine.js` 的全部导出，外加：
`notesOf, signatureNotes, sharedNotes, noteNeighbors, perfumesWithNote, noteStats`（香料图谱）与
`DATA, ITEMS, BY_KEY, INDEX_OF, genderZh`（数据）。常用：
- `PRESETS`（4 组速配，`{id,name,desc,emoji,profile}`）、`STYLES/PALETTES/TONES/SEASONS/OCCASIONS/MATERIALS/MOODS/FORMALITY_LABELS`、`defaultManualProfile()`
- `matchProfile(profile, {ownedKeys, dislikedKeys, likedKeys})` → `{ owned:[{item,fit:{level,label},reason}], catalog:[{item,fit,reason,explore,taste}] }`
- `similarPerfumes(item, n)` → item[]；`buildInsights(ownedKeys, dislikedKeys, likedKeys)` → `{total, archetype, summary, topAccords:[{en,zh,value,percent}], gaps:[string], next:[{item,fit,reason}]}`
- `ACCORD_LIST`（英文香调 key）、`ACCORD_ZH`（中文名）、`bayesRating(item)`

### lib/store.js
- 读：`getState()` → `{owned, disliked, liked, commentLiked, recent, profile:{nickname,avatar}, pendingCount, syncState:'local'|'idle'|'syncing'|'offline', lastSyncAt, cloud:boolean}`；
  `isOwned(k) / isDisliked(k) / isLiked(k) / isCommentLiked(id)`；`subscribe(fn)` → 取消函数（页面 onShow 订阅、onHide/onUnload 取消）；`onSynced(fn)` → 取消函数。
- 写（立即生效 + 自动同步）：`setOwned(k,on) / setDisliked(k,on) / setLiked(k,on) / setCommentLiked(id,on,{force}?)`、`toggleOwned / toggleDisliked / toggleLiked`（返回新状态）、`addRecent(k)`、`clearRecent()`。香水库与不喜欢互斥，store 自动处理。
  `setCommentLiked` 带 `force:true` 时即使本机状态没变也入队（本机记录可能和服务端不一致，以用户这次看到的为准）。
- 校正：`reconcile(type, k, on)` 用服务端返回的「我对它的状态」（如 `perfumeStats.mine`）改本机，不入队；该对象还有待同步操作时不动。
- 同步：`flush()`（推队列）、`pull()`（拉云端，失败 reject）、`sync()`（本次启动还没拉成功过就先拉，否则推队列；`app.onShow` 调用）、`retryNow()`（重置退避后 `sync()`）、`pendingOpsFor(type)` → `[{key,on}]`。
- 同步规则：
  - 只有云函数返回 `invalid` / `unknown_action` 的批次会被丢弃（重放也不会成功）；网络、超时、`server_error`、`sec_check_unavailable` 及任何未知错误码都保留在本机，4s → 60s 指数退避重试，连续 8 次失败后暂停自动重试，等回到前台 / 联网 / 用户点「立即重试」再继续。
  - `pull()` 单飞；pull 进行中有批次同步成功时，这些操作也叠加到 pull 拿到的快照上（快照可能读于写入之前），不会被旧数据冲掉。
  - 启动时 `pull()` 失败：状态变为 `offline`，退避后自动补拉；回到前台 / 联网时也会补拉。
  - 第一次连上云端：本机已有的香水库 / 不喜欢 / 喜欢并集合并到云端；本机已有昵称而云端为空时保留本机昵称并补写到云端（头像只在是 `cloud://` 地址时写，本机临时文件不上传）。昵称没通过审核则以云端为准。
- 资料：`setProfile({nickname, avatar})` → Promise（云端审核不通过会 reject，`err.code === 'content_risky'`）。

### lib/cloud.js
`isEnabled()`；`call(action, data, {timeout})` → Promise<data>，失败 reject `CloudError{code, message, retryable, retryAfter?}`；
code：`local`（未开通云开发）| `timeout` | `network` | `cloud` | 云函数业务码。`uploadFile(cloudPath, tempFilePath)` → fileID。

### lib/util.js
`imgUrl(itemOrKey)`、`genderZh(g)`、`toast(msg)`、`timeAgo(ms)`、`debounce(fn, ms)`、`cardOf(item)` → `{k,n,e,b,g,gz,r,rc,y,a,f,img}`、
`openCatalog(intent, {hint}?)`：打开香库 Tab。Tab 页不能带参数，`intent`（`{q,g,a,s}`）写入一次性存储键 `aura_catalog_intent`，香库 onShow 读取后删除并整体替换筛选；
`hint:'add'` 写入另一个一次性键 `aura_catalog_hint`，香库顶部显示一次「怎么添加到香水库」的提示，不改筛选。

### 组件（components/）
| 组件 | 属性 | 事件 |
|---|---|---|
| `safe-image` | `src`、`text`（占位首字母来源）、`mode`（默认 aspectFill）、`radius`（rpx 数字） | — |
| `perfume-card` | `item`（cardOf 结构） | `tap` → `detail: {key}`（组件内部不跳转） |
| `match-card` | `item`（cardOf）、`fit`（`{level,label}`）、`reason`、`explore`、`taste`、`owned`、`showAdd` | `open` → `{key}`、`add` → `{key}` |
| `profile-sheet` | `show`、`nickname`、`avatar`、`hint` | `close`、`saved` → `{nickname, avatar}`（组件内调用 `store.setProfile`，头像先 `cloud.uploadFile`） |

跳转详情统一：`wx.navigateTo({ url: '/pkg-perfume/pages/perfume/perfume?key=' + key })`。

## 云函数 `aura`

调用：`wx.cloud.callFunction({ name: 'aura', data: { action, ...params } })`。
返回：成功 `{ ok: true, data }`；失败 `{ ok: false, code, message, retryAfter? }`（`message` 是可以直接给用户看的中文）。
通用错误码：`invalid`（参数不合法）、`unknown_action`、`server_error`。

| action | 参数 | data | 业务错误码 |
|---|---|---|---|
| `getState` | — | `{owned:[k], disliked:[k], liked:[k], profile:{nickname,avatar}, isNew}` | — |
| `applyOps` | `ops:[{type,key,on}]`（≤50；type ∈ owned/disliked/liked/commentLiked） | `{applied, likeCounts:{[perfumeKey]:n}}` | `invalid` |
| `perfumeStats` | `key` | `{likes, owned, comments, mine:{liked,owned,disliked}}` | `invalid` |
| `listComments` | `key, limit=20(≤50), cursor?:{t,id}` | `{items:[{id,nickname,avatar,content,createdAt,likes,likedByMe,isMine}], total, limit, hasMore, nextCursor:{t,id}\|null}` | `invalid` |
| `createComment` | `key, content`（1–300 字）、`requestId?`（16–40 位字母数字） | `{item}`（同 listComments 单条） | `invalid`、`too_long`、`rate_limited`、`content_risky`、`sec_check_unavailable` |
| `deleteComment` | `id` | `{deleted:true}` | `not_found`、`forbidden` |
| `updateProfile` | `nickname`（≤20 字）、`avatar`（空或 `cloud://` 开头） | `{nickname, avatar}` | `invalid`、`content_risky`、`sec_check_unavailable` |

- 香水 key 校验：`/^[a-z0-9-]{1,80}$/`；评论 id：`/^[A-Za-z0-9_-]{1,64}$/`。
- `applyOps` 幂等可重放：单条格式不对的操作直接跳过（不报错），只有整批不合法（不是数组 / 超过 50 条）才返回 `invalid`。
- 评论分页：按 `createdAt` 倒序、同一时刻按 `_id` 倒序；第一页不带 `cursor`，下一页带上一页返回的 `nextCursor`（即上一页最后一条的 `{t: createdAt, id: _id}`）。
  翻页期间有新评论或删除，后面的页也不会错位、重复或遗漏。`total` 是这支香水当前的评论总数。
- `createComment` 带 `requestId` 时幂等：用它作评论 `_id`，同一个 `requestId` 再次调用直接返回已发出的那条（不再限频、不再审核、不重复计数）；
  客户端在「同样内容重试」时沿用同一个 `requestId`，超时但其实已经成功的情况不会发出两条。别人用同一个 `requestId` 返回 `invalid`。
- `deleteComment` 只能删自己的；删除后评论数减一，并清理这条评论的点赞记录。
- 云函数超时设为 20 秒（`cloudfunctions/aura/config.json` 的 `timeout`）；客户端 `cloud.call` 默认等 12 秒，发评论等 25 秒（比云函数超时长，避免「其实成功了却提示失败」）。
- 永远不把任何人的 openid 返回给前端（只返回 `isMine`）。
- 评论与昵称发布前过微信内容安全接口 `security.msgSecCheck`（v2，评论 scene=2、资料 scene=1）：只有 `suggest === 'pass'` 放行，`risky` 和 `review`（需人工复核）都按不通过处理（`content_risky`）；接口异常拒绝并返回 `sec_check_unavailable`（宁可发不出去，也不放过违规内容）。
- 限频：每人评论 60 秒内最多 5 条、24 小时最多 50 条（`rate_limited`，带 `retryAfter` 秒数）。

### 数据库集合（首次使用时云函数自动创建）
| 集合 | `_id` | 字段 |
|---|---|---|
| `users` | openid | `nickname, avatar, owned[], disliked[], liked[], createdAt, updatedAt` |
| `marks` | `${type}:${key}:${openid}`（type ∈ like/owned） | `type, key, openid, createdAt` —— 用固定 `_id` 保证幂等，计数只在真正新增 / 删除时变化 |
| `perfume_stats` | 香水 key | `likes, owned, comments` |
| `comments` | `requestId`（客户端生成）或自动 | `perfumeKey, openid, nickname, avatar, content, likes, createdAt` |
| `comment_likes` | `${commentId}:${openid}` | `commentId, openid, createdAt` |

所有集合只经云函数访问（服务端 SDK 不受客户端权限限制），控制台把集合权限设为「仅创建者可读写」即可。
建议在 `comments` 上建索引 `perfumeKey + createdAt(降序) + _id(降序)`（评论翻页）、`openid + createdAt(降序)`（限频），`comment_likes` 上建 `openid + commentId`（数据量小时不建也能跑）。

### 功能开关 `config.FEATURES`
- `comments`（默认 `false`）：评论区属于用户发布内容（UGC），个人主体小程序通常不能开放。关闭时详情页整体不渲染评论区、不请求评论接口，「我的」里的文案也不提评论。
  主体为企业 / 个体工商户并补充了对应类目后再打开；打开前还需要给头像加内容审核（目前只审核昵称和评论文字）。
