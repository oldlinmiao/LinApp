# F-15 GitHub 连接设置

状态：草稿
覆盖功能：F-15 设置（仓库、分支、令牌）
最后更新：2026-12-08

## 1. 一句话

数据存在 GitHub 仓库里，所以必须先告诉网页"是哪个仓库、用哪个令牌"，这个设置存在你自己的浏览器里。

## 2. 设置项

| 项 | 必填 | 说明 |
| --- | --- | --- |
| 仓库所有者 | 是 | GitHub 用户名或组织名 |
| 仓库名 | 是 | 例如 `Lin_web` |
| 分支 | 是 | 默认 `main` |
| 令牌 | 是 | fine-grained token，权限 `Contents: Read and write`，只授权这一个仓库 |

## 3. 行为

| 操作 | 结果 |
| --- | --- |
| 打开设置 | **顶部导航的「设置」**（任何页面都能点）；带入已保存的值（令牌显示为圆点） |
| 保存 | 存进 localStorage，随后重新读取数据 |
| 测试连接 | 请求仓库信息，成功显示"连接正常"，失败显示具体原因 |
| 清除 | 删除 localStorage 里的设置，退回"只读浏览"模式 |

## 4. 只读模式

- 没配置令牌时：能正常看列表和内容（读公开的静态 JSON）。
- 点「新建 / 编辑 / 删除」：弹出设置窗口，说明"现在只能看、不能改"。

## 5. 令牌获取步骤（设置窗口里的说明，与界面文案保持一致）

界面上的说明文字：

> 若没有令牌，请生成令牌：GitHub → Settings → Developer settings → Personal access tokens（Fine-grained tokens）→ Generate new token → Contents: Read and write

拆开就是：

1. GitHub → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → **Generate new token**。
2. Repository access 选 **Only select repositories**，只勾这一个仓库。
3. Permissions → Repository permissions → **Contents: Read and write**。
4. 生成后复制，粘到设置里；令牌只显示一次。

设置窗口的副标题固定为「需要配置 GitHub 数据才能进行添加」，用来解释为什么必须先配置。

## 6. 安全约定

- 令牌只存在本浏览器的 localStorage，不上传、不写进仓库、不进文档（RULES 第 9 节第 10 条）。
- 共用电脑后建议点「清除」。
- 如果令牌泄露：去 GitHub 撤销并重新生成。

## 7. 验收标准

- [ ] 填错仓库名时，测试连接给出明确错误。
- [ ] 令牌权限不足时，保存/新建给出"没有写入权限"提示。
- [ ] 换电脑后填入同一套设置，能看到同样的数据。

## 8. 待定

- 是否支持多个站点/多个仓库配置：待定。
- 是否记住"上次配置"并在首页提示未配置：待定。
