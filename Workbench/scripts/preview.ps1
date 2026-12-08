# 本地预览：在仓库根目录起一个静态服务器（index.html 就在根目录）
#
# 用法（Windows PowerShell 5.1 或 PowerShell 7 都可以）：
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\Workbench\scripts\preview.ps1
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\Workbench\scripts\preview.ps1 -Port 9000
#
# 为什么需要它：页面的数据是用 fetch 读 data/*.json 的，
# 浏览器不允许 file:// 直接读，所以必须走 http。
#
# 注意：本文件必须保存为「UTF-8 带 BOM」，否则 Windows PowerShell 5.1
# 会把中文按 ANSI 解码，导致语法错误。

param(
  [int]$Port = 8080
)

$site = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
Write-Host "站点目录: $site"
Write-Host "打开地址: http://127.0.0.1:$Port/"
Write-Host "按 Ctrl+C 停止"
Write-Host ""

if (Get-Command py -ErrorAction SilentlyContinue) {
  py -m http.server $Port --bind 127.0.0.1 --directory "$site"
}
elseif (Get-Command python -ErrorAction SilentlyContinue) {
  python -m http.server $Port --bind 127.0.0.1 --directory "$site"
}
elseif (Get-Command node -ErrorAction SilentlyContinue) {
  node (Join-Path $PSScriptRoot 'serve.js') "$site" $Port
}
else {
  Write-Host "没找到 Python 或 Node。请任选其一安装，或直接看 GitHub Pages 上已发布的版本。" -ForegroundColor Red
  exit 1
}
