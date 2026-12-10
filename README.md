# Lin_web

个人网站项目：一个卡片式的学习资料库（资料区）、一个作品展示区，第三张卡片「待定」留给将来的新区域。

> 本文件只做索引：每项一行说明，不展开内容。所有约定与规则见 [RULES.md](RULES.md)。

链接：https://oldlinmiao.github.io/LinApp/

## 目录结构

| 路径 | 一句话说明 |
| --- | --- |
| `README.md` | 全局索引（本文件） |
| `RULES.md` | 项目约束与规则，AI 助手必须遵守 |
| `index.html` | **网站主入口**：资料 / 展示 / 待定 三张卡片 |
| `assets/` | 样式 `style.css` 与全部脚本 `app.js` |
| `knowledge/` | 资料区页面（空间列表、空间内部、内容详情） |
| `works/` | 展示区页面（游戏 / 待定，游戏在页内试玩） |
| `todo/` | 待定区页面（空页） |
| `data/` | 运行时数据：空间、内容、上传的封面与文件 |
| `.nojekyll` | 空文件，让 GitHub Pages 跳过 Jekyll 处理 |
| `.github/` | GitHub Actions 工作流（每天采集 AI 资讯） |
| `Workbench/` | 文档（需求、技术、功能、站点约定）与预览脚本 |
| `WorkInfo/` | 资料区：学习到的原始资料与笔记 |

站点文件放在根目录是被 GitHub Pages 逼的：它只能从仓库根目录或 `/docs` 发布。除此之外，别往根目录放东西（见 RULES 第 3 节）。

## 文档索引

| 文档 | 作用 | 状态 |
| --- | --- | --- |
| [RULES.md](RULES.md) | 约束、目录归属、待定规则、变更流程 | 已确认 |
| [Workbench/README.md](Workbench/README.md) | Workbench 目录索引 | 已确认 |
| [Workbench/docs/requirements.md](Workbench/docs/requirements.md) | 总需求：想做什么、要实现什么功能 | 草稿（资料区方案已定，等令牌与部署） |
| [Workbench/docs/tech-stack.md](Workbench/docs/tech-stack.md) | 技术：架构、数据格式、令牌、预览与部署 | 草稿（方案已定） |
| [Workbench/docs/site-conventions.md](Workbench/docs/site-conventions.md) | 站点约定：文件索引、路径规则、数据目录 | 草稿 |
| [Workbench/docs/features/README.md](Workbench/docs/features/README.md) | 功能文档索引 | 已确认 |
| [Workbench/docs/features/_template.md](Workbench/docs/features/_template.md) | 功能文档模板 | 已确认 |
| [WorkInfo/README.md](WorkInfo/README.md) | 资料区索引与分类约定 | 草稿（分类待定） |

## 我想……去哪看

| 我想…… | 去哪 |
| --- | --- |
| 查某条学习笔记、知识点 | `WorkInfo/`，或网站里的「资料」 |
| 知道这个网站要做成什么样 | `Workbench/docs/requirements.md` |
| 知道用了什么技术、怎么跑起来 | `Workbench/docs/tech-stack.md` |
| 看某个功能的具体设计 | `Workbench/docs/features/` |
| 在本机看网站 | `powershell -NoProfile -ExecutionPolicy Bypass -File Workbench/scripts/preview.ps1`，再打开 `http://127.0.0.1:8080/` |
| 跑前端测试 | `node Workbench/scripts/tests/app.test.js` |
| 改页面、加页面 | `Workbench/docs/site-conventions.md` |
| 看规则、目录怎么放 | `RULES.md` |
