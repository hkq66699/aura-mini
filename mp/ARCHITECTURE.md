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
- 写（立即生效 + 自动同步）：`setOwned(k,on) / setDisliked(k,on) / setLiked(k,on) / setCommentLiked(id,on)`、`toggleOwned / toggleDisliked / toggleLiked`（返回新状态）、`addRecent(k)`。香水库与不喜欢互斥，store 自动处理。
- 同步：`flush()`、`retryNow()`、`pull()`（失败 reject）、`pendingOpsFor(type)` → `[{key,on}]`。
- 资料：`setProfile({nickname, avatar})` → Promise（云端审核不通过会 reject，`err.code === 'content_risky'`）。

### lib/cloud.js
`isEnabled()`；`call(action, data, {timeout})` → Promise<data>，失败 reject `CloudError{code, message, retryable, retryAfter?}`；
code：`local`（未开通云开发）| `timeout` | `network` | `cloud` | 云函数业务码。`uploadFile(cloudPath, tempFilePath)` → fileID。

### lib/util.js
`imgUrl(itemOrKey)`、`genderZh(g)`、`toast(msg)`、`timeAgo(ms)`、`debounce(fn, ms)`、`cardOf(item)` → `{k,n,e,b,g,gz,r,rc,y,a,f,img}`。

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
| `listComments` | `key, page=1, limit=20(≤50), anchor?` | `{items:[{id,nickname,avatar,content,createdAt,likes,likedByMe,isMine}], total, page, limit, hasMore, anchor}` | `invalid` |
| `createComment` | `key, content`（1–300 字） | `{item}`（同 listComments 单条） | `invalid`、`too_long`、`rate_limited`、`content_risky`、`sec_check_unavailable` |
| `deleteComment` | `id` | `{deleted:true}` | `not_found`、`forbidden` |
| `updateProfile` | `nickname`（≤20 字）、`avatar`（空或 `cloud://` 开头） | `{nickname, avatar}` | `invalid`、`content_risky`、`sec_check_unavailable` |

- 香水 key 校验：`/^[a-z0-9-]{1,80}$/`；评论 id：`/^[A-Za-z0-9_-]{1,64}$/`。
- 评论分页按 `createdAt` 倒序；`anchor` 为第一页时服务端返回的最新时间戳，翻页时带上，避免期间新增评论导致重复。
- 永远不把任何人的 openid 返回给前端（只返回 `isMine`）。
- 评论与昵称发布前过微信内容安全接口 `security.msgSecCheck`（v2，评论 scene=2、资料 scene=1）：`risky` 拒绝；接口异常拒绝并返回 `sec_check_unavailable`（宁可发不出去，也不放过违规内容）。
- 限频：每人评论 60 秒内最多 5 条、24 小时最多 50 条（`rate_limited`，带 `retryAfter` 秒数）。

### 数据库集合（首次使用时云函数自动创建）
| 集合 | `_id` | 字段 |
|---|---|---|
| `users` | openid | `nickname, avatar, owned[], disliked[], liked[], createdAt, updatedAt` |
| `marks` | `${type}:${key}:${openid}`（type ∈ like/owned） | `type, key, openid, createdAt` —— 用固定 `_id` 保证幂等，计数只在真正新增 / 删除时变化 |
| `perfume_stats` | 香水 key | `likes, owned, comments` |
| `comments` | 自动 | `perfumeKey, openid, nickname, avatar, content, likes, createdAt` |
| `comment_likes` | `${commentId}:${openid}` | `commentId, openid, createdAt` |

所有集合只经云函数访问（服务端 SDK 不受客户端权限限制），控制台把集合权限设为「仅创建者可读写」即可。
建议在 `comments` 上建索引 `perfumeKey + createdAt(降序)`、`openid + createdAt(降序)`（数据量小时不建也能跑）。
