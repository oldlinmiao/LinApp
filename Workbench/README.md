# Workbench — 文档与脚本

网站的文档和辅助脚本都在这里。**页面代码本体在仓库根目录**（`index.html`、`assets/`、`knowledge/`、`works/`、`todo/`、`data/`），因为 GitHub Pages 只能从根目录或 `/docs` 发布。

技术方案：纯 HTML + CSS + 原生 JavaScript；数据存进 GitHub 仓库（见 [`docs/tech-stack.md`](docs/tech-stack.md)）。

## 目录索引

| 路径 | 一句话说明 | 状态 |
| --- | --- | --- |
| [`docs/requirements.md`](docs/requirements.md) | 总需求：想做什么、要实现什么 | 草稿 |
| [`docs/tech-stack.md`](docs/tech-stack.md) | 技术：架构、数据格式、令牌、预览与部署 | 草稿 |
| [`docs/site-conventions.md`](docs/site-conventions.md) | 站点约定：文件索引、相对路径、数据目录、本地预览 | 草稿 |
| [`docs/features/`](docs/features/README.md) | 每个功能一份文档（含模板与索引） | 草稿 |
| [`scripts/preview.ps1`](scripts/preview.ps1) | 本地预览：起一个静态服务器 | 已确认 |
| [`scripts/serve.js`](scripts/serve.js) | 预览用的极简静态服务器（无依赖） | 已确认 |
| [`scripts/collect-model-board.js`](scripts/collect-model-board.js) | 抓 AIHOT 模型榜与价格榜，合并成 `data/models/board.json` | 已确认 |
| [`scripts/collect-ai-news.js`](scripts/collect-ai-news.js) | （备用）采集模型类资讯写时间线，当前不再定时运行 | 暂停 |
| [`scripts/tests/app.test.js`](scripts/tests/app.test.js) | 前端单测：纯逻辑 + GitHub 数据层（`node` 直接跑） | 已确认 |

## 计划中（尚未创建）

| 路径 | 说明 | 状态 |
| --- | --- | --- |
| Word / Excel 转 HTML 脚本 | 把文件资料转成网页内容 | 待定 —— 是否采用需你同意 |

## 怎么用这个文件夹

1. 改需求 → 先改 `docs/requirements.md`；功能细节进 `docs/features/`。
2. 定技术 → 结论写进 `docs/tech-stack.md` 的「技术决策记录」。
3. 改页面 → 改仓库根目录下的 HTML/CSS/JS；约定见 [`docs/site-conventions.md`](docs/site-conventions.md)。
4. 本地看效果 → `powershell -NoProfile -ExecutionPolicy Bypass -File Workbench\scripts\preview.ps1`，浏览器打开 `http://127.0.0.1:8080/`。
