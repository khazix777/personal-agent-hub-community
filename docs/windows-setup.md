# Windows 本机使用指南

## 首次安装

使用 64 位 Windows、Git 和 Node.js 24（含 npm）。从 [README](../README.md) 中的地址克隆社区版，保留默认的 origin 和 main 分支。下载 ZIP 后解压的目录缺少更新所需的 Git 信息。

从 [uv 0.13.9 官方发行页](https://github.com/astral-sh/uv/releases/tag/0.13.9) 下载 Windows x64 便携包，使用 PowerShell 的 `Get-FileHash -Algorithm SHA256` 核对压缩包与官方摘要。将核验过的 `uv.exe` 放到项目根目录下的 `.tools\uv.exe`，必要时先创建 `.tools` 目录。

在项目根目录依次执行以下命令。PowerShell 禁止运行 npm.ps1 时可以使用 npm.cmd。

```powershell
npm install
npm start
```

安装脚本使用项目内的 uv 创建 Python 3.12.14 虚拟环境，按后端和前端锁文件同步依赖。启动器检查端口、Git 工作区及依赖。看到两个服务就绪后，打开 [http://127.0.0.1:5173/](http://127.0.0.1:5173/)，点「注册账号」，密码长度 12–128 位。账号只在本机使用。不同用户请分开浏览器配置或交接时退出登录。

### Windows 安装故障

- 已手动装好前后端依赖并通过检查的用户可以直接启动，无需重装。以后运行 `npm install` 时，安装脚本先核对现有项目环境。符合当前平台锁文件时跳过后端同步，前端仍按锁文件执行安装。
- 首次安装时请保留 `.tools\python` 中已下载的解释器。仅当 Windows 上 uv 0.13.9 探测返回完整的成功 JSON，紧接 `Could not open file mapping object (2).` 导致 `trailing characters at line 2 column 1`，且目标路径、版本和平台核验通过时，脚本才会用项目内的 Python 3.12.14 x64 创建独立的 `.venv`。
- 上述兼容流程和已有环境同步时遇到同一探测错误的情况，均只在项目环境中用隔离的 pip 安装锁定的二进制包。缺少 pip 时通过 Python 自带的 `ensurepip` 离线准备。安装后运行 `pip check` 并独立复验锁文件。以退出状态和最终校验结果为准，单独出现文件映射提示不代表失败。无需更改安全软件或系统策略。
- 若提示 `.venv` 不完整，脚本会停止并保留原件。先停服，确认它是本项目未完成的普通目录且没有链接，再将整个目录移至本项目 `backups` 下未占用的新名称，保留原件后重试 `npm install`。发现链接或不确定归属时先停下核对。不要改动 `data` 和 `data-lan`。

## 日常启动和更新

- 保存进度后分别在后端、前端窗口按 Ctrl+C 停服。等两个进程退出，再从根目录运行 `npm start`。启动器使用 HTTPS 获取社区仓库 main，只允许工作区干净时快进。有更新且存在 data 时，会先把整个目录备份到 backups 下的时间戳目录。依赖变化时请停服运行 `npm install`，然后重新启动。若启动器自身更新，按提示重跑 `npm start`。
- 断网时运行 `npm run start:offline`，仍会检查仓库、端口和工作区。联网更新失败时检查网络、磁盘空间、`git status` 和 `git remote get-url origin`，保留本地改动。请勿强制重置。端口 8765 或 5173 被占用时先检查上次启动的服务是否已经退出。
- 普通用户直接使用以上命令。仅需要网页检查更新或首次接续无账号旧库的机主，才需在停服状态下执行 `.\scripts\init-admin.cmd`，按提示两次输入新的强密码。保留名 `khazix777` 用于兼容本机管理员，和 GitHub 账号的登录凭据无关。不要复用密码。管理员也只能访问自己的牌局和学习记录。网页只支持部分展示文件更新，其他情况请停服后运行 `npm start`。

## 本人存档

全新安装不需要任何已有数据库。只有在同一台受信任的电脑上迁移自己独占的、兼容的账号版存档时，才考虑下列步骤。

1. 先结束德扑手牌，等待桥牌和学习操作保存。停止两边的服务。分别把原先的整个 `data` 和新目录中已有的 `data` 备份到不同的安全位置，保留原件。
2. 仅在新目录还没有 `data` 时，复制本人同一时间点的整套 `data` 到新目录。不要拼接数据库、覆盖已有进度或复制含他人账号的库。多人共用的库请保留在原处，到新目录注册新账号。不要发送数据库、密码或备份给任何人。
3. 已有账号不需要重新初始化。恢复备份后在启动前执行下面的命令，使旧会话失效。登录后核对余额、桥牌座位和收藏，异常时停服保留两份数据，回到原目录和对应备份核对。

```powershell
if (Test-Path -LiteralPath '.\data\hub.sqlite3.auth.sqlite3') {
    .\.venv\Scripts\python.exe -c "import sqlite3; db=sqlite3.connect('data/hub.sqlite3.auth.sqlite3'); db.execute('DELETE FROM sessions'); db.commit(); db.close()"
}
```

数据库与备份没有加密。仅在受信任的本机使用，保护文件权限，不要转发端口或公开 Vite 和 API。

## 开发验证

从项目根目录执行，浏览器测试使用独立回环端口 5183、5184、8775 和 8776。已有 Chromium 时可通过 HUB_CHROMIUM 指定可执行文件，跳过浏览器安装。

```powershell
$env:PLAYWRIGHT_BROWSERS_PATH = "$PWD\.cache\playwright"
$env:npm_config_cache = "$PWD\.cache\npm"
.\frontend\node_modules\.bin\playwright.cmd install chromium
.\.venv\Scripts\python.exe -m pytest -q backend\tests --basetemp=.cache\pytest-tmp
npm.cmd --prefix frontend run typecheck
npm.cmd --prefix frontend run build
npm.cmd --prefix frontend run test:e2e
```
