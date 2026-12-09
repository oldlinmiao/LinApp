# 站点约定（网站本体）

状态：草稿
最后更新：2026-12-09

网站本体放在**仓库根目录**（不是 `Workbench/` 下面），因为 GitHub Pages 只能从根目录或 `/docs` 发布。

纯 HTML + CSS + 原生 JavaScript：没有框架、没有外部库、没有构建步骤。数据存在 GitHub 仓库里，页面通过 GitHub REST API 读写 `data/`。

## 文件索引

| 路径 | 说明 | 状态 |
| --- | --- | --- |
| `index.html` | **主入口/首页**：资料 / 展示 / 待定 三张正方形卡片 | 草稿 |
| `knowledge/index.html` | 资料区：空间列表、新建、筛选与搜索 | 草稿 |
| `knowledge/space.html` | 空间内部：内容列表、新建、筛选与搜索 | 草稿 |
| `knowledge/item.html` | 内容详情：封面、简介、链接、文件预览/下载 | 草稿 |
| `knowledge/models.html` | 内容详情的模型榜版，读 `data/models/board.json` | 草稿 |
| `knowledge/timeline.html` | （备用）时间线版，读 `data/timeline/` | 暂停 |
| `works/index.html` | 展示区：「游戏 / 待定」标签；游戏在当前页全屏舞台内嵌试玩 | 草稿 |
| `todo/index.html` | 待定区（空页，将来新区域先放这里） | 草稿 |
| `assets/style.css` | 全站样式（含浅色/深色） | 草稿 |
| `assets/app.js` | 全部前端逻辑：GitHub 读写、弹窗、筛选、搜索、上传 | 草稿 |
| `data/spaces.json` | 空间数据，页面新建/编辑后提交到这里 | 已确认 |
| `data/items/` | 每个空间一个 JSON，首次新建内容时自动生成 | 待建 |
| `data/uploads/` | 上传的封面与文件，首次上传时自动生成 | 待建 |
| `data/timeline/` | （备用）时间线数据 | 暂停 |
| `data/models/` | 模型榜数据，由 GitHub Actions 每天写入 | 已建 |
| `.nojekyll` | 空文件，让 Pages 跳过 Jekyll 处理 | 已确认 |

`Workbench/`、`WorkInfo/` 里的文档也会被一起发布到线上（仓库是公开的），不影响使用。

## 约定

1. **只用相对路径**。每个页面在 `<body data-root="...">` 里写站点根前缀（`./` 或 `../`），脚本据此拼路径。
2. **顶部导航固定为**：首页 / 资料 / 展示 / 待定 / **设置**。其中「设置」是一个 `<button class="nav-settings" id="nav-settings">`，任何页面都能点开 GitHub 数据设置；没配置过令牌时它会高亮。新增页面必须带同一个导航结构。
3. **不引框架、外部库、CDN 资源、外部字体**；脚本只允许 `assets/app.js` 这一个文件（RULES 第 9 节）。
4. **用户输入一律用 `textContent` 渲染**，不拼 `innerHTML`。
5. **数据目录写死在 `app.js` 顶部**：`SITE_DATA = 'data'`、`REPO_DATA = 'data'`。因为站点在仓库根目录，这两个值一致；如果以后换布局，两处一起改，并同步本文档与 [`tech-stack.md`](tech-stack.md)。
6. **令牌只存浏览器 localStorage**，不进仓库（RULES 第 9 节第 10 条）。
7. **不写死站名**：站名待定（Q1），目前沿用 `Lin_web`。要改的话，每页 `<title>`、`.brand`、页脚一起改。
8. **视觉风格未定**：`style.css` 是可用基线，不是最终设计（Q14）。
9. **展示区游戏允许 iframe 内嵌外部 GitHub Pages 页面**（仅限游戏入口），这不算引入外部库；页面样式与脚本仍不引任何外部资源。内嵌失败时用「新窗口打开」兜底。

## 新增页面

1. 复制一个现有页面改内容，`<body>` 上写 `data-root`，需要脚本就加 `data-page`。
2. 在本文档文件索引里加一行。
3. 在根 `README.md` 的「文档索引」里加一行。
4. 若是新的顶层目录，先按 RULES 第 3 节确认它属于站点文件。

## 本地预览

页面要 `fetch` 数据文件，`file://` 直接双击会被浏览器拦，必须走 http：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File Workbench\scripts\preview.ps1      # 默认 http://127.0.0.1:8080/
```

没配置令牌时，页面是只读的：能看列表，点「新建」会提示先设置仓库与令牌。
