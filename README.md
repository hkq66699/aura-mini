# AURA 香氛小程序版

移动端香水配香应用：拍一张今日穿搭，从中文香库和你的香水库里挑出最合拍的三支；也支持手动标签兜底、香水库画像、真实账号、评论区与喜欢/拥有/不喜欢互动。

- **当前版本**：`2026.12.17`
- **线上形态**：火山引擎 IGA Pages（Vue 3 前端 + Serverless Functions + IGA Pages Data）
- **数据规模**：香水时代中文库 37,805 条档案中精选 Top 1,000 热门款，全部带真实瓶身图

## 功能

- **AI 看穿搭配香**：上传穿搭照 → 服务端代理视觉模型提取风格/配色/材质/场合等标签 → 本地配香引擎打分 → 输出「我的香水库优先 + 全库补位」结果。
- **手动标签兜底**：不方便拍照时，用 3 个核心标签（主风格 / 配色气质 / 场合）配香，更多标签折叠可选。
- **今日速配**：4 组预设场景一键出结果。
- **中文香库**：1,000 款香水，支持中文名 / 英文名 / 品牌搜索、性别与香调筛选、热度 / 评分 / 年份排序。
- **香水档案**：瓶身图、评分、香调、香调金字塔、简介、气味相近推荐、京东搜同款/已核商品跳转。
- **我的香水库**：记录已拥有的香水，生成香调画像，并基于已有香推荐适合再试的香。
- **账号与社区**：真实注册登录（scrypt 加盐哈希、HttpOnly 会话 Cookie）、云端同步香水库/喜欢/不喜欢、每支香水下的评论区与评论点赞。
- **前沿配置**：内置视觉模型代理，默认免配置；可在「我的 → 高级设置」切换为自己的兼容 OpenAI 接口的视觉模型 Key。

## 技术栈

- 前端：Vue 3 + Vite 6 + Vue Router（Hash 路由）
- 服务端：火山引擎 IGA Pages Serverless Functions（`api/`）
- 存储：`@iga-pages/data`（用户、会话、评论、喜欢、香水库、不喜欢）
- 配香：纯前端香调向量打分引擎（`src/lib/engine.js`）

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

> 本地静态预览不包含 `/api/*` 云函数；联调登录、评论、识图代理请使用 `iga pages dev` 或部署到 IGA Pages。

## 环境变量

| 变量 | 位置 | 说明 |
|---|---|---|
| `TOKENPLUS_API_KEY` | IGA Pages 服务端环境变量 | 内置识图代理 `/api/vision` 的上游 Key，禁止写入前端 |
| `TOKENPLUS_MODEL` | 可选 | 覆盖默认模型 `qwen/qwen4-35b-a3b` |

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
│   ├── auth.js             # 注册、登录、退出、改昵称
│   ├── comments.js         # 评论列表、发布、点赞、删除
│   ├── interactions.js     # 喜欢 / 香水库 / 不喜欢
│   └── vision.js           # 内置识图代理（服务端持有 Key）
├── public/images/          # 1,000 张压缩后的真实瓶身图（webp）
├── scripts/                # 数据构建、探针与 E2E 脚本
├── src/
│   ├── components/         # AuthModal / PerfumeCard / MatchCard / AppIcon
│   ├── data/               # perfumes.json 与索引封装
│   ├── lib/                # engine.js 配香引擎、store.js、auth.js、vision.js、outfitPrompt.js
│   ├── views/              # Home / Catalog / Perfume / Wardrobe / Me
│   ├── App.vue / router.js / style.css / main.js
├── docs/                   # 版本说明与问题文档
├── CHANGELOG.md
└── package.json
```

## 部署

```bash
npm run build
iga pages build
iga pages deploy --prebuilt
```

项目配置位于 `.iga/project.json`（已加入 `.gitignore` 的构建产物不提交；部署前由本地 `iga` CLI 生成）。

## 版本约定

版本号使用日期 `YYYY.MM.DD`，例如 `2026.12.17`。每个版本对应一个 Git 附注标签与 `CHANGELOG.md` 条目，问题盘点记录在 `docs/`。

- [2026.12.17 问题说明与优化建议](docs/2026.12.17-问题说明与优化建议.md)