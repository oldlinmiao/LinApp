# 技术文档

状态：草稿（方案已定，令牌与部署需你操作确认）
最后更新：2026-12-08

本文件只写「用什么技术、怎么把网站做出来」。想做什么见 [`requirements.md`](requirements.md)。

> 目标：只看这份文档，就能清楚知道**用了什么、为什么、怎么跑起来、怎么改**。

---

## 1. 选型原则

- 用户对技术没有偏好，要求「最省心」，由 AI 推荐、用户确认。
- 用户已选择：**页面纯 HTML + CSS + 原生 JavaScript；数据存进 GitHub 仓库**。不加框架、不引外部库、不做构建步骤。

## 2. 访问控制（已定）

站点公开，只放不怕被看到的内容；不做登录、不做访问控制。

已核实的事实：

- GitHub Pages 免费账户只能配公开仓库；从私有仓库发布需要付费计划。
- **即使从私有仓库发布，站点本身仍然公开**，私有只代表源码不可见。
- 仅 GitHub Enterprise Cloud 支持"私密发布"（仅仓库读者可访问）。
- 来源：[GitHub Docs·私密发布的 Pages 站点](https://docs.github.com/zh/enterprise-cloud@latest/pages/getting-started-with-github-pages/about-privately-published-github-pages-sites)、[Community #167331](https://github.com/orgs/community/discussions/167331)

推论：**数据存 GitHub 后，仓库与数据文件也是公开可读的**。这与"只放不敏感内容"的结论一致，但要清楚这一点。

## 3. 技术方案

| 组件 | 选择 | 说明 |
| --- | --- | --- |
| 页面 | HTML5 | 手写，每个页面一个文件 |
| 样式 | 原生 CSS（变量 + Grid/Flex） | 单个 `assets/style.css`，含浅色/深色 |
| 交互 | 原生 JavaScript（ES2020+） | 单个 `assets/app.js`，无框架、无模块、无打包 |
| 数据存储 | **GitHub 仓库里的 JSON 文件** | 通过 GitHub REST API 读写 |
| 读取 | 有令牌走 API，无令牌读静态 JSON | 见第 5 节 |
| 依赖 | 无 | 不装 npm 包，不引 CDN |

## 4. 技术栈总表

| 层次 | 选择 | 状态 | 备注 |
| --- | --- | --- | --- |
| 标记语言 | HTML5 | 已确认 | — |
| 样式 | 原生 CSS | 已确认 | — |
| 脚本 | 原生 JS | 已确认 | 经用户同意后加入 |
| 框架 / 构建 | 无 | 已确认 | 刻意不引入 |
| 数据存储 | GitHub 仓库 JSON | 已确认 | 需用户建令牌 |
| 数据读写 | GitHub REST API v3 | 已确认 | 支持浏览器跨域（CORS），[官方说明](https://docs.github.com/en/rest/using-the-rest-api/using-cors-and-jsonp-to-make-cross-origin-requests) |
| 托管 | GitHub Pages | 已定 | 站点在仓库根目录，用「Deploy from a branch → main / (root)」发布（第 10 节） |
| 版本控制 | Git + GitHub，仓库 `oldlinmiao/LinApp` | 已定 | 仓库需公开（免费 Pages 限制） |
| 文件大小上限 | 单文件建议 ≤ 20 MB | 待实测 | GitHub 单文件上限 100 MB（[Git blobs](https://docs.github.com/en/rest/git/blobs)），但浏览器内存与 base64 膨胀（+33%）会先顶到上限 |
| 仓库容量 | 建议 1 GB 内 | 已确认 | Pages 源仓库推荐 1 GB、站点 ≤ 1 GB（[Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)） |

## 5. 架构与数据流

```text
浏览器（仓库根目录的静态页面）
   │  读：配置了令牌 → GET api.github.com/repos/{owner}/{repo}/contents/...
   │      未配置令牌 → GET 同站点的 data/*.json（只读）
   │  写：PUT / DELETE api.github.com/...（必须令牌）
   ▼
GitHub 仓库（main 分支）
   └─ data/                      ← 数据与上传文件都在这
         ├─ spaces.json          ← 所有空间
         ├─ items/<空间id>.json   ← 某个空间下的内容
         └─ uploads/<文件>        ← 封面图与上传的文件
   │
   ▼
GitHub Pages（main 分支根目录，直接发布，无构建）
```

关键决定：

- **读**：配置了令牌就用 GitHub API（拿到最新数据，不受 Pages 缓存影响）；没配置就读同站点的静态 JSON（适合只读浏览，比如别人打开你的站点）。
- **写**：只用 GitHub API，必须令牌。没有令牌时，页面上点「新建」会引导你先去设置。
- 数据文件与站点在同一个目录里发布，所以封面图和文件可以直接用 `<img>` 指向 `data/uploads/` 下的文件来显示，不需要额外图床。

## 6. 数据格式

`data/spaces.json` —— 数组，每个元素是一个空间：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | UUID，创建时生成，不可变 |
| `name` | string | 名称，必填 |
| `intro` | string | 简介 |
| `tags` | string[] | 多个标签 |
| `cover` | string | 封面图路径（`data/uploads/xxx.png`），可为空 |
| `createdAt` | string | ISO 时间，创建时写入，之后不变 |
| `updatedAt` | string | ISO 时间，每次编辑更新 |

`data/items/<空间id>.json` —— 数组，每个元素是空间里的一条内容：
| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | UUID |
| `name` | string | 名称，必填 |
| `intro` | string | 简介 |
| `tags` | string[] | 多个标签 |
| `cover` | string | 封面图路径，可为空 |
| `url` | string | 外部链接，可为空 |
| `file` | string | 上传文件的路径（`data/uploads/xxx`），可为空 |
| `fileName` | string | 原始文件名，用于显示与下载 |
| `createdAt` / `updatedAt` | string | 同空间 |

## 7. 页面结构

| 页面 | 文件 | 作用 |
| --- | --- | --- |
| 首页 | `index.html` | 三张正方形卡片：资料 / 展示 / 待定 |
| 资料区 | `knowledge/index.html` | 空间列表 + 新建 + 筛选 + 搜索 |
| 空间内部 | `knowledge/space.html?space=<id>` | 内容列表 + 新建 + 筛选 + 搜索 |
| 内容详情 | `knowledge/item.html?space=<id>&item=<id>` | 查看/下载文件、打开链接、编辑、删除 |
| 作品展示区 | `works/index.html` | 占位，下一轮做 |
| 待定区 | `todo/index.html` | 空页面 |

页面用 `body[data-page]` 区分，`body[data-root]` 提供相对路径前缀，`assets/app.js` 按 `data-page` 初始化。
所有页面共用一个脚本与一个样式表，没有按页拆包。

## 8. 令牌与设置

用户在站点上点「设置」填写并保存到浏览器 localStorage：

| 设置项 | 默认值 | 说明 |
| --- | --- | --- |
| 仓库所有者 | 待定 | GitHub 用户名 |
| 仓库名 | 待定 | 你新建的仓库是 `LinApp` |
| 分支 | `main` | — |
| 令牌 | 空 | 见下 |

令牌要求（已核实）：**Fine-grained personal access token**，只授权这一个仓库，权限 `Contents: Read and write`。

安全约定：

- 令牌只存 localStorage，不进仓库、不进代码、不进文档（RULES 第 9 节第 10 条）。
- 页面所有用户内容用 `textContent` 渲染，不拼 `innerHTML`，避免内容里的脚本被执行。
- 若令牌是 classic 且带全仓库权限，风险显著变大；文档一律指导使用 fine-grained + 单仓库。

## 9. 本地预览

**注意**：因为数据是 `fetch` 读 JSON，直接用 `file://` 双击打开时浏览器会拒绝读取，页面会提示"需要本地服务器"。部署后的正式站点不受此限制。

推荐用仓库里自带的预览脚本（会依次尝试 Python / Node，无需安装额外东西）：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File Workbench\scripts\preview.ps1          # http://127.0.0.1:8080/
powershell -NoProfile -ExecutionPolicy Bypass -File Workbench\scripts\preview.ps1 -Port 9000
```

也可以直接用现成工具：

```powershell
py -m http.server 8080 --directory .
```

## 10. 部署与发布

站点已经在仓库根目录（`index.html`、`assets/`、`knowledge/`、`works/`、`todo/`、`data/`、`.nojekyll`），所以用 Pages 的「分支 + 根目录」即可，**不需要 GitHub Actions，也不需要构建**。

仓库所有者设置为：

1. 仓库 → Settings → Pages → Build and deployment → Source: **Deploy from a branch**
2. Branch: **main**，文件夹选 **/(root)** → Save
3. 等一两分钟，站点地址是 `https://<用户名>.github.io/LinApp/`

注意事项：

- `.nojekyll` 必须存在，否则 Pages 会走 Jekyll 处理，可能忽略某些文件。
- 每次提交（包括网页里新建空间写入的 `data/`）都会触发重新发布，通常几十秒到一两分钟。
- 发布后的站点是 `/LinApp/` 子路径，所以页面里一律用相对路径，不能写 `/data/...` 这种以斜杠开头的绝对路径。
- 自定义域名、回滚方式：待定。

## 11. 已知约束与风险

1. **Pages 重建延迟**：提交数据后站点要重新构建，普通页面刷新可能还看到旧数据；带令牌走 API 读可绕过。
2. **并发冲突**：两个设备同时编辑同一文件会 409 冲突，需要重试或手动合并（个人使用概率低）。
3. **文件体积**：base64 上传使体积涨三分之一；大 demo 包不适合走这条路（Q5 讨论展示区时再定）。
4. **令牌泄露**：令牌存在浏览器里，共用电脑或浏览器被入侵时会泄露；令牌只授权单仓库可把损失限制在数据被改。
5. **删除残留**：删除空间不会自动删掉 `data/uploads/` 里已上传的封面/文件，会留下孤儿文件（清理方式待定）。
6. **仓库必须公开**（免费 Pages），因此数据文件公开可读。
7. **测试覆盖有限**：`Workbench/scripts/tests/app.test.js` 用 Node 跑了纯逻辑（筛选/搜索/排序/base64/标签）和数据层（读写、sha、上传、错误翻译）；但浏览器里的点按、弹窗、上传交互仍需人工验证。

## 12. AI 模型动态管线（每日自动）

用途：资料区里「Ai资讯」这个内容，每天自动收集**模型发布/版本更新**并生成「变了什么 / 用起来 / 适合谁」的总结。详见 [`features/feature-timeline.md`](features/feature-timeline.md)。

```text
GitHub Actions（cron，每天 4 次）
   └─ node Workbench/scripts/collect-ai-news.js --item <内容id>
        ├─ GET https://aihot.news/api/v1/items?mode=all&category=ai-models
        ├─ 按 publishedAt 换算北京时间归日、按 id 去重、与已有数据合并
        ├─ 调 AI（OpenAI 兼容 /chat/completions）生成当天模型总结
        └─ 写 data/timeline/<内容id>.json
   └─ git commit & push → Pages 重建 → 页面更新
```

要点：

| 项 | 说明 |
| --- | --- |
| 数据源 | AIHOT 公开 JSON 接口（匿名只读、无需 Key），比抓 HTML 稳；User-Agent 用 `aihot-api/2.0.0` |
| 只要模型类 | 固定 `category=ai-models`；不发散到行业/政策/观点 |
| 回填策略 | 首次运行 `window=7d`，之后 `window=24h` |
| 每条字段 | id / 标题 / 摘要 / 来源 / AIHOT 链接 / 原文链接 / 发布时间 / 评分 / 编辑推荐理由 |
| AI 接口 | OpenAI 兼容，默认 `https://api.deepseek.com/v1` + `deepseek-chat` |
| 密钥 | 仓库 Settings → Secrets and variables → Actions → `AI_API_KEY`（RULES 第 9 节第 11 条） |
| 变量（可选） | `AI_BASE_URL`、`AI_MODEL`、`AI_ITEM_ID` |
| 没密钥时 | 照常采集，只是没有「变了什么/用起来」总结 |
| AI 失败时 | 只影响当天总结，数据照写，下次运行重试 |
| 限流 | 接口建议按 `Cache-Control` 间隔访问；我们的频率（每天 4 次）远低于限制 |
| 站点发布 | 仍走「分支 + 根目录」，Actions 只负责采集 |
## 13. 技术决策记录

| 日期 | 决策 | 理由 |
| --- | --- | --- |
| 2026-12-08 | 「仅自己可见」曾为硬约束，后确认 Pages 无法私有发布 | 已核实的 Pages 限制 |
| 2026-12-08 | 站点公开，只放不敏感内容 | 用户选择；换取零成本托管 |
| 2026-12-08 | 先定纯 HTML + CSS，后追加原生 JavaScript | 交互需求必须脚本；仍不加框架与构建 |
| 2026-12-08 | 数据存 GitHub 仓库，通过 REST API 读写 | 用户选择；跨设备同步、数据不丢 |
| 2026-12-08 | 数据与站点同目录发布，封面与文件直接由 Pages 提供 | 省掉额外图床 |
| 2026-12-08 | 标签多值；创建时间与修改时间都记录，界面显示创建时间 | 用户选择 |
| 2026-12-08 | 站点文件移到仓库根目录，Pages 用「main 分支 / 根目录」发布，不用 Actions | Pages 只能从根目录或 `/docs` 发布；用户同意把 HTML 移出来，省掉构建配置 |
| 2026-12-09 | AI 资讯用 GitHub Actions 定时采集，密钥放 Secrets | 浏览器受跨域限制抓不了，密钥也不能放前端 |
| 2026-12-09 | 时间线挂在「Ai资讯」这一条内容上（`mode: "timeline"`），而不是把整个空间改成时间线 | 空间仍可放别的卡片，扩展更灵活 |
