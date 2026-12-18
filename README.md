# AURA 香氛小程序版

移动端香水配香应用：拍一张今日穿搭，从中文香库和你的香水库里挑出最合拍的三支；也支持手动标签兜底、香水库画像、真实账号、评论区与喜欢/拥有/不喜欢互动。

- **当前版本**：`261218V1.0`（内部构建号 `2026.12.18`）
- **线上形态**：火山引擎 IGA Pages（Vue 3 前端 + Serverless Functions + IGA Pages Data）
- **数据规模**：香水时代中文库 37,805 条档案中精选 Top 1,000 热门款，全部带真实瓶身图

## 功能

- **AI 看穿搭配香**：上传穿搭照 → 服务端代理视觉模型提取风格/配色/材质/场合等标签 → 本地配香引擎打分 → 输出「我的香水库优先 + 全库补位」结果。
- **手动标签兜底**：不方便拍照时，用 3 个核心标签（主风格 / 配色气质 / 场合）配香，更多标签折叠可选。
- **一键速配**：4 组预设场景以轻量 chips 形式一键出结果。
- **结果不丢**：最近一次配香结果、照片缩略图与滚动位置在进详情返回、切 Tab、刷新后原样恢复；香库筛选条件同步到链接。
- **中文香库**：1,000 款香水，支持中文名 / 英文名 / 品牌搜索、性别与香调筛选、热度 / 评分 / 年份排序。
- **香水档案**：瓶身图、评分、香调、香调金字塔、简介、气味相近推荐、京东搜同款/已核商品跳转。
- **我的香水库**：记录已拥有的香水，生成香调画像，并基于已有香推荐适合再试的香。
- **账号与社区**：真实注册登录（scrypt 加盐哈希、HttpOnly 会话 Cookie、登录失败限频）、云端同步香水库/喜欢/不喜欢（离线先存本机、联网自动重试）、每支香水下的分页评论区与评论点赞；未登录时的喜欢 / 点赞在登录后自动完成。
- **识图护栏**：内置视觉模型代理默认免配置，带限频、每日预算、熔断与超时，异常时前端自动降级到手动标签；可在「我的 → 高级设置」切换为自己的识图服务。

## 技术栈

- 前端：Vue 3 + Vite 6 + Vue Router（Hash 路由）
- 服务端：火山引擎 IGA Pages Serverless Functions（`api/`）
- 存储：`@iga-pages/data`（用户、会话、评论、喜欢、香水库、不喜欢）
- 配香：纯前端香调向量打分引擎（`src/lib/engine.js`）：贝叶斯质量分、负向「不喜欢」惩罚、喜欢弱正反馈、绝对相似度契合度分档、多样性 rerank
- 数据：`src/data/perfumes.json` 为源数据；构建前由 `scripts/split_data.mjs` 生成 `src/data/generated/`（轻量索引 + 16 片详情懒加载）

## 本地开发

```bash
npm install
npm run dev        # http://localhost:5173
```

构建与预览：

```bash
npm run build
npm run preview
```

> 本地静态预览不包含 `/api/*` 云函数。联调方式二选一：
> - `npm run dev:mock` —— 无需登录：真实云函数 + 内存版 Data SDK 替身 + 可控识图上游（http://127.0.0.1:5174），用于功能联调与 E2E；
> - `iga pages dev` —— 连接线上 Data 服务（需 `iga login` 并 `iga pages link`）。

验证：

```bash
npm run dev:mock                 # 终端 1
node scripts/e2e_local.mjs       # 终端 2：390×844 手机视口 + 桌面端到端验证，截图输出到 shots/
npm test                         # 配香引擎单元测试与回归基线
npm run eval:similarity          # 系列香基准：香料层对相似度的提升
npm run calibrate                # 契合度阈值与推荐回归
```

## 环境变量

| 变量 | 位置 | 说明 |
|---|---|---|
| `TOKENPLUS_API_KEY` | IGA Pages 服务端环境变量 | 内置识图代理 `/api/vision` 的上游 Key，禁止写入前端 |
| `TOKENPLUS_MODEL` | 可选 | 覆盖默认模型 `qwen/qwen4-35b-a3b` |
| `VISION_DAILY_LIMIT` | 可选 | 识图每日全局调用上限，默认 `800` |
| `VISION_GUEST_HOURLY` / `VISION_USER_HOURLY` | 可选 | 游客（按 IP）/ 登录用户每小时识图次数，默认 `10` / `30` |
| `VISION_BURST_PER_MINUTE` | 可选 | 每分钟突发上限，默认 `4` |

前端 / 测试脚本环境变量（仅本地跑 E2E 时需要，**不要提交真实值**）：

| 变量 | 说明 |
|---|---|
| `AURA_PREVIEW` | 带 token 的完整预览链接 |
| `AURA_BASE` | 部署站点 origin |
| `AURA_TEST_USER` / `AURA_TEST_PASSWORD` | 测试账号 |

## 目录结构

```text
aura-mini/
├── api/                    # IGA Pages 云函数
│   ├── _lib.js             # Cookie/会话/scrypt/分页/数据工具
│   ├── auth.js             # 注册、登录（失败限频）、退出、改昵称
│   ├── comments.js         # 评论分页列表、发布、点赞（幂等）、删除
│   ├── interactions.js     # 单瓶统计、喜欢 / 香水库 / 不喜欢
│   ├── me/state.js         # 当前用户全局互动状态
│   └── vision.js           # 内置识图代理（校验 / 限频 / 预算熔断 / 超时）
├── public/images/          # 1,000 张压缩后的真实瓶身图（webp）
├── scripts/                # 数据构建 / 拆分、校准、E2E；dev-api/ 为本地全栈联调替身
├── src/
│   ├── components/         # AuthModal / PerfumeCard / MatchCard / SafeImage / AppIcon
│   ├── data/               # perfumes.json（源数据）、generated/（构建前生成）与索引封装
│   ├── lib/                # engine.js 配香引擎、api.js 请求封装、auth.js 账号与同步队列、store.js、homeState.js、vision.js
│   ├── views/              # Home / Catalog / Perfume / Wardrobe / Me
│   ├── App.vue / router.js / style.css / main.js
├── docs/                   # 版本说明与问题文档
├── CHANGELOG.md
└── package.json
```

## 部署

```bash
npm install
iga login                       # 浏览器登录；无浏览器时用 iga login --remote
iga pages link                  # 关联项目 aura-mini（projectId athkxhezqv），生成 .iga/project.json（不提交）
npm run build
iga pages build
iga pages deploy --prebuilt     # CLI 可能长时间不退出，但远端已完成：以 iga pages ls 为准
iga pages ls
iga pages preview --deployment <部署 ID> --json   # 签发带 token 的预览链接
```

验证线上预览时请使用 `…/index.html?iga_token=…&iga_time=…`，避免根路径命中旧 CDN 缓存。

## 版本约定

版本号使用日期 `YYYY.MM.DD`，例如 `2026.12.17`。每个版本对应一个 Git 附注标签与 `CHANGELOG.md` 条目，问题盘点记录在 `docs/`。

- [2026.12.17 问题说明与优化建议](docs/2026.12.17-问题说明与优化建议.md)